import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "../../db";
import { hubClients, partners, inquiries, offers, operations, caseEvents, consents, dataFlows, notifications, users, alertRules, shares } from "../../schema";
import { referenceQuote } from "./calcbase";
import { sendMail, mailLayout, emitEvent } from "../integrations/notify";
import { runConnector, pricingFromPartner } from "./connectors";
import { PRODUCT_BY_KEY, OPERATION_STATUS_LABEL, kindOfStatus, type OperationStatus } from "../../../shared/products";
import { priceFx, rankOffers, summaryText, type FxQuote, type FxRequest, type Preferences } from "../../../shared/fx";
import { env } from "../../env";
import crypto from "node:crypto";
import { MANUAL_UNAVAILABLE } from "../../../shared/fxmanual";
import { taxWithPtax } from "./taxes";
import { isTeamRole, isPortfolioRole } from "../../../shared/staff";

/** A consulta automática não trouxe nenhuma oferta. Nada foi gravado; o cliente pode pedir cotação à equipe. */
export class NoOffersError extends Error {
  constructor(public reason: string) { super(MANUAL_UNAVAILABLE); }
}

type User = typeof users.$inferSelect;
export const isStaff = (u: User) => isTeamRole(u.role);

/** Quem pode ver/operar um cliente: equipe, o assessor responsável ou o próprio cliente. */
export async function clientAccess(u: User, clientId: number) {
  const [c] = await db.select().from(hubClients).where(eq(hubClients.id, clientId)).limit(1);
  if (!c) return null;
  if (isStaff(u)) return { client: c, as: "equipe" as const };
  if (isPortfolioRole(u.role) && c.advisorId === u.id) return { client: c, as: "assessor" as const };
  // vínculo pelo e-mail só com e-mail confirmado: quem se cadastra com e-mail alheio não assume o cliente
  if (c.userId === u.id || (c.userId == null && !!u.emailVerifiedAt && c.email.toLowerCase() === u.email.toLowerCase())) {
    if (c.userId == null) await db.update(hubClients).set({ userId: u.id }).where(eq(hubClients.id, c.id));
    return { client: { ...c, userId: u.id }, as: "cliente" as const };
  }
  return null;
}

export async function myClients(u: User) {
  if (isStaff(u)) return db.select().from(hubClients).orderBy(desc(hubClients.createdAt)).limit(300);
  if (isPortfolioRole(u.role)) return db.select().from(hubClients).where(eq(hubClients.advisorId, u.id)).orderBy(desc(hubClients.createdAt));
  let rows = u.emailVerifiedAt
    ? await db.select().from(hubClients).where(sql`${hubClients.userId} = ${u.id} or (${hubClients.userId} is null and lower(${hubClients.email}) = ${u.email.toLowerCase()})`)
    : await db.select().from(hubClients).where(eq(hubClients.userId, u.id));
  if (rows.length === 0) {
    // e-mail ainda não confirmado e já existe cadastro da equipe com ele: não cria um segundo cadastro; espera a confirmação para vincular
    const pendingSame = !u.emailVerifiedAt && (await db.select({ id: hubClients.id }).from(hubClients).where(sql`${hubClients.userId} is null and lower(${hubClients.email}) = ${u.email.toLowerCase()}`).limit(1)).length > 0;
    if (pendingSame) return [];
    const [c] = await db.insert(hubClients).values({ userId: u.id, type: "PF", name: u.name, email: u.email, phone: u.phone }).returning(); rows = [c];
  }
  else for (const r of rows) if (!r.userId) await db.update(hubClients).set({ userId: u.id }).where(eq(hubClients.id, r.id));
  return rows;
}

