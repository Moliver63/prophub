import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { and, desc, eq, inArray } from "drizzle-orm";
import { router, authed, staffProcedure, audit } from "../trpc";
import { db } from "../../db";
import { hubClients, partners, inquiries, offers, operations, caseEvents, notifications, alertRules, shares, outbox, dataFlows, users } from "../../schema";
import { clientAccess, myClients, createFxInquiry, inquiryView, offerSummary, logEvent, notifyCase, isStaff, NoOffersError } from "./service";
import { createManualRequest, sendManualProposal, statusMap, displayStatus, isHouse, manualPendingCount } from "./manual";
import { MANUAL_STATUS_LABEL } from "../../../shared/fxmanual";
import { evaluateAlerts } from "./alerts";
import { DEFAULT_PRICING } from "./connectors";
import { getHistory, getQuote } from "../integrations/ptax";
import { sendMail, mailLayout, emitEvent, processOutbox } from "../integrations/notify";
import { forecastFx, impactBrl } from "../../../shared/forecast";
import { syncInquiry } from "../crm/sync";
import { rankOffers, explainDifference, priceFx, type FxQuote } from "../../../shared/fx";
import { FX_CURRENCIES, INTEGRATION_REGISTRY, PRODUCTS, OPERATION_STATUS_LABEL, type OperationStatus } from "../../../shared/products";
import { env } from "../../env";

const str = (n: number) => z.string().trim().max(n);
const fail = (code: "NOT_FOUND" | "FORBIDDEN" | "BAD_REQUEST", message: string): never => { throw new TRPCError({ code, message }); };

async function loadInquiry(user: typeof users.$inferSelect, id: number) {
  const view = await inquiryView(id); if (!view) return fail("NOT_FOUND", "Consulta não encontrada.");
  const acc = await clientAccess(user, view.inquiry.clientId); if (!acc) return fail("FORBIDDEN", "Você não tem acesso a esta consulta.");
  if (acc.as === "cliente" && !view.inquiry.sharedWithClient) return fail("FORBIDDEN", "Esta consulta ainda não foi compartilhada com você.");
  return { view, as: acc.as };
}

const prefsInput = z.object({ priority: z.enum(["custo", "prazo", "equilibrado"]).optional(), maxSettlementDays: z.number().int().min(0).max(10).nullable().optional(), preferredPartnerIds: z.array(z.number()).max(20).optional(), targetEffectiveRate: z.number().positive().nullable().optional() });

