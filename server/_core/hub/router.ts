import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { and, desc, eq, inArray } from "drizzle-orm";
import { router, authed, staffProcedure, masterProcedure, audit } from "../trpc";
import { db } from "../../db";
import { hubClients, partners, inquiries, offers, operations, caseEvents, notifications, alertRules, shares, outbox, dataFlows, users } from "../../schema";
import { clientAccess, myClients, createFxInquiry, inquiryView, offerSummary, logEvent, notifyCase, isStaff, NoOffersError } from "./service";
import { createManualRequest, statusMap, displayStatus, isHouse, manualPendingCount } from "./manual";
import { saveProposal, confirmVersion, settle, moveOperation, closeWithInstitution, setBankReference, requestFormalOp, updateNature, versionsFor, publicVersion, FlowError } from "./proposals";
import { ensureClosingGroup, groupOnReversal } from "./groups";
import { syncClosing } from "../crm/sync";
import { bankPanel, saveApproval, addInstruction, confirmInstruction, discardInstruction, saveFxRules, getFxRules, BankError } from "./bank";
import { BANK_APPROVAL_STATUS, CHARGES } from "../../../shared/fxbank";
import { customsPanel, customsReport, saveDocument, allocate, reverseAllocation, deliverAllocation, savePendency, followup, ensureAutoPendency, CustomsError } from "./customs";
import { DOC_TYPES, PENDENCY_STATUS, CRITICALITY } from "../../../shared/customs";
import { listTaxRates, saveTaxRate } from "./taxes";
import { listRules, saveRule } from "./commissionRules";
import { COMMISSION_BASE_LABEL } from "../../../shared/commission";
import { indicators } from "../../schema";
import { loadCalcBase } from "./calcbase";
import { IR_OPTIONS, irBaseRate, irFactor, round2 } from "../../../shared/fxengine";
import { MANUAL_STATUS_LABEL } from "../../../shared/fxmanual";
import { evaluateAlerts, checkRule } from "./alerts";
import { DEFAULT_PRICING } from "./connectors";
import { activationBlock } from "./connectorsAdmin";
import { getHistory, getQuote, getPtaxD2 } from "../integrations/ptax";
import { isPortfolioRole } from "../../../shared/staff";
import { canReceiveClients } from "../../../shared/hierarchy";
import { sendMail, mailLayout, emitEvent, processOutbox } from "../integrations/notify";
import { forecastFx, impactBrl } from "../../../shared/forecast";
import { syncInquiry } from "../crm/sync";
import { rankOffers, explainDifference, priceFx, type FxQuote } from "../../../shared/fx";
import { FX_CURRENCIES, INTEGRATION_REGISTRY, PRODUCTS, OPERATION_STATUS_LABEL, type OperationStatus } from "../../../shared/products";
import { env } from "../../env";
import { getLayerSettings } from "../layers";
import { cleanFxDetails } from "../../../shared/layers";
import type { Profile } from "../../../shared/catalog";
import { brand } from "../../../shared/brand";

const str = (n: number) => z.string().trim().max(n);
/** Camadas no câmbio: pessoa e dados complementares. Com a chave desligada o servidor ignora os dois. */
const layerInput = { profile: z.enum(["PF", "PJ"]).optional(), details: z.record(z.string().max(60), z.string().max(2000)).optional() };
async function layerParams(input: { profile?: Profile; details?: Record<string, string> }): Promise<{ profile?: Profile; details?: Record<string, string> }> {
  if (!(await getLayerSettings()).on) return {};
  if (!input.profile) return fail("BAD_REQUEST", "Informe se a operação é de pessoa física ou jurídica.");
  const details = cleanFxDetails(input.profile, input.details);
  return { profile: input.profile, ...(Object.keys(details).length ? { details } : {}) };
}
/** As listas não levam os dados complementares; eles aparecem só dentro da consulta. */
const listParams = (p: Record<string, any>) => { const { details: _details, ...rest } = p; return rest; };
/** enquadramento cambial informado pela equipe (regras em shared/fxnature.ts) */
const natureInput = z.object({
  code: z.string().trim().min(2).max(20), manual: z.boolean().optional(), label: z.string().trim().max(200).nullish(), usdEquivalent: z.number().positive().max(1e10), usdSource: z.string().trim().max(120).nullish(),
  preferIV: z.boolean().optional(), bankAgreed: z.boolean().optional(), subnature: z.string().trim().max(160).nullish(), reviewNote: z.string().trim().max(300).nullish(),
});
const fail = (code: "NOT_FOUND" | "FORBIDDEN" | "BAD_REQUEST", message: string): never => { throw new TRPCError({ code, message }); };

async function loadInquiry(user: typeof users.$inferSelect, id: number) {
  const view = await inquiryView(id); if (!view) return fail("NOT_FOUND", "Consulta não encontrada.");
  const acc = await clientAccess(user, view.inquiry.clientId); if (!acc) return fail("FORBIDDEN", "Você não tem acesso a esta consulta.");
  if (acc.as === "cliente" && !view.inquiry.sharedWithClient) return fail("FORBIDDEN", "Esta consulta ainda não foi compartilhada com você.");
  return { view, as: acc.as };
}

/** Erros de regra de negócio viram 400 com a mensagem; o resto sobe como erro interno. */
const customsFail = (e: unknown): never => { if (e instanceof CustomsError) return fail("BAD_REQUEST", e.message); throw e; };
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { error: "Data no formato AAAA-MM-DD." });
const bankFail = (e: unknown): never => { if (e instanceof BankError) return fail("BAD_REQUEST", e.message); throw e; };
const flow = (e: unknown): never => { if (e instanceof FlowError) return fail("BAD_REQUEST", e.message); throw e; };

