/** Cotação manual de câmbio: pedido do cliente à equipe e proposta enviada pela equipe, no mesmo fluxo de consultas. */
import { and, eq, gte, inArray, sql } from "drizzle-orm";
import { db } from "../../db";
import { hubClients, partners, inquiries, offers, operations, caseEvents, dataFlows, notifications, users } from "../../schema";
import { getQuote } from "../integrations/ptax";
import { sendMail, mailLayout, emitEvent } from "../integrations/notify";
import { logEvent, notifyCase } from "./service";
import { manualQuote, manualStatus, proposalError, validityError, MANUAL_STATUS_LABEL } from "../../../shared/fxmanual";
import { OPERATION_STATUS_LABEL, type OperationStatus } from "../../../shared/products";
import { env } from "../../env";
import crypto from "node:crypto";

const HOUSE_NAME = "Mesa de câmbio Propósito";
const protocolOf = () => `CB-${new Date().getFullYear()}${String(new Date().getMonth() + 1).padStart(2, "0")}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

/** Instituição interna usada nas propostas da própria equipe. Fica inativa, fora da consulta automática e da lista de instituições. */
export async function housePartner() {
  const [p] = await db.select().from(partners).where(sql`${partners.config}->>'house' = 'true'`).limit(1);
  if (p) return p;
  const [n] = await db.insert(partners).values({ name: HOUSE_NAME, kind: "corretora_cambio", products: ["cambio"], active: false, connectorMode: "manual", config: { house: true } }).returning();
  return n;
}
export const isHouse = (p: { config: Record<string, any> }) => p.config?.house === true;

/** Situação exibida: pedidos manuais mostram Aguardando cotação, Proposta enviada ou Proposta expirada até o cliente confirmar. */
export function displayStatus(inq: { requestMode: string }, op: { status: string } | null | undefined, offer: { expiresAt: Date | string | null } | null | undefined): string {
  if (inq.requestMode !== "manual") return op?.status ?? "consulta";
  if (!op) return "aguardando_cotacao";
  if (op.status === "aguardando_confirmacao") return manualStatus(offer);
  return op.status;
}

/** Situação de várias consultas de uma vez, para listas. */
export async function statusMap(inqs: { id: number; requestMode: string }[]) {
  const ids = inqs.map((i) => i.id); const out = new Map<number, string>();
  if (!ids.length) return out;
  const ops = await db.select({ op: operations, exp: offers.expiresAt }).from(operations).innerJoin(offers, eq(offers.id, operations.offerId)).where(inArray(operations.inquiryId, ids));
  for (const i of inqs) { const r = ops.find((o) => o.op.inquiryId === i.id); out.set(i.id, displayStatus(i, r?.op, r ? { expiresAt: r.exp } : null)); }
  return out;
}
export const displayLabel = (s: string) => MANUAL_STATUS_LABEL[s as keyof typeof MANUAL_STATUS_LABEL] ?? OPERATION_STATUS_LABEL[s as OperationStatus] ?? (s === "consulta" ? "Consulta" : s);

export interface ManualRequestInput {
  clientId: number; createdBy: number; actor: string; requestKey: string;
  params: { direction: "saida" | "entrada"; currency: string; amountForeign: number; purpose?: string; targetEffectiveRate?: number | null };
}

/** Registra o pedido de cotação. Idempotente: a mesma chave, ou o mesmo pedido em aberto nos últimos 10 minutos, devolve o pedido existente. */
export async function createManualRequest(inp: ManualRequestInput) {
  const [client] = await db.select().from(hubClients).where(eq(hubClients.id, inp.clientId)).limit(1);
  if (!client) throw new Error("Cliente não encontrado.");
  const same = await db.select().from(inquiries).where(and(eq(inquiries.clientId, client.id), eq(inquiries.requestKey, inp.requestKey))).limit(1);
  if (same[0]) return { inquiry: same[0], duplicate: true };
  const p = inp.params;
  const recent = await db.select().from(inquiries).where(and(eq(inquiries.clientId, client.id), eq(inquiries.requestMode, "manual"), gte(inquiries.createdAt, new Date(Date.now() - 10 * 60_000))));
  const open = recent.find((r) => { const q = r.params as any; return q.direction === p.direction && q.currency === p.currency && Number(q.amountForeign) === p.amountForeign && (q.purpose ?? null) === (p.purpose ?? null) && (q.targetEffectiveRate ?? null) === (p.targetEffectiveRate ?? null); });
  if (open) {
    const [op] = await db.select().from(operations).where(eq(operations.inquiryId, open.id)).limit(1);
    if (!op) return { inquiry: open, duplicate: true };
  }
  const ref = await getQuote(p.currency).catch(() => null);
  const referenceRate = ref && ref.buy != null && ref.sell != null ? { symbol: ref.symbol, buy: ref.buy, sell: ref.sell, refDate: ref.refDate, source: ref.source } : null;
  let inq: typeof inquiries.$inferSelect;
  try {
    [inq] = await db.insert(inquiries).values({
      protocol: protocolOf(), product: "cambio", clientId: client.id, createdBy: inp.createdBy, params: { ...p, targetEffectiveRate: p.targetEffectiveRate ?? null },
      prefsSnapshot: { ...(client.preferences ?? {}), targetEffectiveRate: p.targetEffectiveRate ?? null }, sharedWithClient: true, referenceRate, requestMode: "manual", requestKey: inp.requestKey,
    }).returning();
  } catch (e) {
    // dois cliques simultâneos: o índice único (cliente, chave) segura o segundo
    const [dup] = await db.select().from(inquiries).where(and(eq(inquiries.clientId, client.id), eq(inquiries.requestKey, inp.requestKey))).limit(1);
    if (dup) return { inquiry: dup, duplicate: true };
    throw e;
  }
  await logEvent({ inquiryId: inq.id, label: "Pedido de cotação enviado à equipe (cotação online indisponível)", owner: "cliente", actor: inp.actor });
  await logEvent({ inquiryId: inq.id, stepKey: "proposta", label: "Equipe deve enviar a proposta com taxa, custos, prazo e validade", owner: "hub", mode: "manual", status: "pendente", actor: "hub" });
  await db.insert(dataFlows).values({ clientId: client.id, inquiryId: inq.id, direction: "enviado", counterparty: "Equipe Propósito Partners", dataset: "Pedido de cotação de câmbio", fields: ["moeda", "valor", "finalidade", "cotação-alvo"], mode: "manual" });
  await notifyTeam(`Pedido de cotação de câmbio · ${inq.protocol}`, `${client.name} pediu cotação: ${p.direction === "saida" ? "envio" : "recebimento"} de ${p.currency} ${p.amountForeign.toLocaleString("pt-BR")}${p.purpose ? `, ${p.purpose}` : ""}${p.targetEffectiveRate ? `. Meta do cliente: R$ ${p.targetEffectiveRate.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 4 })}` : ""}.`, `/hub/consulta/${inq.id}`);
  await notifyCase(client.id, "Pedido de cotação registrado", `Protocolo ${inq.protocol}. A equipe vai responder com a proposta.`, `/hub/consulta/${inq.id}`, { client: false, advisor: true, channels: ["app"] });
  emitEvent("inquiry.manual_requested", { protocol: inq.protocol, product: "cambio", clientId: client.id });
  return { inquiry: inq, duplicate: false };
}

/** Avisa a equipe (master e analistas ativos) no app e por e-mail. */
async function notifyTeam(title: string, body: string, link: string) {
  const team = await db.select().from(users).where(and(inArray(users.role, ["master", "analista"]), eq(users.active, true)));
  for (const u of team) {
    const r = await sendMail(u.email, title, mailLayout(title, `<p>${body}</p><p><a href="${env.appUrl}${link}">Abrir o pedido</a></p>`)).catch(() => ({ ok: false }));
    await db.insert(notifications).values({ userId: u.id, title, body, link, channelStatus: { app: "entregue", email: (r as any).dev ? "nao_configurado" : r.ok ? "enviado" : "falhou" } });
  }
}

export interface ManualProposal { inquiryId: number; rate: number; iofPct: number; feesBrl: number; settlementDays: number; validUntil: string; reference?: string; note?: string }

/** Equipe envia (ou renova) a proposta de um pedido manual. Publica no portal do cliente e deixa a confirmação com ele. */
export async function sendManualProposal(inp: ManualProposal, actor: string) {
  const [inq] = await db.select().from(inquiries).where(eq(inquiries.id, inp.inquiryId)).limit(1);
  if (!inq) throw new Error("Pedido não encontrado.");
  if (inq.requestMode !== "manual") throw new Error("Este pedido não é uma cotação manual. Use o lançamento de proposta do parceiro.");
  const p = inq.params as any;
  const err = proposalError({ direction: p.direction, amountForeign: Number(p.amountForeign), rate: inp.rate, iofPct: inp.iofPct, feesBrl: inp.feesBrl, settlementDays: inp.settlementDays }) ?? validityError(inp.validUntil);
  if (err) throw new Error(err);
  const [op] = await db.select().from(operations).where(eq(operations.inquiryId, inq.id)).limit(1);
  if (op && op.status !== "aguardando_confirmacao") throw new Error(`O cliente já seguiu com a proposta (${OPERATION_STATUS_LABEL[op.status as OperationStatus] ?? op.status}). Não é possível trocar os valores agora.`);
  const ref = inq.referenceRate as any;
  const referenceRate = ref ? (p.direction === "saida" ? ref.sell : ref.buy) : null;
  const quote = manualQuote({ direction: p.direction, amountForeign: Number(p.amountForeign), rate: inp.rate, iofPct: inp.iofPct, feesBrl: inp.feesBrl, settlementDays: inp.settlementDays, referenceRate });
  const house = await housePartner();
  const expiresAt = new Date(inp.validUntil);
  const pend = inp.note ? [inp.note] : [];
  const values = { kind: "proposta", status: "escolhida", metrics: { quote, iofPct: inp.iofPct }, expiresAt, source: "Proposta enviada pela equipe", partnerReference: inp.reference ?? null, pendencies: pend, updatedAt: new Date() };
  let offerId: number; let renewed = false;
  if (op) { renewed = true; offerId = op.offerId; await db.update(offers).set(values).where(eq(offers.id, op.offerId)); await db.update(operations).set({ updatedAt: new Date() }).where(eq(operations.id, op.id)); }
  else {
    const [o] = await db.insert(offers).values({ inquiryId: inq.id, partnerId: house.id, ...values }).returning(); offerId = o.id;
    await db.insert(operations).values({ inquiryId: inq.id, offerId: o.id, clientId: inq.clientId, product: "cambio", status: "aguardando_confirmacao" });
  }
  await db.update(caseEvents).set({ status: "feito", at: new Date() }).where(and(eq(caseEvents.inquiryId, inq.id), eq(caseEvents.stepKey, "proposta"), eq(caseEvents.status, "pendente")));
  const until = expiresAt.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
  await logEvent({ inquiryId: inq.id, stepKey: "proposta", label: `${renewed ? "Nova proposta" : "Proposta"} enviada pela equipe: taxa ${inp.rate.toLocaleString("pt-BR", { minimumFractionDigits: 4 })}, válida até ${until}`, owner: "hub", mode: "manual", actor });
  await db.insert(dataFlows).values({ clientId: inq.clientId, inquiryId: inq.id, direction: "recebido", counterparty: "Equipe Propósito Partners", dataset: "Proposta de câmbio", fields: ["taxa", "IOF", "tarifas", "prazo", "validade"], mode: "manual" });
  await notifyCase(inq.clientId, "Sua proposta de câmbio chegou", `Protocolo ${inq.protocol}. Confira a taxa, o custo total e a validade (até ${until}).`, `/hub/consulta/${inq.id}`);
  emitEvent("proposal.sent", { protocol: inq.protocol, partner: house.name });
  return { offerId, renewed };
}

/** Pedidos manuais sem proposta, para o aviso no painel da equipe. */
export async function manualPendingCount() {
  const rows = await db.select({ id: inquiries.id }).from(inquiries).leftJoin(operations, eq(operations.inquiryId, inquiries.id)).where(and(eq(inquiries.requestMode, "manual"), sql`${operations.id} is null`));
  return rows.length;
}
