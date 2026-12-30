/** Cotação manual de câmbio: pedido do cliente à equipe e proposta enviada pela equipe, no mesmo fluxo de consultas. */
import { and, eq, gte, inArray, sql } from "drizzle-orm";
import { db } from "../../db";
import { hubClients, partners, inquiries, offers, operations, caseEvents, dataFlows, notifications, users } from "../../schema";
import { referenceQuote } from "./calcbase";
export { notifyTeam };
import { sendMail, mailLayout, emitEvent } from "../integrations/notify";
import { logEvent, notifyCase } from "./service";
import { manualStatus, MANUAL_STATUS_LABEL } from "../../../shared/fxmanual";
import { OPERATION_STATUS_LABEL, type OperationStatus } from "../../../shared/products";
import { env } from "../../env";
import { TEAM_ROLES } from "../../../shared/staff";
import crypto from "node:crypto";
import { brand } from "../../../shared/brand";

export const HOUSE_NAME = `Mesa de câmbio ${brand.short}`;
const protocolOf = () => `CB-${new Date().getFullYear()}${String(new Date().getMonth() + 1).padStart(2, "0")}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

/** Instituição interna usada nas propostas da própria equipe. Fica inativa, fora da consulta automática e da lista de instituições. */
export async function housePartner() {
  const [p] = await db.select().from(partners).where(sql`${partners.config}->>'house' = 'true'`).limit(1);
  if (p) return p;
  const [n] = await db.insert(partners).values({ name: HOUSE_NAME, kind: "corretora_cambio", roles: [], products: ["cambio"], active: false, connectorMode: "manual", config: { house: true } }).returning();
  return n;
}
export const isHouse = (p: { config: Record<string, any> }) => p.config?.house === true;

/** Situação exibida: pedidos manuais mostram Aguardando cotação, Proposta enviada ou Proposta expirada até o cliente confirmar. */
export function displayStatus(inq: { requestMode: string }, op: { status: string } | null | undefined, offer: { expiresAt: Date | string | null } | null | undefined): string {
  if (!op) return inq.requestMode === "manual" ? "aguardando_cotacao" : "consulta";
  if (op.status === "aguardando_confirmacao") {
    const s = manualStatus(offer);
    // pedido manual: Proposta enviada / expirada; consulta automática mantém "Aguardando confirmação" até vencer
    return s === "proposta_expirada" ? s : inq.requestMode === "manual" ? s : op.status;
  }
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
  /** reaproveita o protocolo já enviado à API da instituição */
  protocol?: string;
  params: { direction: "saida" | "entrada"; currency: string; amountForeign: number; purpose?: string; targetEffectiveRate?: number | null; profile?: "PF" | "PJ"; details?: Record<string, string> };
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
  const ref = await referenceQuote(p.currency).catch(() => null);
  const referenceRate = ref && ref.buy != null && ref.sell != null ? { symbol: ref.symbol, buy: ref.buy, sell: ref.sell, refDate: ref.refDate, refAt: ref.refAt ?? null, source: ref.source } : null;
  let inq: typeof inquiries.$inferSelect;
  try {
    [inq] = await db.insert(inquiries).values({
      protocol: inp.protocol ?? protocolOf(), product: "cambio", clientId: client.id, createdBy: inp.createdBy, params: { ...p, targetEffectiveRate: p.targetEffectiveRate ?? null },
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
  await db.insert(dataFlows).values({ clientId: client.id, inquiryId: inq.id, direction: "enviado", counterparty: `Equipe ${brand.company}`, dataset: "Pedido de cotação de câmbio", fields: ["moeda", "valor", "finalidade", "cotação-alvo"], mode: "manual" });
  await notifyTeam(`Pedido de cotação de câmbio · ${inq.protocol}`, `${client.name} pediu cotação: ${p.direction === "saida" ? "envio" : "recebimento"} de ${p.currency} ${p.amountForeign.toLocaleString("pt-BR")}${p.purpose ? `, ${p.purpose}` : ""}${p.targetEffectiveRate ? `. Meta do cliente: R$ ${p.targetEffectiveRate.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 4 })}` : ""}.`, `/hub/consulta/${inq.id}`);
  await notifyCase(client.id, "Pedido de cotação registrado", `Protocolo ${inq.protocol}. A equipe vai responder com a proposta.`, `/hub/consulta/${inq.id}`, { client: false, advisor: true, channels: ["app"] });
  emitEvent("inquiry.manual_requested", { protocol: inq.protocol, product: "cambio", clientId: client.id });
  return { inquiry: inq, duplicate: false };
}

/** Avisa a equipe (master e analistas ativos) no app e por e-mail. */
async function notifyTeam(title: string, body: string, link: string) {
  const team = await db.select().from(users).where(and(inArray(users.role, [...TEAM_ROLES]), eq(users.active, true)));
  for (const u of team) {
    const r = await sendMail(u.email, title, mailLayout(title, `<p>${body}</p><p><a href="${env.appUrl}${link}">Abrir o pedido</a></p>`)).catch(() => ({ ok: false }));
    await db.insert(notifications).values({ userId: u.id, title, body, link, channelStatus: { app: "entregue", email: (r as any).dev ? "nao_configurado" : r.ok ? "enviado" : "falhou" } });
  }
}

/** Pedidos manuais sem proposta, para o aviso no painel da equipe. */
export async function manualPendingCount() {
  const rows = await db.select({ id: inquiries.id }).from(inquiries).leftJoin(operations, eq(operations.inquiryId, inquiries.id)).where(and(eq(inquiries.requestMode, "manual"), sql`${operations.id} is null`));
  return rows.length;
}