/** O IR foi aceito com a PTAX de D-2 do dia da proposta. Se no fechamento ela mudou a conta, a equipe é avisada; o valor aceito não muda sozinho. */
async function irDrift(inquiryId: number): Promise<string | null> {
  const view = await inquiryView(inquiryId); const p = view?.inquiry.params as any;
  const v = (await versionsFor(inquiryId)).find((x) => x.id === view?.operation?.confirmedVersionId);
  if (!v || !(v.irPct > 0)) return null;
  const d2 = await getPtaxD2(p.currency); if (!d2) return "Confira o IR com o banco: a PTAX de D-2 não respondeu agora.";
  const now = round2(round2(Number(p.amountForeign) * irBaseRate(v.clientRate, d2.sell)) * irFactor(v.irPct));
  const money = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  return Math.abs(now - v.quote.ir) < 0.01 ? null : `Confira o IR com o banco: a proposta usou ${money(v.quote.ir)} e, pela PTAX de D-2 de hoje (${d2.date.split("-").reverse().join("/")}), daria ${money(now)}.`;
}

type FullView = NonNullable<Awaited<ReturnType<typeof inquiryView>>>;
/**
 * Resposta montada pelo servidor para cada papel. Cliente e assessor recebem só o necessário:
 * sem referência interna, sem e-mails da equipe, sem custo, margem, comissão ou instituição de origem.
 * A equipe recebe os mesmos campos preenchidos e a lista de versões.
 */
async function viewFor(view: FullView, staff: boolean) {
  const i = view.inquiry; const op = view.operation;
  const versions = await versionsFor(i.id);
  const current = op ? versions.find((v) => v.offerId === op.offerId && v.current) ?? null : null;
  return {
    inquiry: { id: i.id, protocol: i.protocol, product: i.product, params: i.params, referenceRate: i.referenceRate, requestMode: i.requestMode, createdAt: i.createdAt },
    client: { name: view.client.name, type: view.client.type, ...(staff ? { id: view.client.id, email: view.client.email, phone: view.client.phone } : {}) },
    offers: view.offers.map((o) => ({ ...o, reference: staff ? o.reference : null })),
    operation: op ? {
      id: op.id, offerId: op.offerId, status: op.status, confirmedAt: op.confirmedAt, confirmedVersionId: op.confirmedVersionId, createdAt: op.createdAt, updatedAt: op.updatedAt, confirmedBy: staff ? op.confirmedBy : null,
      bankReference: op.bankReference, bankReferenceTemp: op.bankReferenceTemp, executedAt: op.executedAt, settledAt: op.settledAt,
      nature: op.nature ? (staff ? op.nature : { code: (op.nature as any).code, label: (op.nature as any).label }) : null,
    } : null,
    events: view.events.map((e) => ({ id: e.id, stepKey: e.stepKey, label: e.label, owner: e.owner, mode: e.mode, status: e.status, at: e.at, actor: staff ? e.actor : null })),
    flows: view.flows.map((f) => ({ id: f.id, at: f.at, direction: f.direction, counterparty: f.counterparty, dataset: f.dataset, fields: f.fields, mode: f.mode })),
    shares: view.shares.map((h) => ({ id: h.id, channel: h.channel, status: h.status, kind: h.kind, at: h.at, sharedBy: staff ? h.sharedBy : null, recipient: staff ? h.recipient : null })),
    preferences: view.preferences,
    proposal: current ? publicVersion(current) : null,
    versions: staff ? versions : null,
  };
}

const prefsInput = z.object({ priority: z.enum(["custo", "prazo", "equilibrado"]).optional(), maxSettlementDays: z.number().int().min(0).max(10).nullable().optional(), preferredPartnerIds: z.array(z.number()).max(20).optional(), targetEffectiveRate: z.number().positive().nullable().optional() });