const protocolOf = () => `CB-${new Date().getFullYear()}${String(new Date().getMonth() + 1).padStart(2, "0")}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

export async function logEvent(e: typeof caseEvents.$inferInsert) { await db.insert(caseEvents).values(e); }

/** Notifica quem acompanha o caso: cliente (se com login) e assessor. App + e-mail. */
export async function notifyCase(clientId: number, title: string, body: string, link: string, opts: { client?: boolean; advisor?: boolean; channels?: string[] } = {}) {
  const [c] = await db.select().from(hubClients).where(eq(hubClients.id, clientId)).limit(1); if (!c) return;
  const ids: number[] = []; if ((opts.client ?? true) && c.userId) ids.push(c.userId); if ((opts.advisor ?? true) && c.advisorId) ids.push(c.advisorId);
  const channels = opts.channels ?? ["app", "email"];
  for (const uid of [...new Set(ids)]) {
    const [u] = await db.select().from(users).where(eq(users.id, uid)).limit(1); if (!u) continue;
    const status: Record<string, string> = {};
    if (channels.includes("app")) status.app = "entregue";
    if (channels.includes("email")) { const r = await sendMail(u.email, title, mailLayout(title, `<p>${body}</p><p><a href="${env.appUrl}${link}">Abrir no hub</a></p>`)); status.email = (r as any).dev ? "nao_configurado" : r.ok ? "enviado" : "falhou"; }
    if (channels.includes("whatsapp")) status.whatsapp = "indisponivel_sem_modelo_aprovado";
    await db.insert(notifications).values({ userId: uid, title, body, link, channelStatus: status });
  }
}

export interface CreateInquiryInput {
  clientId: number; createdBy: number | null; params: { direction: "saida" | "entrada"; currency: string; amountForeign: number; purpose?: string; targetEffectiveRate?: number | null; profile?: "PF" | "PJ"; details?: Record<string, string> };
  actor: string; sharedWithClient: boolean; consentBy: string; onlyParametrized?: boolean; autoReason?: string;
}

/** Consulta de câmbio: valida consentimento, consulta parceiros compatíveis, registra ofertas, circulação de dados e linha do tempo. */
/**
 * Simulação sem gravar nada: PTAX e parceiros com condições cadastradas (cálculo interno, nenhum dado do cliente sai).
 * Usada pelo alerta de custo-alvo para não abrir consulta a cada verificação.
 */
export async function simulateFx(params: { direction: "saida" | "entrada"; currency: string; amountForeign: number; purpose?: string | null }) {
  const ref = await referenceQuote(params.currency).catch(() => ({ buy: null, sell: null, source: "indisponível" } as any));
  if (ref.buy == null || ref.sell == null) return { ok: false as const, reason: "Cotação de referência indisponível no momento." };
  const eligible = (await db.select().from(partners).where(eq(partners.active, true))).filter((p) => p.products.includes("cambio") && p.connectorMode === "parametrizado");
  if (eligible.length === 0) return { ok: false as const, reason: "Nenhuma instituição com condições cadastradas para cotação automática." };
  const request: FxRequest = { direction: params.direction, currency: params.currency as any, amountForeign: params.amountForeign };
  const quotes: { partnerId: number; partnerName: string; effectiveRate: number }[] = [];
  for (const p of eligible) {
    const tax = await taxWithPtax(params.purpose, params.direction, params.currency);
    const res = await runConnector(p, { request, ref: { buy: ref.buy, sell: ref.sell, source: String(ref.source).startsWith("BCB") ? "PTAX BCB" : ref.source }, protocol: "SIMULACAO", purpose: params.purpose ?? undefined, tax }).catch(() => null);
    if (res && res.type === "offer" && res.quote) quotes.push({ partnerId: p.id, partnerName: p.name, effectiveRate: res.quote.effectiveRate });
  }
  if (!quotes.length) return { ok: false as const, reason: "As instituições não devolveram cotação para esta finalidade." };
  const best = params.direction === "saida" ? quotes.reduce((a, b) => (b.effectiveRate < a.effectiveRate ? b : a)) : quotes.reduce((a, b) => (b.effectiveRate > a.effectiveRate ? b : a));
  return { ok: true as const, best, ref: { buy: Number(ref.buy), sell: Number(ref.sell), refDate: ref.refDate ?? null } };
}

export async function createFxInquiry(inp: CreateInquiryInput) {
  const [client] = await db.select().from(hubClients).where(eq(hubClients.id, inp.clientId)).limit(1);
  if (!client) throw new Error("Cliente não encontrado.");
  const ref = await referenceQuote(inp.params.currency).catch(() => ({ buy: null, sell: null } as any));
  if (ref.buy == null || ref.sell == null) throw new NoOffersError("Cotação de referência indisponível.");
  const eligible = (await db.select().from(partners).where(eq(partners.active, true))).filter((p) => p.products.includes("cambio") && (!inp.onlyParametrized || p.connectorMode === "parametrizado"));
  if (eligible.length === 0) throw new NoOffersError("Nenhum parceiro de câmbio ativo.");
  const prefs = (client.preferences ?? {}) as Preferences;
  // Consulta os parceiros antes de gravar: sem nenhuma oferta, nada fica registrado e o cliente pode pedir cotação à equipe.
  const protocol = protocolOf();
  const request: FxRequest = { direction: inp.params.direction, currency: inp.params.currency, amountForeign: inp.params.amountForeign };
  // em paralelo: uma API lenta não soma tempo às outras
  const results = await Promise.all(eligible.map(async (p) => ({
    p,
    res: await runConnector(p, { request, ref: { buy: ref.buy, sell: ref.sell, source: ref.source.startsWith("BCB") ? "PTAX BCB" : ref.source }, protocol, purpose: inp.params.purpose, tax: await taxWithPtax(inp.params.purpose, inp.params.direction, inp.params.currency), maxSettlementDays: prefs.maxSettlementDays ?? null })
      .catch((e: any) => ({ type: "skip" as const, reason: String(e?.message ?? e) })),
  })));
  if (!results.some((r) => r.res.type === "offer")) {
    const failed = results.filter((r) => r.res.type === "pending" && r.res.apiFailed);
    if (!failed.length || inp.createdBy == null) throw new NoOffersError("Nenhum parceiro devolveu oferta.");
    // API fora do ar não trava o cliente: vira pedido à equipe, no mesmo fluxo da cotação manual.
    const { createManualRequest } = await import("./manual");
    const { inquiry, duplicate } = await createManualRequest({ clientId: client.id, createdBy: inp.createdBy, actor: inp.actor, requestKey: `api-${protocol}`, protocol, params: inp.params });
    if (!duplicate) for (const { p, res } of failed) if (res.type === "pending" && res.sent) await db.insert(dataFlows).values({ clientId: client.id, inquiryId: inquiry.id, direction: "enviado", counterparty: p.name, dataset: "Consulta de câmbio", fields: res.sent, mode: "api" });
    return inquiry;
  }
  const [inq] = await db.insert(inquiries).values({
    protocol, product: "cambio", clientId: client.id, createdBy: inp.createdBy,
    params: inp.params, prefsSnapshot: { ...prefs, targetEffectiveRate: inp.params.targetEffectiveRate ?? prefs.targetEffectiveRate ?? null },
    sharedWithClient: inp.sharedWithClient, referenceRate: { symbol: ref.symbol, buy: ref.buy, sell: ref.sell, refDate: ref.refDate, refAt: ref.refAt ?? null, source: ref.source },
  }).returning();
  await db.insert(consents).values({ clientId: client.id, inquiryId: inq.id, scope: "consulta_cambio", partnerIds: eligible.map((p) => p.id), fields: ["produto", "direção", "moeda", "valor", "finalidade", "prazo desejado"], grantedBy: inp.consentBy });
  await logEvent({ inquiryId: inq.id, label: inp.autoReason ?? "Consulta criada e consentimento registrado", owner: inp.autoReason ? "hub" : "cliente", actor: inp.actor });
  await db.insert(dataFlows).values({ clientId: client.id, inquiryId: inq.id, direction: "recebido", counterparty: ref.source.startsWith("BCB") ? "Banco Central (PTAX)" : ref.source, dataset: `Cotação de referência ${ref.symbol}`, fields: ["compra", "venda", "data"], mode: "api" });

  for (const { p, res } of results) {
    if (res.type === "skip") continue;
    if (res.type === "offer") {
      await db.insert(offers).values({ inquiryId: inq.id, partnerId: p.id, kind: res.kind, status: "valida", metrics: { quote: res.quote, ...(res.internal ? { internal: res.internal } : {}) }, expiresAt: res.expiresAt, source: res.source, partnerReference: res.reference, pendencies: res.pendencies });
      if (res.sent) await db.insert(dataFlows).values({ clientId: client.id, inquiryId: inq.id, direction: "enviado", counterparty: p.name, dataset: "Consulta de câmbio", fields: res.sent, mode: "api" });
      await db.insert(dataFlows).values({ clientId: client.id, inquiryId: inq.id, direction: "recebido", counterparty: res.sent ? p.name : `Condições cadastradas de ${p.name}`, dataset: res.kind === "proposta" ? "Proposta de câmbio" : "Parâmetros de preço (cálculo interno, nenhum dado do cliente enviado)", fields: ["taxa", "tarifas", "prazo", "validade"], mode: res.sent ? "api" : "calculo" });
    } else {
      await db.insert(offers).values({ inquiryId: inq.id, partnerId: p.id, kind: "simulacao", status: "aguardando_parceiro", metrics: null, expiresAt: null, source: res.source, pendencies: res.pendencies });
      await logEvent({ inquiryId: inq.id, stepKey: "proposta", label: `${p.name}: ${res.reason}`, owner: "parceiro", mode: "manual", status: "pendente", actor: "hub" });
    }
  }
  emitEvent("inquiry.created", { protocol: inq.protocol, product: "cambio", clientId: client.id });
  return inq;
}

export interface OfferView { id: number; partnerId: number; partnerName: string; kind: "simulacao" | "proposta"; status: string; quote: FxQuote | null; expiresAt: string | null; expired: boolean; source: string; pendencies: string[]; updatedAt: string; reasons: string[]; rank: number | null; reference: string | null; iofPct: number | null }

export async function inquiryView(id: number) {
  const [inq] = await db.select().from(inquiries).where(eq(inquiries.id, id)).limit(1); if (!inq) return null;
  const [client] = await db.select().from(hubClients).where(eq(hubClients.id, inq.clientId)).limit(1);
  const rows = await db.select({ o: offers, pn: partners.name }).from(offers).innerJoin(partners, eq(partners.id, offers.partnerId)).where(eq(offers.inquiryId, id));
  const now = Date.now();
  const prefs = inq.prefsSnapshot as Preferences;
  const params = inq.params as any;
  const priced = rows.filter((r) => r.o.metrics?.quote && r.o.status !== "recusada");
  const ranked = rankOffers(priced.map((r) => ({ id: r.o.id, partnerId: r.o.partnerId, partnerName: r.pn, kind: r.o.kind as "simulacao" | "proposta", finalCost: r.o.metrics!.quote.finalCost, effectiveRate: r.o.metrics!.quote.effectiveRate, settlementDays: r.o.metrics!.quote.settlementDays, expiresAt: r.o.expiresAt ? new Date(r.o.expiresAt).getTime() : null })), params.direction, prefs);
  const rk = new Map(ranked.map((r) => [r.id, r]));
  const list: OfferView[] = rows.map((r) => ({
    id: r.o.id, partnerId: r.o.partnerId, partnerName: r.pn, kind: r.o.kind as any, status: r.o.status, quote: (r.o.metrics?.quote as FxQuote) ?? null,
    expiresAt: r.o.expiresAt ? new Date(r.o.expiresAt).toISOString() : null, expired: !!r.o.expiresAt && new Date(r.o.expiresAt).getTime() < now, source: r.o.source, pendencies: r.o.pendencies,
    updatedAt: new Date(r.o.updatedAt).toISOString(), reasons: rk.get(r.o.id)?.reasons ?? [], rank: rk.get(r.o.id)?.rank ?? null, reference: r.o.partnerReference, iofPct: (r.o.metrics?.iofPct as number | undefined) ?? null,
  }));
  const ops = await db.select().from(operations).where(eq(operations.inquiryId, id));
  const events = await db.select().from(caseEvents).where(eq(caseEvents.inquiryId, id)).orderBy(caseEvents.id);
  const flows = await db.select().from(dataFlows).where(eq(dataFlows.inquiryId, id)).orderBy(dataFlows.id);
  const sh = await db.select().from(shares).where(eq(shares.inquiryId, id)).orderBy(desc(shares.id));
  return { inquiry: inq, client, offers: list, operation: ops[0] ?? null, events, flows, shares: sh, preferences: prefs };
}

export function offerSummary(view: NonNullable<Awaited<ReturnType<typeof inquiryView>>>, offerId: number) {
  const o = view.offers.find((x) => x.id === offerId); if (!o?.quote) return null;
  const op = view.operation && view.operation.offerId === offerId ? (view.operation.status as OperationStatus) : null;
  const kind = op ? kindOfStatus(op) : o.kind;
  const params = view.inquiry.params as any;
  return { kind, text: summaryText({ kind, protocol: view.inquiry.protocol, partnerName: o.partnerName, direction: params.direction, currency: params.currency, amountForeign: params.amountForeign, q: o.quote, expiresAt: o.expiresAt, purpose: params.purpose }) };
}

export const statusLabel = (s: string) => OPERATION_STATUS_LABEL[s as OperationStatus] ?? s;
export { PRODUCT_BY_KEY, pricingFromPartner, alertRules, inArray, and };