export const hubRouter = router({
  overview: authed.query(async ({ ctx }) => {
    const cl = await myClients(ctx.user);
    const ids = cl.map((c) => c.id);
    const inqs = ids.length ? await db.select().from(inquiries).where(inArray(inquiries.clientId, ids)).orderBy(desc(inquiries.createdAt)).limit(100) : [];
    const visible = isStaff(ctx.user) || ctx.user.role === "assessor" ? inqs : inqs.filter((i) => i.sharedWithClient);
    const st = await statusMap(visible);
    return {
      role: ctx.user.role, clients: cl.map((c) => ({ id: c.id, name: c.name, type: c.type, email: c.email, preferences: c.preferences })),
      products: PRODUCTS.map((p) => ({ key: p.key, label: p.label, active: p.active, next: p.next ?? null })),
      inquiries: visible.map((i) => ({ id: i.id, protocol: i.protocol, product: i.product, clientId: i.clientId, params: i.params, createdAt: i.createdAt, status: st.get(i.id) ?? "consulta", manual: i.requestMode === "manual" })),
      statusLabels: { ...OPERATION_STATUS_LABEL, ...MANUAL_STATUS_LABEL },
    };
  }),

  createClient: authed.input(z.object({ type: z.enum(["PF", "PJ"]), name: str(160).min(2), email: str(160).email(), phone: str(40).optional(), document: str(30).optional() })).mutation(async ({ input, ctx }) => {
    if (!(isStaff(ctx.user) || ctx.user.role === "assessor")) fail("FORBIDDEN", "Somente assessor ou equipe cadastra clientes.");
    const [c] = await db.insert(hubClients).values({ ...input, email: input.email.toLowerCase(), advisorId: ctx.user.role === "assessor" ? ctx.user.id : null }).returning();
    await audit(ctx.user.email, "hubclient.create", "hub_client", c.id);
    return c;
  }),

  setPreferences: authed.input(z.object({ clientId: z.number(), prefs: prefsInput })).mutation(async ({ input, ctx }) => {
    const acc = await clientAccess(ctx.user, input.clientId); if (!acc) return fail("FORBIDDEN", "Sem acesso.");
    await db.update(hubClients).set({ preferences: input.prefs as Record<string, unknown> }).where(eq(hubClients.id, input.clientId));
    return { ok: true };
  }),

  currencies: authed.query(() => [...FX_CURRENCIES]),

  /** Consulta de câmbio: o cliente (ou o assessor por ele) informa objetivo e dados e autoriza a consulta aos parceiros. */
  createFxInquiry: authed.input(z.object({
    clientId: z.number(), direction: z.enum(["saida", "entrada"]), currency: z.enum(FX_CURRENCIES), amountForeign: z.number().positive().max(1e9),
    purpose: str(120).optional(), targetEffectiveRate: z.number().positive().nullable().optional(),
    consent: z.literal(true, { error: "Autorize o envio dos dados da consulta aos parceiros." }),
    shareWithClient: z.boolean().default(true),
  })).mutation(async ({ input, ctx }) => {
    const acc = await clientAccess(ctx.user, input.clientId); if (!acc) return fail("FORBIDDEN", "Sem acesso a este cliente.");
    try {
      const inq = await createFxInquiry({ clientId: input.clientId, createdBy: ctx.user.id, params: { direction: input.direction, currency: input.currency, amountForeign: input.amountForeign, purpose: input.purpose, targetEffectiveRate: input.targetEffectiveRate ?? null }, actor: `${acc.as}:${ctx.user.email}`, sharedWithClient: acc.as === "cliente" ? true : input.shareWithClient, consentBy: acc.as === "cliente" ? ctx.user.email : `${ctx.user.email} (assessor, em nome do cliente)` });
      await audit(ctx.user.email, "inquiry.create", "inquiry", inq.id);
      void syncInquiry(inq.id);
      return { noOffers: false as const, id: inq.id, protocol: inq.protocol };
    } catch (e: any) {
      if (e instanceof NoOffersError) { console.warn(`[hub] consulta sem ofertas (${e.reason})`); return { noOffers: true as const, message: e.message }; }
      return fail("BAD_REQUEST", e.message);
    }
  }),

  /** Pedido de cotação à equipe quando a consulta automática não trouxe ofertas. Mesma chave = mesmo pedido. */
  requestManualQuote: authed.input(z.object({
    clientId: z.number(), direction: z.enum(["saida", "entrada"]), currency: z.enum(FX_CURRENCIES), amountForeign: z.number().positive().max(1e9),
    purpose: str(120).optional(), targetEffectiveRate: z.number().positive().max(1e4).nullable().optional(),
    requestKey: z.string().trim().min(8).max(64),
  })).mutation(async ({ input, ctx }) => {
    const acc = await clientAccess(ctx.user, input.clientId); if (!acc) return fail("FORBIDDEN", "Sem acesso a este cliente.");
    try {
      const r = await createManualRequest({ clientId: input.clientId, createdBy: ctx.user.id, actor: `${acc.as}:${ctx.user.email}`, requestKey: input.requestKey, params: { direction: input.direction, currency: input.currency, amountForeign: input.amountForeign, purpose: input.purpose, targetEffectiveRate: input.targetEffectiveRate ?? null } });
      if (!r.duplicate) { await audit(ctx.user.email, "inquiry.manual_request", "inquiry", r.inquiry.id); void syncInquiry(r.inquiry.id); }
      return { id: r.inquiry.id, protocol: r.inquiry.protocol, duplicate: r.duplicate };
    } catch (e: any) { return fail("BAD_REQUEST", e.message); }
  }),

  /** Equipe envia a proposta de um pedido manual: taxa, IOF, tarifas, prazo e validade. Publica no portal do cliente. */
  sendManualProposal: staffProcedure.input(z.object({
    inquiryId: z.number(), rate: z.number().positive().max(1e4), iofPct: z.number().min(0).max(25), feesBrl: z.number().min(0).max(1e7),
    settlementDays: z.number().int().min(0).max(10), validUntil: z.string().min(10).max(40), reference: str(80).optional(), note: str(300).optional(),
  })).mutation(async ({ input, ctx }) => {
    try {
      const r = await sendManualProposal(input, ctx.user.email);
      await audit(ctx.user.email, r.renewed ? "proposal.manual_renew" : "proposal.manual_send", "inquiry", input.inquiryId);
      void syncInquiry(input.inquiryId);
      return r;
    } catch (e: any) { return fail("BAD_REQUEST", e.message); }
  }),
  manualPending: staffProcedure.query(() => manualPendingCount()),

  inquiry: authed.input(z.object({ id: z.number(), sort: z.enum(["preferencia", "custo", "prazo", "validade"]).default("preferencia") })).query(async ({ input, ctx }) => {
    const { view, as } = await loadInquiry(ctx.user, input.id);
    const params = view.inquiry.params as any;
    const priced = view.offers.filter((o) => o.quote && o.status !== "recusada");
    const order = rankOffers(priced.map((o) => ({ id: o.id, partnerId: o.partnerId, partnerName: o.partnerName, kind: o.kind, finalCost: o.quote!.finalCost, effectiveRate: o.quote!.effectiveRate, settlementDays: o.quote!.settlementDays, expiresAt: o.expiresAt ? new Date(o.expiresAt).getTime() : null })), params.direction, view.preferences, input.sort);
    const pos = new Map(order.map((o) => [o.id, o.rank]));
    const sorted = [...view.offers].sort((a, b) => (pos.get(a.id) ?? 999) - (pos.get(b.id) ?? 999));
    const top = order[0], second = order[1];
    const explain = top && second ? explainDifference({ partnerName: top.partnerName, q: priced.find((o) => o.id === top.id)!.quote as FxQuote }, { partnerName: second.partnerName, q: priced.find((o) => o.id === second.id)!.quote as FxQuote }, params.direction) : [];
    const mine = view.operation ? view.offers.find((o) => o.id === view.operation!.offerId) : null;
    const display = displayStatus(view.inquiry, view.operation, mine ? { expiresAt: mine.expiresAt } : null);
    return { ...view, offers: sorted, as, explain, sort: input.sort, manual: view.inquiry.requestMode === "manual", display, kindLabels: { simulacao: "Simulação", proposta: "Proposta formal", contratada: "Contratada" } };
  }),

  /** Cliente pede a proposta formal de uma oferta. Cria a operação e a tarefa do parceiro no fluxo. */
  requestFormal: authed.input(z.object({ inquiryId: z.number(), offerId: z.number() })).mutation(async ({ input, ctx }) => {
    const { view, as } = await loadInquiry(ctx.user, input.inquiryId);
    const o = view.offers.find((x) => x.id === input.offerId); if (!o) return fail("NOT_FOUND", "Oferta não encontrada.");
    if (view.operation) return fail("BAD_REQUEST", "Já existe uma operação em andamento nesta consulta.");
    const [op] = await db.insert(operations).values({ inquiryId: view.inquiry.id, offerId: o.id, clientId: view.inquiry.clientId, product: "cambio", status: o.kind === "proposta" && !o.expired ? "aguardando_confirmacao" : "proposta_solicitada" }).returning();
    await db.update(offers).set({ status: "escolhida", updatedAt: new Date() }).where(eq(offers.id, o.id));
    await logEvent({ inquiryId: view.inquiry.id, operationId: op.id, stepKey: "proposta", label: o.kind === "proposta" && !o.expired ? `Proposta formal de ${o.partnerName} disponível para confirmação` : `Proposta formal solicitada a ${o.partnerName}`, owner: as === "cliente" ? "cliente" : "assessor", actor: ctx.user.email });
    if (!(o.kind === "proposta" && !o.expired)) await logEvent({ inquiryId: view.inquiry.id, operationId: op.id, stepKey: "proposta", label: `${o.partnerName} deve devolver a proposta formal com validade`, owner: "parceiro", mode: "manual", status: "pendente", actor: "hub" });
    await db.insert(dataFlows).values({ clientId: view.inquiry.clientId, inquiryId: view.inquiry.id, direction: "enviado", counterparty: o.partnerName, dataset: "Pedido de proposta formal", fields: ["protocolo", "moeda", "valor", "finalidade", "identificação do cliente"], mode: o.source.startsWith("API") ? "api" : "manual" });
    await notifyCase(view.inquiry.clientId, "Pedido de proposta formal registrado", `Protocolo ${view.inquiry.protocol}. Acompanhe a etapa no hub.`, `/hub/consulta/${view.inquiry.id}`, { client: as !== "cliente", advisor: true, channels: ["app"] });
    emitEvent("operation.requested", { protocol: view.inquiry.protocol, partner: o.partnerName });
    void syncInquiry(view.inquiry.id);
    return { operationId: op.id };
  }),

  /** Equipe lança a proposta formal recebida do parceiro (etapa manual) ou renova validade. */
  registerProposal: staffProcedure.input(z.object({ offerId: z.number(), rate: z.number().positive(), fees: z.number().min(0).default(0), iof: z.number().min(0).default(0), ir: z.number().min(0).default(0), settlementDays: z.number().int().min(0).max(10), validMinutes: z.number().int().min(5).max(10080), reference: str(80).optional(), recipientReceives: z.number().positive().optional(), pendencies: z.array(str(200)).max(10).default([]) })).mutation(async ({ input, ctx }) => {
    const [o] = await db.select().from(offers).where(eq(offers.id, input.offerId)).limit(1); if (!o) return fail("NOT_FOUND", "Oferta não encontrada.");
    const [inq] = await db.select().from(inquiries).where(eq(inquiries.id, o.inquiryId)).limit(1);
    const params = inq.params as any; const ref = inq.referenceRate as any; const out = params.direction === "saida";
    const gross = params.amountForeign * input.rate;
    const finalCost = out ? gross + input.iof + input.ir + input.fees : gross - input.iof - input.ir - input.fees;
    const referenceRate = out ? ref.sell : ref.buy;
    const quote: FxQuote = { referenceRate, rate: input.rate, spreadPct: ((input.rate - referenceRate) / referenceRate) * 100 * (out ? 1 : -1), gross, iof: input.iof, ir: input.ir, fees: input.fees, finalCost, effectiveRate: finalCost / params.amountForeign, vsReferencePct: ((finalCost / params.amountForeign - referenceRate) / referenceRate) * 100, recipientReceives: input.recipientReceives ?? params.amountForeign, settlementDays: input.settlementDays };
    await db.update(offers).set({ kind: "proposta", status: o.status === "escolhida" ? "escolhida" : "valida", metrics: { quote }, expiresAt: new Date(Date.now() + input.validMinutes * 60000), source: "Proposta lançada pela equipe", partnerReference: input.reference, pendencies: input.pendencies, updatedAt: new Date() }).where(eq(offers.id, o.id));
    const [p] = await db.select().from(partners).where(eq(partners.id, o.partnerId)).limit(1);
    await db.insert(dataFlows).values({ clientId: inq.clientId, inquiryId: inq.id, direction: "recebido", counterparty: p.name, dataset: "Proposta formal de câmbio", fields: ["taxa", "tarifas", "tributos", "prazo", "validade"], mode: "manual" });
    await db.update(caseEvents).set({ status: "feito", at: new Date() }).where(and(eq(caseEvents.inquiryId, inq.id), eq(caseEvents.stepKey, "proposta"), eq(caseEvents.status, "pendente")));
    await logEvent({ inquiryId: inq.id, stepKey: "proposta", label: `Proposta formal de ${p.name} registrada (${input.reference ?? "sem referência"})`, owner: "parceiro", mode: "manual", actor: ctx.user.email });
    const [op] = await db.select().from(operations).where(eq(operations.offerId, o.id)).limit(1);
    if (op && op.status === "proposta_solicitada") await db.update(operations).set({ status: "aguardando_confirmacao", updatedAt: new Date() }).where(eq(operations.id, op.id));
    await notifyCase(inq.clientId, "Proposta formal recebida", `${p.name} enviou a proposta. Confira as condições e a validade e confirme se quiser seguir.`, `/hub/consulta/${inq.id}`);
    emitEvent("proposal.received", { protocol: inq.protocol, partner: p.name });
    await audit(ctx.user.email, "proposal.register", "offer", o.id);
    void syncInquiry(o.inquiryId);
    return { ok: true };
  }),

  /** Confirmação explícita do cliente. Só o próprio cliente confirma, sobre proposta formal dentro da validade. */
  confirm: authed.input(z.object({ inquiryId: z.number(), accept: z.literal(true, { error: "É preciso marcar a confirmação." }) })).mutation(async ({ input, ctx }) => {
    const { view, as } = await loadInquiry(ctx.user, input.inquiryId);
    if (as !== "cliente") return fail("FORBIDDEN", "A confirmação é feita pelo próprio cliente. O assessor pode orientar, mas não confirma por ele.");
    const op = view.operation; if (!op) return fail("BAD_REQUEST", "Peça a proposta formal antes de confirmar.");
    if (op.status === "proposta_solicitada") return fail("BAD_REQUEST", "A proposta formal do parceiro ainda não chegou. Você poderá confirmar assim que ela for registrada.");
    if (op.status !== "aguardando_confirmacao") return fail("BAD_REQUEST", "Esta operação não está aguardando confirmação.");
    const o = view.offers.find((x) => x.id === op.offerId)!;
    if (o.kind !== "proposta") return fail("BAD_REQUEST", "Só uma proposta formal do parceiro pode ser confirmada. Simulação não é oferta firme.");
    if (!o.expiresAt || o.expired) return fail("BAD_REQUEST", "A validade desta proposta acabou. Peça uma nova.");
    await db.update(operations).set({ status: "confirmada_cliente", confirmedAt: new Date(), confirmedBy: ctx.user.email, confirmationIp: ctx.req.ip ?? null, updatedAt: new Date() }).where(eq(operations.id, op.id));
    await logEvent({ inquiryId: view.inquiry.id, operationId: op.id, stepKey: "confirmacao", label: `Cliente confirmou a proposta de ${o.partnerName} (${o.quote!.effectiveRate.toFixed(4)} por unidade, válida até ${new Date(o.expiresAt).toLocaleString("pt-BR")})`, owner: "cliente", actor: ctx.user.email });
    await logEvent({ inquiryId: view.inquiry.id, operationId: op.id, stepKey: "contratacao", label: `${o.partnerName} precisa efetivar a contratação nas condições do parceiro`, owner: "parceiro", mode: "manual", status: "pendente", actor: "hub" });
    await notifyCase(view.inquiry.clientId, "Cliente confirmou a proposta", `Protocolo ${view.inquiry.protocol}. Falta o parceiro efetivar a contratação.`, `/hub/consulta/${view.inquiry.id}`, { client: false, advisor: true });
    emitEvent("operation.confirmed", { protocol: view.inquiry.protocol, partner: o.partnerName });
    await audit(ctx.user.email, "operation.confirm", "operation", op.id);
    void syncInquiry(input.inquiryId);
    return { ok: true };
  }),

  /** Equipe avança a operação conforme o parceiro responde. Contratada só depois da confirmação do cliente. */
  advance: staffProcedure.input(z.object({ inquiryId: z.number(), to: z.enum(["contratada", "liquidada", "cancelada"]), note: str(300).optional() })).mutation(async ({ input, ctx }) => {
    const view = await inquiryView(input.inquiryId); if (!view?.operation) return fail("BAD_REQUEST", "Não há operação nesta consulta.");
    const op = view.operation;
    if (input.to === "contratada" && !(op.status === "confirmada_cliente" && op.confirmedAt)) return fail("BAD_REQUEST", "A contratação exige a confirmação explícita do cliente.");
    if (input.to === "liquidada" && op.status !== "contratada") return fail("BAD_REQUEST", "Só uma operação contratada pode ser liquidada.");
    if (op.status === "liquidada" || op.status === "cancelada") return fail("BAD_REQUEST", "Operação já encerrada.");
    await db.update(operations).set({ status: input.to, updatedAt: new Date() }).where(eq(operations.id, op.id));
    const o = view.offers.find((x) => x.id === op.offerId)!;
    const step = { contratada: ["contratacao", `${o.partnerName} efetivou a contratação`], liquidada: ["liquidacao", `Operação liquidada por ${o.partnerName}`], cancelada: ["cancelamento", "Operação cancelada"] }[input.to];
    await db.update(caseEvents).set({ status: "feito", at: new Date() }).where(and(eq(caseEvents.inquiryId, input.inquiryId), eq(caseEvents.stepKey, step[0]), eq(caseEvents.status, "pendente")));
    await logEvent({ inquiryId: input.inquiryId, operationId: op.id, stepKey: step[0], label: step[1] + (input.note ? `. ${input.note}` : ""), owner: "parceiro", mode: "manual", actor: ctx.user.email });
    if (input.to === "contratada") await logEvent({ inquiryId: input.inquiryId, operationId: op.id, stepKey: "liquidacao", label: "Aguardando liquidação e comprovante", owner: "parceiro", mode: "manual", status: "pendente", actor: "hub" });
    await notifyCase(view.inquiry.clientId, `Operação ${OPERATION_STATUS_LABEL[input.to as OperationStatus].toLowerCase()}`, `Protocolo ${view.inquiry.protocol}.${input.note ? " " + input.note : ""}`, `/hub/consulta/${input.inquiryId}`);
    emitEvent(`operation.${input.to}`, { protocol: view.inquiry.protocol, partner: o.partnerName });
    await audit(ctx.user.email, `operation.${input.to}`, "operation", op.id);
    void syncInquiry(input.inquiryId);
    return { ok: true };
  }),

  /** Compartilha o resumo por e-mail, WhatsApp direto (link com texto pronto) ou registro manual para grupos. */
  share: authed.input(z.object({ inquiryId: z.number(), offerId: z.number(), channel: z.enum(["email", "whatsapp_direto", "manual_grupo"]), recipient: str(160).optional() })).mutation(async ({ input, ctx }) => {
    const { view } = await loadInquiry(ctx.user, input.inquiryId);
    const sum = offerSummary(view, input.offerId); if (!sum) return fail("NOT_FOUND", "Oferta sem valores para compartilhar.");
    let status = "manual", link: string | null = null;
    if (input.channel === "email") {
      const to = input.recipient ?? view.client.email; if (!/^\S+@\S+\.\S+$/.test(to)) return fail("BAD_REQUEST", "E-mail inválido.");
      const html = mailLayout(sum.kind === "contratada" ? "Comprovante da operação" : "Resumo da oferta de câmbio", `<pre style="font-family:inherit;white-space:pre-wrap">${sum.text.replace(/</g, "&lt;")}</pre>`);
      const r = await sendMail(to, `Câmbio · ${view.inquiry.protocol}`, html);
      const sent = r.ok && !(r as any).dev; status = sent ? "enviado" : "falhou";
      await db.insert(shares).values({ inquiryId: input.inquiryId, offerId: input.offerId, channel: input.channel, recipient: to, status, kind: sum.kind, sharedBy: ctx.user.email });
      return { status, link, text: sum.text, message: sent ? "E-mail enviado." : "O envio de e-mail não está ativo neste ambiente. Copie o texto e envie manualmente." };
    }
    if (input.channel === "whatsapp_direto") {
      const digits = (input.recipient ?? view.client.phone ?? "").replace(/\D/g, "");
      if (digits.length < 10) return fail("BAD_REQUEST", "Informe o número com DDD para abrir a conversa.");
      link = `https://wa.me/${digits.length <= 11 ? "55" + digits : digits}?text=${encodeURIComponent(sum.text)}`; status = "link_aberto";
    }
    await db.insert(shares).values({ inquiryId: input.inquiryId, offerId: input.offerId, channel: input.channel, recipient: input.recipient ?? null, status, kind: sum.kind, sharedBy: ctx.user.email });
    return { status, link, text: sum.text, message: input.channel === "manual_grupo" ? "Grupos não têm integração direta. Copie o texto, envie no grupo e o envio fica registrado aqui." : "Abra o link para enviar a mensagem pronta." };
  }),

  /** Projeção: dado observado (PTAX), cenário (projeção) e impacto no valor do cliente, cada bloco rotulado. */
  forecast: authed.input(z.object({ currency: z.enum(FX_CURRENCIES), horizonDays: z.number().int().min(5).max(90).default(30), amountForeign: z.number().positive().optional(), direction: z.enum(["saida", "entrada"]).default("saida") })).query(async ({ input }) => {
    const [h, spot] = await Promise.all([getHistory(input.currency, 160), getQuote(input.currency)]);
    const f = forecastFx(h.closes, input.horizonDays);
    return {
      observado: { label: "Dado observado", currency: input.currency, spot: spot.sell, refDate: spot.refDate, source: spot.source, observations: h.closes.length, lastClose: h.last },
      projecao: { label: "Projeção estatística, não é promessa nem proposta", ...f },
      impacto: input.amountForeign ? impactBrl(f, input.amountForeign, input.direction) : null,
    };
  }),

  alerts: authed.input(z.object({ clientId: z.number() })).query(async ({ input, ctx }) => {
    if (!(await clientAccess(ctx.user, input.clientId))) return fail("FORBIDDEN", "Sem acesso.");
    return db.select().from(alertRules).where(eq(alertRules.clientId, input.clientId)).orderBy(desc(alertRules.id));
  }),
  createAlert: authed.input(z.object({ clientId: z.number(), currency: z.enum(FX_CURRENCIES), direction: z.enum(["saida", "entrada"]), amountForeign: z.number().positive(), targetEffectiveRate: z.number().positive(), channels: z.array(z.enum(["app", "email", "whatsapp"])).min(1), notifyClient: z.boolean().default(true), notifyAdvisor: z.boolean().default(true) })).mutation(async ({ input, ctx }) => {
    if (!(await clientAccess(ctx.user, input.clientId))) return fail("FORBIDDEN", "Sem acesso.");
    const { clientId, channels, notifyClient, notifyAdvisor, ...params } = input;
    const [r] = await db.insert(alertRules).values({ clientId, createdBy: ctx.user.id, kind: "fx_target_cost", params, channels, notifyClient, notifyAdvisor }).returning();
    return r;
  }),
  toggleAlert: authed.input(z.object({ id: z.number(), active: z.boolean() })).mutation(async ({ input, ctx }) => {
    const [r] = await db.select().from(alertRules).where(eq(alertRules.id, input.id)).limit(1); if (!r || !(await clientAccess(ctx.user, r.clientId))) return fail("FORBIDDEN", "Sem acesso.");
    await db.update(alertRules).set({ active: input.active }).where(eq(alertRules.id, input.id)); return { ok: true };
  }),
  deleteAlert: authed.input(z.object({ id: z.number() })).mutation(async ({ input, ctx }) => {
    const [r] = await db.select().from(alertRules).where(eq(alertRules.id, input.id)).limit(1); if (!r || !(await clientAccess(ctx.user, r.clientId))) return fail("FORBIDDEN", "Sem acesso.");
    await db.delete(alertRules).where(eq(alertRules.id, input.id)); return { ok: true };
  }),
  runAlerts: staffProcedure.mutation(() => evaluateAlerts()),

  notifications: authed.query(async ({ ctx }) => db.select().from(notifications).where(eq(notifications.userId, ctx.user.id)).orderBy(desc(notifications.id)).limit(40)),
  readNotifications: authed.mutation(async ({ ctx }) => { await db.update(notifications).set({ readAt: new Date() }).where(eq(notifications.userId, ctx.user.id)); return { ok: true }; }),

  // ===== Equipe =====
  adminInquiries: staffProcedure.query(async () => {
    const rows = await db.select({ i: inquiries, c: hubClients.name }).from(inquiries).innerJoin(hubClients, eq(hubClients.id, inquiries.clientId)).orderBy(desc(inquiries.id)).limit(200);
    const st = await statusMap(rows.map((r) => r.i));
    const pend = await db.select().from(caseEvents).where(eq(caseEvents.status, "pendente"));
    return rows.map((r) => ({ id: r.i.id, protocol: r.i.protocol, client: r.c, params: r.i.params, createdAt: r.i.createdAt, status: st.get(r.i.id) ?? "consulta", manual: r.i.requestMode === "manual", pendencias: pend.filter((p) => p.inquiryId === r.i.id).map((p) => p.label) }));
  }),
  partnersList: staffProcedure.query(async () => (await db.select().from(partners).orderBy(partners.id)).filter((p) => !isHouse(p))),
  savePartner: staffProcedure.input(z.object({ id: z.number().optional(), name: str(120).min(2), kind: z.enum(["corretora_cambio", "banco", "seguradora", "credito"]), connectorMode: z.enum(["parametrizado", "manual", "http"]), active: z.boolean(), cambio: z.object({ spreadPct: z.number().min(0).max(30), feeBrl: z.number().min(0), feeForeign: z.number().min(0), iofPct: z.number().min(0).max(10), irPct: z.union([z.literal(0), z.literal(15), z.literal(25)]), settlementDays: z.number().int().min(0).max(10), validityMinutes: z.number().int().min(1).max(1440), cutoff: str(5).optional(), minAmount: z.number().min(0).optional(), maxAmount: z.number().min(0).optional(), currencies: z.array(z.string()).optional() }), httpUrl: str(300).url().optional(), httpSecret: z.string().min(16).max(120).optional() })).mutation(async ({ input, ctx }) => {
    const config: Record<string, any> = { cambio: { ...DEFAULT_PRICING, ...input.cambio } };
    if (input.connectorMode === "http" && input.httpUrl && input.httpSecret) config.http = { url: input.httpUrl, secret: input.httpSecret };
    const vals = { name: input.name, kind: input.kind, products: ["cambio"], connectorMode: input.connectorMode, active: input.active, config };
    if (input.id) { const [old] = await db.select().from(partners).where(eq(partners.id, input.id)).limit(1); if (old?.config.http && !config.http) config.http = old.config.http; await db.update(partners).set(vals).where(eq(partners.id, input.id)); }
    else await db.insert(partners).values(vals);
    await audit(ctx.user.email, "partner.save", "partner", input.id ?? input.name);
    return { ok: true };
  }),
  assessors: staffProcedure.query(() => db.select({ id: users.id, name: users.name, email: users.email }).from(users).where(eq(users.role, "assessor"))),
  assignAdvisor: staffProcedure.input(z.object({ clientId: z.number(), advisorId: z.number().nullable() })).mutation(async ({ input }) => { await db.update(hubClients).set({ advisorId: input.advisorId }).where(eq(hubClients.id, input.clientId)); return { ok: true }; }),
  outbox: staffProcedure.query(async () => ({ rows: await db.select().from(outbox).orderBy(desc(outbox.id)).limit(60), registry: INTEGRATION_REGISTRY, email: !!env.resendKey })),
  processOutbox: staffProcedure.mutation(() => processOutbox()),
  retryOutbox: staffProcedure.input(z.object({ id: z.number() })).mutation(async ({ input }) => { await db.update(outbox).set({ status: "pendente", attempts: 0, nextAttemptAt: new Date() }).where(eq(outbox.id, input.id)); return processOutbox(); }),
});
void priceFx;