export const hubRouter = router({
  overview: authed.query(async ({ ctx }) => {
    const cl = await myClients(ctx.user);
    const ids = cl.map((c) => c.id);
    const inqs = ids.length ? await db.select().from(inquiries).where(inArray(inquiries.clientId, ids)).orderBy(desc(inquiries.createdAt)).limit(100) : [];
    const visible = isStaff(ctx.user) || isPortfolioRole(ctx.user.role) ? inqs : inqs.filter((i) => i.sharedWithClient);
    const st = await statusMap(visible);
    return {
      role: ctx.user.role, clients: cl.map((c) => ({ id: c.id, name: c.name, type: c.type, email: c.email, preferences: c.preferences })),
      products: PRODUCTS.map((p) => ({ key: p.key, label: p.label, active: p.active, next: p.next ?? null })),
      inquiries: visible.map((i) => ({ id: i.id, protocol: i.protocol, product: i.product, clientId: i.clientId, params: listParams(i.params), createdAt: i.createdAt, status: st.get(i.id) ?? "consulta", manual: i.requestMode === "manual" })),
      statusLabels: { ...OPERATION_STATUS_LABEL, ...MANUAL_STATUS_LABEL },
    };
  }),

  createClient: authed.input(z.object({ type: z.enum(["PF", "PJ"]), name: str(160).min(2), email: str(160).email(), phone: str(40).optional(), document: str(30).optional() })).mutation(async ({ input, ctx }) => {
    if (!(isStaff(ctx.user) || isPortfolioRole(ctx.user.role))) fail("FORBIDDEN", "Somente assessor, correspondente ou equipe cadastra clientes.");
    const [c] = await db.insert(hubClients).values({ ...input, email: input.email.toLowerCase(), advisorId: isPortfolioRole(ctx.user.role) ? ctx.user.id : null }).returning();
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
    shareWithClient: z.boolean().default(true), ...layerInput,
  })).mutation(async ({ input, ctx }) => {
    const acc = await clientAccess(ctx.user, input.clientId); if (!acc) return fail("FORBIDDEN", "Sem acesso a este cliente.");
    const layer = await layerParams(input);
    try {
      const inq = await createFxInquiry({ clientId: input.clientId, createdBy: ctx.user.id, params: { direction: input.direction, currency: input.currency, amountForeign: input.amountForeign, purpose: input.purpose, targetEffectiveRate: input.targetEffectiveRate ?? null, ...layer }, actor: `${acc.as}:${ctx.user.email}`, sharedWithClient: acc.as === "cliente" ? true : input.shareWithClient, consentBy: acc.as === "cliente" ? ctx.user.email : `${ctx.user.email} (assessor, em nome do cliente)` });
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
    requestKey: z.string().trim().min(8).max(64), ...layerInput,
  })).mutation(async ({ input, ctx }) => {
    const acc = await clientAccess(ctx.user, input.clientId); if (!acc) return fail("FORBIDDEN", "Sem acesso a este cliente.");
    const layer = await layerParams(input);
    try {
      const r = await createManualRequest({ clientId: input.clientId, createdBy: ctx.user.id, actor: `${acc.as}:${ctx.user.email}`, requestKey: input.requestKey, params: { direction: input.direction, currency: input.currency, amountForeign: input.amountForeign, purpose: input.purpose, targetEffectiveRate: input.targetEffectiveRate ?? null, ...layer } });
      if (!r.duplicate) { await audit(ctx.user.email, "inquiry.manual_request", "inquiry", r.inquiry.id); void syncInquiry(r.inquiry.id); }
      return { id: r.inquiry.id, protocol: r.inquiry.protocol, duplicate: r.duplicate };
    } catch (e: any) { return fail("BAD_REQUEST", e.message); }
  }),

  /**
   * Equipe grava uma versão de proposta (pedido manual ou oferta de parceiro). Cada envio é uma versão nova;
   * a anterior fica no histórico. A confirmação do cliente aponta para a versão exata.
   */
  saveProposal: staffProcedure.input(z.object({
    inquiryId: z.number(), offerId: z.number().optional(), institutionId: z.number(), sourceReference: str(80).nullish(),
    costRate: z.number().positive().max(1e4).nullish(), clientRate: z.number().positive().max(1e4), iofPct: z.number().min(0).max(99.99),
    irPct: z.union([z.literal(0), z.literal(15), z.literal(25)]), institutionFeesBrl: z.number().min(0).max(1e7), passedFeesBrl: z.number().min(0).max(1e7),
    settlementDays: z.number().int().min(0).max(10), validUntil: z.string().min(10).max(40), clientNote: str(300).nullish(), internalNote: str(500).nullish(),
    allowLoss: z.boolean().optional(), nature: natureInput,
    /** natureza sem IOF e/ou sem IR, com o motivo */
    taxExempt: z.object({ iof: z.boolean(), ir: z.boolean(), reason: str(300) }).nullish(),
  })).mutation(async ({ input, ctx }) => {
    const r = await saveProposal(input, ctx.user).catch(flow);
    const v = r.version;
    await audit(ctx.user.email, v.version > 1 ? "proposal.version_renew" : "proposal.version_create", "proposal_version", v.id, {
      inquiryId: input.inquiryId, version: v.version, institutionId: input.institutionId, sourceReference: input.sourceReference ?? null, costRate: input.costRate ?? null,
      clientRate: input.clientRate, iofPct: input.iofPct, irPct: input.irPct, institutionFeesBrl: input.institutionFeesBrl, passedFeesBrl: input.passedFeesBrl,
      settlementDays: input.settlementDays, validUntil: input.validUntil, economics: v.economics, allowLoss: !!input.allowLoss, nature: v.nature, semImposto: v.taxExempt ?? null,
    });
    await notifyCase(r.inq.clientId, r.renewed ? "Proposta atualizada" : "Proposta de câmbio disponível", `Protocolo ${r.inq.protocol}. Confira a taxa, o custo total e a validade e confirme se quiser seguir.`, `/hub/consulta/${r.inq.id}`);
    emitEvent("proposal.received", { protocol: r.inq.protocol, version: v.version });
    void syncInquiry(input.inquiryId);
    return { versionId: v.id, version: v.version, renewed: r.renewed };
  }),
  /** Edita o enquadramento da operação (do catálogo ou inserido à mão), antes ou depois do fechamento. Não muda valores. */
  saveNature: staffProcedure.input(z.object({ inquiryId: z.number(), nature: natureInput })).mutation(async ({ input, ctx }) => {
    const r = await updateNature(input.inquiryId, input.nature, ctx.user).catch(flow);
    await audit(ctx.user.email, "operation.nature", "proposal_version", r.versionId, { inquiryId: input.inquiryId, before: r.before, after: r.after });
    if (r.closed) await ensureAutoPendency(input.inquiryId, ctx.user.email);
    return { ok: true, nature: r.after };
  }),
  /** PTAX de D-2 da moeda, para a prévia do IR na tela da equipe. */
  ptaxD2: staffProcedure.input(z.object({ currency: z.enum(FX_CURRENCIES) })).query(({ input }) => getPtaxD2(input.currency)),
  /** Instituições financeiras cadastradas, para escolher a origem da cotação. */
  institutions: staffProcedure.query(async () => { const { base } = await loadCalcBase(); return (await db.select().from(partners).orderBy(partners.name)).filter((p) => !isHouse(p) && (p.roles ?? []).includes("instituicao")).map((p) => ({ id: p.id, name: p.name, kind: p.kind, active: p.active, bankSharePct: base.institutions[String(p.id)]?.bankSharePct ?? null })); }),
  /** "Falta fazer" do painel, só para o Master. */
  pending: masterProcedure.query(async () => (await import("./pending")).pendingItems()),
  /** A trava do IOF/IR está ligada? (telas da equipe) */
  fxRules: staffProcedure.query(() => getFxRules()),
  taxRates: authed.query(async ({ ctx }) => (await listTaxRates()).map((r) => ({ id: r.id, purpose: r.purpose, direction: r.direction as "saida" | "entrada", iofPct: Number(r.iofPct), irPct: r.irPct, active: r.active, ...(isStaff(ctx.user) ? { note: r.note, updatedBy: r.updatedBy, updatedAt: r.updatedAt } : { note: null, updatedBy: null, updatedAt: null }) }))),
  saveTaxRate: masterProcedure.input(z.object({ purpose: str(80).min(2), direction: z.enum(["saida", "entrada"]), iofPct: z.number().min(0).max(99.99), irPct: z.union([z.literal(0), z.literal(15), z.literal(25)]), note: str(300).nullish(), active: z.boolean().default(true) }))
    .mutation(async ({ input, ctx }) => { try { return { id: (await saveTaxRate(input, ctx.user.email)).id }; } catch (e: any) { return fail("BAD_REQUEST", e.message); } }),
  irOptions: authed.query(() => [...IR_OPTIONS]),

  // ===== Comissões e origem dos clientes =====
  commissionRules: staffProcedure.query(async () => ({ rules: await listRules(), bases: COMMISSION_BASE_LABEL })),
  saveCommissionRule: masterProcedure.input(z.object({
    id: z.number().optional(), partyType: z.enum(["indicador", "parceiro"]), partyId: z.number(), product: str(60).default("*"), pct: z.number().min(0).max(100),
    base: z.enum(["margem_operacional", "resultado_liquido"]), contractRef: str(160).nullish(), active: z.boolean(),
  })).mutation(async ({ input, ctx }) => { try { const r = await saveRule(input, ctx.user.email); return { id: r.id }; } catch (e: any) { return fail("BAD_REQUEST", e.message); } }),
  /** Indicadores e parceiros comerciais que podem receber comissão. */
  commissionParties: staffProcedure.query(async () => ({
    indicators: await db.select({ id: indicators.id, name: indicators.legalName, status: indicators.status, pct: indicators.commissionPct }).from(indicators).orderBy(indicators.legalName),
    partners: (await db.select().from(partners).orderBy(partners.name)).filter((p) => !isHouse(p) && (p.roles ?? []).includes("parceiro")).map((p) => ({ id: p.id, name: p.name, active: p.active })),
  })),
  /** Clientes do hub com quem os trouxe (base das comissões nas operações do hub). */
  clientsReferral: staffProcedure.query(async () => db.select({ id: hubClients.id, name: hubClients.name, type: hubClients.type, indicatorId: hubClients.indicatorId, referralPartnerId: hubClients.referralPartnerId }).from(hubClients).orderBy(hubClients.name)),
  setClientReferral: masterProcedure.input(z.object({ clientId: z.number(), indicatorId: z.number().nullable(), referralPartnerId: z.number().nullable() })).mutation(async ({ input, ctx }) => {
    const [old] = await db.select().from(hubClients).where(eq(hubClients.id, input.clientId)).limit(1); if (!old) return fail("NOT_FOUND", "Cliente não encontrado.");
    if (input.referralPartnerId) { const [p] = await db.select().from(partners).where(eq(partners.id, input.referralPartnerId)).limit(1); if (!p || !(p.roles ?? []).includes("parceiro")) return fail("BAD_REQUEST", "Escolha um cadastro com papel de parceiro comercial."); }
    await db.update(hubClients).set({ indicatorId: input.indicatorId, referralPartnerId: input.referralPartnerId }).where(eq(hubClients.id, input.clientId));
    await audit(ctx.user.email, "hub_client.referral", "hub_client", input.clientId, { before: { indicatorId: old.indicatorId, referralPartnerId: old.referralPartnerId }, after: { indicatorId: input.indicatorId, referralPartnerId: input.referralPartnerId } });
    return { ok: true };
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
    const safe = await viewFor({ ...view, offers: sorted }, as === "equipe");
    return { ...safe, as, explain, sort: input.sort, manual: view.inquiry.requestMode === "manual", display, kindLabels: { simulacao: "Simulação", proposta: "Proposta formal", contratada: "Contratada" } };
  }),

  /** Cliente pede a proposta formal de uma oferta. Cria a operação e a tarefa do parceiro no fluxo. */
  requestFormal: authed.input(z.object({ inquiryId: z.number(), offerId: z.number() })).mutation(async ({ input, ctx }) => {
    const { view, as } = await loadInquiry(ctx.user, input.inquiryId);
    const o = view.offers.find((x) => x.id === input.offerId); if (!o) return fail("NOT_FOUND", "Oferta não encontrada.");
    const r = await requestFormalOp(view.inquiry.id, o.id).catch((e) => (/operations_inquiry_uq|duplicate key/.test(String(e?.message ?? e)) ? fail("BAD_REQUEST", "Já existe uma operação em andamento nesta consulta.") : flow(e)));
    const op = r.op;
    await logEvent({ inquiryId: view.inquiry.id, operationId: op.id, stepKey: "proposta", label: r.firm ? `Proposta formal de ${o.partnerName} disponível para confirmação` : `Proposta formal solicitada a ${o.partnerName}`, owner: as === "cliente" ? "cliente" : "assessor", actor: ctx.user.email });
    if (!r.firm) await logEvent({ inquiryId: view.inquiry.id, operationId: op.id, stepKey: "proposta", label: `${o.partnerName} deve devolver a proposta formal com validade`, owner: "parceiro", mode: "manual", status: "pendente", actor: "hub" });
    await db.insert(dataFlows).values({ clientId: view.inquiry.clientId, inquiryId: view.inquiry.id, direction: "enviado", counterparty: o.partnerName, dataset: "Pedido de proposta formal", fields: ["protocolo", "moeda", "valor", "finalidade", "identificação do cliente"], mode: o.source.startsWith("API") ? "api" : "manual" });
    await notifyCase(view.inquiry.clientId, "Pedido de proposta formal registrado", `Protocolo ${view.inquiry.protocol}. Acompanhe a etapa no hub.`, `/hub/consulta/${view.inquiry.id}`, { client: as !== "cliente", advisor: true, channels: ["app"] });
    emitEvent("operation.requested", { protocol: view.inquiry.protocol, partner: o.partnerName });
    void syncInquiry(view.inquiry.id);
    return { operationId: op.id };
  }),

  /** Confirmação explícita do cliente. Só o próprio cliente confirma, sobre proposta formal dentro da validade. */
  confirm: authed.input(z.object({ inquiryId: z.number(), versionId: z.number(), accept: z.literal(true, { error: "É preciso marcar a confirmação." }) })).mutation(async ({ input, ctx }) => {
    const { view, as } = await loadInquiry(ctx.user, input.inquiryId);
    if (as !== "cliente") return fail("FORBIDDEN", "A confirmação é feita pelo próprio cliente. O assessor pode orientar, mas não confirma por ele.");
    const r = await confirmVersion(input.inquiryId, input.versionId, ctx.user, ctx.req.ip ?? null).catch(flow);
    await notifyCase(view.inquiry.clientId, "Cliente confirmou a proposta", `Protocolo ${view.inquiry.protocol}. Falta efetivar a contratação.`, `/hub/consulta/${view.inquiry.id}`, { client: false, advisor: true });
    emitEvent("operation.confirmed", { protocol: view.inquiry.protocol, version: r.version.version });
    await audit(ctx.user.email, "operation.confirm", "operation", r.op.id, { versionId: r.version.id, version: r.version.version, clientRate: Number(r.version.clientRate), finalCost: (r.version.quote as any)?.finalCost, ip: ctx.req.ip ?? null });
    void syncInquiry(input.inquiryId);
    return { ok: true };
  }),

  /**
   * Equipe avança a operação conforme a instituição responde (manual operacional de câmbio v001):
   * contratada = fechamento confirmado pela instituição, com referência e enquadramento; gera o fechamento.
   * nao_executada = a instituição não executou; sem receita, nova proposta e nova confirmação.
   * liquidada = liquidação confirmada; não recria receita. cancelada depois do fechamento = estorno (Master, com motivo).
   */
  advance: staffProcedure.input(z.object({
    inquiryId: z.number(), to: z.enum(["contratada", "nao_executada", "liquidada", "cancelada"]), note: str(300).optional(),
    otherDirectCostsBrl: z.number().min(0).max(1e7).optional(), costRate: z.number().positive().max(1e4).optional(),
    bankReference: str(80).optional(), nature: natureInput.optional(),
  })).mutation(async ({ input, ctx }) => {
    if ((input.otherDirectCostsBrl ?? 0) > 0 && ctx.user.role !== "master") return fail("FORBIDDEN", "Só o master informa outros custos diretos, porque eles reduzem a base das comissões.");
    if (input.costRate && ctx.user.role !== "master") return fail("FORBIDDEN", "Só o master informa a taxa de custo no fechamento.");
    const view = await inquiryView(input.inquiryId); if (!view?.operation) return fail("BAD_REQUEST", "Não há operação nesta consulta.");
    const op = view.operation;
    const link = `/hub/consulta/${input.inquiryId}`;
    if (input.to === "contratada") {
      const r = await closeWithInstitution(input.inquiryId, ctx.user, { bankReference: input.bankReference, nature: input.nature, otherDirectCostsBrl: input.otherDirectCostsBrl ?? 0, costRateOverride: input.costRate, note: input.note }).catch(flow);
      await audit(ctx.user.email, "operation.contratada", "operation", op.id, { bankReference: r.bankReference, provisoria: r.bankReferenceTemp, closingId: r.closing?.id ?? null, otherDirectCostsBrl: input.otherDirectCostsBrl ?? 0, note: r.reason });
      if (r.closing) await audit(ctx.user.email, "closing.auto_create", "closing", r.closing.id, { inquiryId: input.inquiryId, versionId: r.closing.versionId, revenue: r.closing.revenue, operatingMargin: r.closing.operatingMargin, commissionsTotal: r.closing.commissionsTotal, evento: "CAMBIO_FECHADO" });
      if (r.closing) await ensureClosingGroup(r.closing.id, ctx.user.email);
      await ensureAutoPendency(input.inquiryId, ctx.user.email);
      await notifyCase(view.inquiry.clientId, "Câmbio fechado com a instituição", `Protocolo ${view.inquiry.protocol}. A operação foi fechada nas condições que você confirmou e segue para formalização e liquidação.${input.note ? " " + input.note : ""}`, link);
      emitEvent("operation.contratada", { protocol: view.inquiry.protocol });
      void syncInquiry(input.inquiryId);
      const drift = await irDrift(input.inquiryId).catch(() => null);
      const warn = [r.reason, drift, r.bankReferenceTemp ? `Referência provisória ${r.bankReference}: registre o número da instituição assim que ele chegar.` : null].filter(Boolean).join(" ");
      return { ok: true, closingId: r.closing?.id ?? null, warning: warn || null };
    }
    if (input.to === "liquidada") {
      const r = await settle(input.inquiryId, ctx.user, input.otherDirectCostsBrl ?? 0, input.note, input.costRate).catch(flow);
      await audit(ctx.user.email, "operation.liquidada", "operation", op.id, { closingId: r.closing?.id ?? null, otherDirectCostsBrl: input.otherDirectCostsBrl ?? 0, note: r.reason });
      if (r.closing && r.created) await audit(ctx.user.email, "closing.auto_create", "closing", r.closing.id, { inquiryId: input.inquiryId, versionId: r.closing.versionId, revenue: r.closing.revenue, operatingMargin: r.closing.operatingMargin, commissionsTotal: r.closing.commissionsTotal, evento: "liquidacao (legado)" });
      if (r.closing) await ensureClosingGroup(r.closing.id, ctx.user.email);
      await notifyCase(view.inquiry.clientId, "Operação liquidada", `Protocolo ${view.inquiry.protocol}.${input.note ? " " + input.note : ""}`, link);
      emitEvent("operation.liquidada", { protocol: view.inquiry.protocol });
      void syncInquiry(input.inquiryId);
      return { ok: true, closingId: r.closing?.id ?? null, warning: r.reason };
    }
    if (input.to === "cancelada" && op.status === "contratada" && ctx.user.role !== "master") return fail("FORBIDDEN", "A operação já foi fechada com a instituição. Cancelar agora é estorno e fica com o Master.");
    if (input.to === "nao_executada" && !(input.note ?? "").trim()) return fail("BAD_REQUEST", "Explique o que a instituição informou (ex.: cotação expirou, limite, recusa).");
    const r = await moveOperation(input.inquiryId, input.to, { actor: ctx.user.email, reason: input.note }).catch(flow);
    await db.update(caseEvents).set({ status: "feito", at: new Date() }).where(and(eq(caseEvents.inquiryId, input.inquiryId), eq(caseEvents.stepKey, input.to === "cancelada" ? "cancelamento" : "contratacao"), eq(caseEvents.status, "pendente")));
    if (input.to === "nao_executada") {
      await logEvent({ inquiryId: input.inquiryId, operationId: op.id, stepKey: "contratacao", label: `A instituição não executou a operação: ${input.note}. Sem fechamento e sem receita; nova proposta e nova confirmação`, owner: "parceiro", mode: "manual", actor: ctx.user.email });
      await notifyCase(view.inquiry.clientId, "Operação não executada pela instituição", `Protocolo ${view.inquiry.protocol}. A instituição não executou nas condições confirmadas. A equipe vai enviar uma nova proposta para você confirmar.`, link);
    } else {
      await logEvent({ inquiryId: input.inquiryId, operationId: op.id, stepKey: "cancelamento", label: "Operação cancelada" + (input.note ? `. ${input.note}` : "") + (r.reversedClosingId ? ". Fechamento estornado" : ""), owner: "hub", mode: "manual", actor: ctx.user.email });
      await notifyCase(view.inquiry.clientId, "Operação cancelada", `Protocolo ${view.inquiry.protocol}.${input.note ? " " + input.note : ""}`, link);
    }
    if (r.reversedClosingId) {
      await audit(ctx.user.email, "closing.reverse", "closing", r.reversedClosingId, { motivo: input.note, origem: "cancelamento da operação", comissoesCanceladas: r.cancelledCommissions, comissoesPagas: r.paid.length });
      await syncClosing(r.reversedClosingId);
      await groupOnReversal(r.reversedClosingId);
    }
    emitEvent(`operation.${input.to}`, { protocol: view.inquiry.protocol });
    await audit(ctx.user.email, `operation.${input.to}`, "operation", op.id, { note: input.note ?? null });
    void syncInquiry(input.inquiryId);
    const paidNote = r.paid.length ? `Há ${r.paid.length} comissão já paga. Ela não foi alterada: combine o acerto.` : null;
    return { ok: true, warning: paidNote };
  }),

  /* ---------- cadastro na instituição (Gate 1) e instruções bancárias, manual de câmbio itens 3.5 e 4 ---------- */
  bankPanel: staffProcedure.input(z.object({ clientId: z.number() })).query(async ({ input, ctx }) => bankPanel(input.clientId, ctx.user)),
  saveBankApproval: masterProcedure.input(z.object({
    clientId: z.number(), partnerId: z.number(), status: z.enum(BANK_APPROVAL_STATUS), protocol: str(80).nullish(), submittedAt: str(40).nullish(),
    limitAmount: z.number().positive().max(1e11).nullish(), limitCurrency: str(3).nullish(), validUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
    purposes: str(300).nullish(), representative: str(160).nullish(), note: str(500).nullish(),
  })).mutation(async ({ input, ctx }) => {
    const r = await saveApproval(input, ctx.user).catch(bankFail);
    await audit(ctx.user.email, "bank_approval.save", "hub_client", input.clientId, { partnerId: input.partnerId, status: input.status, validUntil: input.validUntil ?? null, limit: input.limitAmount ?? null, before: r.before });
    return { ok: true, id: r.row.id };
  }),
  addBankInstruction: staffProcedure.input(z.object({
    clientId: z.number(), partnerId: z.number(), direction: z.enum(["saida", "entrada"]), counterpartyName: str(160), country: str(80), bankName: str(160).nullish(),
    account: str(60).nullish(), swift: str(20).nullish(), routing: str(40).nullish(), intermediary: str(200).nullish(), charges: z.enum(CHARGES).nullish(), details: str(500).nullish(),
  })).mutation(async ({ input, ctx }) => {
    const { clientId, partnerId, ...i } = input;
    const row = await addInstruction(clientId, partnerId, i, ctx.user).catch(bankFail);
    // auditoria sem dado bancário (manual: não replicar dados bancários)
    await audit(ctx.user.email, "bank_instruction.add", "hub_client", clientId, { id: row.id, partnerId, direction: i.direction });
    return { ok: true, id: row.id };
  }),
  confirmBankInstruction: masterProcedure.input(z.object({ id: z.number(), channel: str(200) })).mutation(async ({ input, ctx }) => {
    const r = await confirmInstruction(input.id, input.channel, ctx.user).catch(bankFail);
    await audit(ctx.user.email, "bank_instruction.confirm", "hub_client", r.row.clientId, { id: input.id, canal: input.channel, substituidas: r.replaced, registradaPor: r.row.createdBy });
    return { ok: true, replaced: r.replaced.length };
  }),
  discardBankInstruction: staffProcedure.input(z.object({ id: z.number() })).mutation(async ({ input, ctx }) => {
    const row = await discardInstruction(input.id).catch(bankFail);
    await audit(ctx.user.email, "bank_instruction.discard", "hub_client", row.clientId, { id: input.id });
    return { ok: true };
  }),
  saveFxRules: masterProcedure.input(z.object({ requireBankApproval: z.boolean(), requireConfirmedInstruction: z.boolean(), requireTaxRule: z.boolean().optional(), restrictManualFx: z.boolean().optional(), requireBankReference: z.boolean().optional() })).mutation(async ({ input, ctx }) => {
    const r = await saveFxRules(input, ctx.user.email);
    await audit(ctx.user.email, "fx_rules.save", "app_settings", 0, { ...r });
    return r;
  }),

  /* ---------- controle interno de DI, DUIMP e DU-E (manual de câmbio, item 10), lançamento manual ---------- */
  customsPanel: staffProcedure.input(z.object({ inquiryId: z.number() })).query(async ({ input }) => customsPanel(input.inquiryId).catch(customsFail)),
  customsReport: staffProcedure.query(() => customsReport()),
  saveCustomsDocument: staffProcedure.input(z.object({
    id: z.number().optional(), clientId: z.number(), type: z.enum(DOC_TYPES), number: str(40), invoiceRef: str(80).nullish(), currency: str(3),
    eligibleAmount: z.number().positive().max(1e12), issuedAt: ymd.nullish(), eventDate: ymd.nullish(), status: z.enum(["registrado", "retificado", "cancelado"]).optional(),
    origin: str(160).nullish(), responsible: str(120).nullish(), note: str(500).nullish(),
  })).mutation(async ({ input, ctx }) => {
    const row = await saveDocument(input, ctx.user).catch(customsFail);
    await audit(ctx.user.email, input.id ? "customs.document.update" : "customs.document.create", "customs_document", row.id, { type: row.type, number: row.number, version: row.version, status: row.status });
    return { ok: true, id: row.id, version: row.version };
  }),
  allocateCustoms: staffProcedure.input(z.object({ inquiryId: z.number(), documentId: z.number(), amount: z.number().positive().max(1e12), currency: str(3), installment: z.number().int().min(1).max(999), fxNote: str(300).nullish() })).mutation(async ({ input, ctx }) => {
    const r = await allocate(input, ctx.user).catch(customsFail);
    await audit(ctx.user.email, "customs.allocation.create", "customs_allocation", r.row.id, { inquiryId: input.inquiryId, documentId: input.documentId, amount: input.amount, balance: r.balance });
    return { ok: true, id: r.row.id, balance: r.balance };
  }),
  reverseCustomsAllocation: masterProcedure.input(z.object({ id: z.number(), reason: str(300) })).mutation(async ({ input, ctx }) => {
    const row = await reverseAllocation(input.id, input.reason, ctx.user).catch(customsFail);
    await audit(ctx.user.email, "customs.allocation.reverse", "customs_allocation", row.id, { motivo: input.reason });
    return { ok: true };
  }),
  deliverCustomsAllocation: staffProcedure.input(z.object({ id: z.number(), protocol: str(80), bankReturn: str(300).nullish() })).mutation(async ({ input, ctx }) => {
    const row = await deliverAllocation(input.id, input.protocol, input.bankReturn ?? null, ctx.user).catch(customsFail);
    await audit(ctx.user.email, "customs.allocation.deliver", "customs_allocation", row.id, { protocolo: input.protocol });
    return { ok: true };
  }),
  saveCustomsPendency: staffProcedure.input(z.object({
    id: z.number().optional(), inquiryId: z.number(), expected: z.enum(["DI_DUIMP", "DUE", "INVOICE", "OUTRO"]), bankRequired: z.boolean().optional(), dueDate: ymd.nullish(),
    owner: str(120).nullish(), contact: str(160).nullish(), criticality: z.enum(CRITICALITY).optional(), status: z.enum(PENDENCY_STATUS), reason: str(300).nullish(), evidence: str(300).nullish(),
  })).mutation(async ({ input, ctx }) => {
    const row = await savePendency(input, ctx.user).catch(customsFail);
    await audit(ctx.user.email, input.id ? "customs.pendency.update" : "customs.pendency.create", "customs_pendency", row.id, { inquiryId: input.inquiryId, status: row.status, dueDate: row.dueDate });
    return { ok: true, id: row.id };
  }),
  customsFollowup: staffProcedure.input(z.object({ id: z.number(), note: str(300) })).mutation(async ({ input, ctx }) => {
    await followup(input.id, input.note, ctx.user).catch(customsFail);
    return { ok: true };
  }),

  /** Troca a referência provisória pelo número que a instituição informou (sem criar outra operação). */
  setBankReference: staffProcedure.input(z.object({ inquiryId: z.number(), reference: str(80) })).mutation(async ({ input, ctx }) => {
    const r = await setBankReference(input.inquiryId, input.reference).catch(flow);
    await audit(ctx.user.email, "operation.bank_reference", "inquiry", input.inquiryId, r);
    return { ok: true };
  }),

  /** Compartilha o resumo por e-mail, WhatsApp direto (link com texto pronto) ou registro manual para grupos. */
  share: authed.input(z.object({ inquiryId: z.number(), offerId: z.number(), channel: z.enum(["email", "whatsapp_direto", "manual_grupo"]), recipient: str(160).optional() })).mutation(async ({ input, ctx }) => {
    const { view } = await loadInquiry(ctx.user, input.inquiryId);
    const sum = offerSummary(view, input.offerId); if (!sum) return fail("NOT_FOUND", "Oferta sem valores para compartilhar.");
    let status = "manual", link: string | null = null;
    if (input.channel === "email") {
      const to = input.recipient ?? view.client.email; if (!/^\S+@\S+\.\S+$/.test(to)) return fail("BAD_REQUEST", "E-mail inválido.");
      if (!(isStaff(ctx.user) || isPortfolioRole(ctx.user.role)) && to.toLowerCase() !== view.client.email.toLowerCase()) return fail("FORBIDDEN", "O cliente só pode enviar o resumo para o próprio e-mail.");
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
  createAlert: authed.input(z.object({ clientId: z.number(), currency: z.enum(FX_CURRENCIES), direction: z.enum(["saida", "entrada"]), amountForeign: z.number().positive(), targetEffectiveRate: z.number().positive().max(1e4), purpose: str(120).min(2, { error: "Escolha a finalidade: ela define IOF e IR." }), channels: z.array(z.enum(["app", "email", "whatsapp"])).min(1), notifyClient: z.boolean().default(true), notifyAdvisor: z.boolean().default(true) })).mutation(async ({ input, ctx }) => {
    if (!(await clientAccess(ctx.user, input.clientId))) return fail("FORBIDDEN", "Sem acesso.");
    const { clientId, channels, notifyClient, notifyAdvisor, ...params } = input;
    const [r] = await db.insert(alertRules).values({ clientId, createdBy: ctx.user.id, kind: "fx_target_cost", params, channels, notifyClient, notifyAdvisor }).returning();
    await checkRule(r); // primeira verificação na hora: o cliente já vê a distância até a meta
    const [fresh] = await db.select().from(alertRules).where(eq(alertRules.id, r.id)).limit(1);
    return fresh ?? r;
  }),
  /** Ajusta finalidade e meta de um alerta (alertas antigos não tinham finalidade e por isso nunca cotavam). */
  updateAlert: authed.input(z.object({ id: z.number(), purpose: str(120).min(2), targetEffectiveRate: z.number().positive().max(1e4) })).mutation(async ({ input, ctx }) => {
    const [r] = await db.select().from(alertRules).where(eq(alertRules.id, input.id)).limit(1); if (!r || !(await clientAccess(ctx.user, r.clientId))) return fail("FORBIDDEN", "Sem acesso.");
    const params = { ...(r.params as Record<string, any>), purpose: input.purpose, targetEffectiveRate: input.targetEffectiveRate };
    const [u] = await db.update(alertRules).set({ params }).where(eq(alertRules.id, input.id)).returning();
    await checkRule(u);
    const [fresh] = await db.select().from(alertRules).where(eq(alertRules.id, input.id)).limit(1);
    return fresh;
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
    return rows.map((r) => ({ id: r.i.id, protocol: r.i.protocol, client: r.c, params: listParams(r.i.params), createdAt: r.i.createdAt, status: st.get(r.i.id) ?? "consulta", manual: r.i.requestMode === "manual", pendencias: pend.filter((p) => p.inquiryId === r.i.id).map((p) => p.label) }));
  }),
  partnersList: staffProcedure.query(async () => (await db.select().from(partners).orderBy(partners.name)).filter((p) => !isHouse(p)).map((p) => ({ ...p, config: { ...(p.config as Record<string, any>), http: p.config.http ? { url: p.config.http.url as string } : undefined } as Record<string, any> }))),
  /**
   * Cadastro único de instituições financeiras e parceiros. Papéis: "instituicao" (origem de cotação, entra no Boletador
   * e nas consultas se ativa) e "parceiro" (indica clientes e recebe comissão pelas regras). Auditoria guarda antes e depois.
   */
  savePartner: staffProcedure.input(z.object({
    id: z.number().optional(), name: str(120).min(2), kind: z.enum(["corretora_cambio", "banco", "seguradora", "credito", "parceiro_b2b", "outro"]),
    roles: z.array(z.enum(["instituicao", "parceiro"])).min(1, "Marque pelo menos um papel."), document: str(30).nullish(), email: str(160).nullish(), phone: str(40).nullish(),
    connectorMode: z.enum(["parametrizado", "manual", "http"]), active: z.boolean(),
    cambio: z.object({ spreadPct: z.number().min(0).max(30), feeBrl: z.number().min(0), feeForeign: z.number().min(0), settlementDays: z.number().int().min(0).max(10), validityMinutes: z.number().int().min(1).max(1440), cutoff: str(5).optional(), minAmount: z.number().min(0).optional(), maxAmount: z.number().min(0).optional(), currencies: z.array(z.string()).optional() }),
  })).mutation(async ({ input, ctx }) => {
    const [old] = input.id ? await db.select().from(partners).where(eq(partners.id, input.id)).limit(1) : [];
    if (old && isHouse(old)) return fail("BAD_REQUEST", `O registro interno da mesa ${brand.da} ${brand.short} não é editável aqui.`);
    const { iofPct: _i, irPct: _r, ...oldCambio } = ((old?.config as any)?.cambio ?? {}) as Record<string, unknown>;
    const config: Record<string, any> = { ...(old?.config ?? {}), cambio: { ...DEFAULT_PRICING, ...oldCambio, ...input.cambio } };
    // Modo de conexão e credenciais são do Master (tela Conexão). As credenciais salvas são preservadas aqui.
    const master = ctx.user.role === "master";
    if (!master && input.connectorMode !== (old?.connectorMode ?? "manual")) return fail("FORBIDDEN", "Só o Master define o modo de conexão.");
    const modeChanged = !!old && old.connectorMode !== input.connectorMode;
    let active = modeChanged ? false : input.active;
    if (active && !old?.active && input.roles.includes("instituicao")) {
      const block = activationBlock({ connectorMode: input.connectorMode, config });
      if (block) return fail("BAD_REQUEST", block);
      if (input.connectorMode === "http" && !master) return fail("FORBIDDEN", "Só o Master ativa uma instituição por API.");
    }
    const isInst = input.roles.includes("instituicao");
    const vals = { name: input.name, kind: input.kind, roles: input.roles, document: input.document ?? null, email: input.email ?? null, phone: input.phone ?? null, products: isInst ? ["cambio"] : (old?.products ?? []), connectorMode: input.connectorMode, active, config };
    const [row] = old ? await db.update(partners).set(vals).where(eq(partners.id, old.id)).returning() : await db.insert(partners).values(vals).returning();
    const pub = (p: any) => p && ({ name: p.name, kind: p.kind, roles: p.roles, document: p.document, email: p.email, phone: p.phone, connectorMode: p.connectorMode, active: p.active, cambio: p.config?.cambio ?? null, http: p.config?.http ? { url: p.config.http.url } : null });
    await audit(ctx.user.email, old ? "partner.update" : "partner.create", "partner", row.id, { before: pub(old), after: pub(row) });
    return { ok: true, id: row.id };
  }),
  assessors: staffProcedure.query(() => db.select({ id: users.id, name: users.name, email: users.email }).from(users).where(eq(users.role, "assessor"))),
  /** Vínculo cliente → assessor: só o Master (pedido de 23/12/2026), e só para assessor ativo. A tela é Hierarquia e vínculos. */
  assignAdvisor: masterProcedure.input(z.object({ clientId: z.number(), advisorId: z.number().nullable() })).mutation(async ({ input, ctx }) => {
    const [c] = await db.select().from(hubClients).where(eq(hubClients.id, input.clientId)).limit(1);
    if (!c) fail("NOT_FOUND", "Cliente não encontrado.");
    if (input.advisorId != null) { const [a] = await db.select().from(users).where(eq(users.id, input.advisorId)).limit(1); const w = canReceiveClients(a); if (w) fail("BAD_REQUEST", w); }
    await db.update(hubClients).set({ advisorId: input.advisorId }).where(eq(hubClients.id, input.clientId));
    await audit(ctx.user.email, input.advisorId == null ? "client.advisor.unlink" : "client.advisor.link", "hub_client", input.clientId, { de: c!.advisorId, para: input.advisorId });
    return { ok: true };
  }),
  outbox: staffProcedure.query(async () => ({ rows: await db.select().from(outbox).orderBy(desc(outbox.id)).limit(60), registry: INTEGRATION_REGISTRY, email: !!env.resendKey })),
  processOutbox: staffProcedure.mutation(() => processOutbox()),
  retryOutbox: staffProcedure.input(z.object({ id: z.number() })).mutation(async ({ input }) => { await db.update(outbox).set({ status: "pendente", attempts: 0, nextAttemptAt: new Date() }).where(eq(outbox.id, input.id)); return processOutbox(); }),
});
void priceFx;
