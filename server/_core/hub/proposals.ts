/**
 * Propostas de câmbio com versões, confirmação presa à versão, uma operação por consulta
 * e fechamento quando a instituição confirma a execução (receita prevista, margens e comissões).
 * Segue o manual operacional de câmbio v001 (22/12/2026): o fechamento nunca nasce da cotação ou do
 * aceite sozinhos; a liquidação é uma trilha separada e não recria receita.
 *
 * Concorrência: toda escrita que mexe em proposta, operação ou fechamento de uma consulta
 * roda numa transação que trava a linha da consulta (SELECT … FOR UPDATE). Duas pessoas
 * agindo ao mesmo tempo na mesma consulta são atendidas uma depois da outra, e a segunda
 * vê o que a primeira gravou. O índice único operations_inquiry_uq segura qualquer caso que escape.
 */
import { and, desc, eq, isNull, lt, sql } from "drizzle-orm";
import { db } from "../../db";
import { inquiries, offers, operations, caseEvents, dataFlows, partners, proposalVersions, closings, commissions, commissionRules, hubClients, users } from "../../schema";
import { natureError, natureRecord, type NatureInput } from "../../../shared/fxnature";
import { proposalError, proposalEconomics, proposalQuote, validityError } from "../../../shared/fxmanual";
import { computeCommissions, type Party } from "../../../shared/commission";
import { IR_PTAX_MISSING, type IrPct } from "../../../shared/fxengine";
import { getPtaxD2 } from "../integrations/ptax";
import { HOUSE_NAME, isHouse } from "./manual";
import { closingGateError, taxGateError, getFxRules } from "./bank";
import { bankSharePct, splitForClosingTx } from "./calcbase";
import { exemptError, type TaxExempt } from "../../../shared/fxbank";
import { brand } from "../../../shared/brand";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type User = typeof users.$inferSelect;
export class FlowError extends Error {}

const lockInquiry = (tx: Tx, id: number) => tx.execute(sql`select id from ${inquiries} where ${inquiries.id} = ${id} for update`);
const num = (v: unknown) => (v == null ? null : Number(v));
const fmtDate = (d: Date) => d.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
const fmtRate = (n: number) => n.toLocaleString("pt-BR", { minimumFractionDigits: 4, maximumFractionDigits: 6 });

export interface ProposalSave {
  inquiryId: number;
  /** oferta de parceiro (consulta automática). Em pedido manual fica vazio: a oferta é da mesa da Propósito. */
  offerId?: number;
  /** instituição de origem da cotação */
  institutionId: number;
  sourceReference?: string | null;
  costRate?: number | null;
  clientRate: number;
  iofPct: number;
  irPct: IrPct;
  institutionFeesBrl: number;
  passedFeesBrl: number;
  settlementDays: number;
  validUntil: string;
  clientNote?: string | null;
  internalNote?: string | null;
  /** só o master: aceitar proposta com margem operacional negativa */
  allowLoss?: boolean;
  /** enquadramento cambial (código BCB e equivalente em USD). Obrigatório: sem ele não há proposta firme. */
  nature?: NatureInput | null;
  /** natureza sem IOF e/ou sem IR, com o motivo */
  taxExempt?: TaxExempt | null;
}

/** Valida o enquadramento contra o pedido. Em operação em dólar, o equivalente é o próprio valor (sem fracionar). */
function checkNature(n: NatureInput | null | undefined, params: any) {
  const err = natureError(n);
  if (err) throw new FlowError(err);
  if (String(params?.currency ?? "").toUpperCase() === "USD" && Math.abs(Number(n!.usdEquivalent) - Number(params.amountForeign)) > 0.01)
    throw new FlowError("Em operação em dólar, o equivalente em USD é o próprio valor da operação.");
  return natureRecord(n!);
}

/** Grava uma nova versão de proposta. Nunca sobrescreve: a anterior fica registrada como substituída. */
export async function saveProposal(inp: ProposalSave, user: User) {
  // IR: a PTAX de D-2 vem do Banco Central, no servidor, antes da transação; a tela só mostra a prévia
  let irPtaxD2: number | null = null;
  if (inp.irPct > 0) {
    const [q] = await db.select({ params: inquiries.params }).from(inquiries).where(eq(inquiries.id, inp.inquiryId)).limit(1);
    const qp = q?.params as any;
    irPtaxD2 = qp ? (await getPtaxD2(String(qp.currency)))?.sell ?? null : null;
    if (qp && !irPtaxD2) throw new FlowError(IR_PTAX_MISSING);
  }
  const out = await db.transaction(async (tx) => {
    await lockInquiry(tx, inp.inquiryId);
    const [inq] = await tx.select().from(inquiries).where(eq(inquiries.id, inp.inquiryId)).limit(1);
    if (!inq) throw new FlowError("Consulta não encontrada.");
    const p = inq.params as any;
    const manual = inq.requestMode === "manual";
    const [op] = await tx.select().from(operations).where(eq(operations.inquiryId, inq.id)).limit(1);
    if (op && !["proposta_solicitada", "aguardando_confirmacao", "nao_executada"].includes(op.status)) throw new FlowError("O cliente já seguiu com a proposta. Não é possível trocar os valores agora.");
    const nature = checkNature(inp.nature, p);

    // oferta que recebe a proposta
    let offer: typeof offers.$inferSelect | undefined;
    if (manual) {
      if (op) [offer] = await tx.select().from(offers).where(eq(offers.id, op.offerId)).limit(1);
    } else {
      if (!inp.offerId) throw new FlowError("Escolha a oferta do parceiro.");
      [offer] = await tx.select().from(offers).where(and(eq(offers.id, inp.offerId), eq(offers.inquiryId, inq.id))).limit(1);
      if (!offer) throw new FlowError("Oferta não encontrada nesta consulta.");
      if (op && op.offerId !== offer.id) throw new FlowError("O cliente já escolheu outra oferta nesta consulta.");
    }

    const [inst] = await tx.select().from(partners).where(eq(partners.id, inp.institutionId)).limit(1);
    if (!inst || isHouse(inst) || !(inst.roles ?? []).includes("instituicao")) throw new FlowError("Escolha a instituição financeira de origem da cotação.");
    if (!manual && offer && offer.partnerId !== inst.id) throw new FlowError("Em oferta de parceiro, a instituição de origem é o próprio parceiro.");

    const ref = inq.referenceRate as any;
    const pin = { direction: p.direction, amountForeign: Number(p.amountForeign), clientRate: inp.clientRate, costRate: inp.costRate ?? null, iofPct: inp.iofPct, irPct: inp.irPct, irPtaxD2, bankSharePct: await bankSharePct(inst.id, tx), institutionFeesBrl: inp.institutionFeesBrl, passedFeesBrl: inp.passedFeesBrl, settlementDays: inp.settlementDays, referenceRate: ref ? (p.direction === "saida" ? ref.sell : ref.buy) : null };
    const err = proposalError(pin) ?? validityError(inp.validUntil);
    if (err) throw new FlowError(err);
    if (manual && pin.costRate == null) throw new FlowError("Informe a taxa de custo da instituição.");
    const exempt = inp.taxExempt && (inp.taxExempt.iof || inp.taxExempt.ir) ? { ...inp.taxExempt, reason: inp.taxExempt.reason.trim() } : null;
    const exErr = exemptError(exempt, { iofPct: inp.iofPct, irPct: inp.irPct });
    if (exErr) throw new FlowError(exErr);
    const taxErr = await taxGateError(tx, { purpose: p.purpose, direction: p.direction, iofPct: inp.iofPct, irPct: inp.irPct, exempt });
    if (taxErr) throw new FlowError(taxErr);
    const quote = proposalQuote(pin);
    if (!(quote.finalCost > 0)) throw new FlowError("As tarifas repassadas superam o valor da operação. Confira os valores.");
    const economics = proposalEconomics(pin);
    if (economics && economics.operatingMargin < 0 && !(inp.allowLoss && user.role === "master"))
      throw new FlowError(`Esta proposta gera margem operacional negativa (R$ ${economics.operatingMargin.toFixed(2).replace(".", ",")}). Só o master pode autorizar uma operação com prejuízo.`);
    const validUntil = new Date(inp.validUntil);

    if (!offer) {
      const house = await housePartnerTx(tx);
      [offer] = await tx.insert(offers).values({ inquiryId: inq.id, partnerId: house.id, kind: "proposta", status: "escolhida", metrics: {}, expiresAt: validUntil, source: "Proposta da equipe", pendencies: [] }).returning();
    }
    const [last] = await tx.select().from(proposalVersions).where(eq(proposalVersions.inquiryId, inq.id)).orderBy(desc(proposalVersions.version)).limit(1);
    const [prevSameOffer] = await tx.select().from(proposalVersions).where(and(eq(proposalVersions.offerId, offer.id), isNull(proposalVersions.supersededAt))).limit(1);
    const now = new Date();
    if (prevSameOffer) await tx.update(proposalVersions).set({ supersededAt: now }).where(eq(proposalVersions.id, prevSameOffer.id));
    const [ver] = await tx.insert(proposalVersions).values({
      inquiryId: inq.id, offerId: offer.id, version: (last?.version ?? 0) + 1, partnerId: inst.id, sourceReference: inp.sourceReference ?? null,
      costRate: pin.costRate != null ? String(pin.costRate) : null, clientRate: String(inp.clientRate), iofPct: String(inp.iofPct), irPct: inp.irPct,
      institutionFeesBrl: String(inp.institutionFeesBrl), passedFeesBrl: String(inp.passedFeesBrl), settlementDays: inp.settlementDays, validUntil,
      quote: quote as any, economics: economics as any, clientNote: inp.clientNote ?? null, internalNote: inp.internalNote ?? null,
      nature: nature as any, taxExempt: exempt, createdById: user.id, createdBy: user.email,
    }).returning();
    await tx.update(offers).set({
      kind: "proposta", status: op ? "escolhida" : offer.status === "aguardando_parceiro" ? "valida" : offer.status,
      metrics: { quote, versionId: ver.id, version: ver.version }, expiresAt: validUntil,
      source: manual ? "Proposta da equipe" : "Proposta formal do parceiro", partnerReference: null,
      pendencies: inp.clientNote ? [inp.clientNote] : [], updatedAt: now,
    }).where(eq(offers.id, offer.id));
    let opId = op?.id ?? null;
    if (!op && manual) {
      const [nop] = await tx.insert(operations).values({ inquiryId: inq.id, offerId: offer.id, clientId: inq.clientId, product: "cambio", status: "aguardando_confirmacao" }).returning();
      opId = nop.id;
    } else if (op) {
      // depois de uma não execução pela instituição, o aceite anterior não vale: o cliente confirma de novo
      const reset = op.status === "nao_executada" ? { confirmedAt: null, confirmedBy: null, confirmationIp: null, confirmedVersionId: null } : {};
      await tx.update(operations).set({ status: "aguardando_confirmacao", ...reset, updatedAt: now }).where(eq(operations.id, op.id));
    }
    await tx.update(caseEvents).set({ status: "feito", at: now }).where(and(eq(caseEvents.inquiryId, inq.id), eq(caseEvents.stepKey, "proposta"), eq(caseEvents.status, "pendente")));
    await tx.insert(caseEvents).values({ inquiryId: inq.id, operationId: opId, stepKey: "proposta", label: `Proposta versão ${ver.version} enviada: taxa ${fmtRate(inp.clientRate)}, válida até ${fmtDate(validUntil)}`, owner: manual ? "hub" : "parceiro", mode: "manual", actor: user.email });
    await tx.insert(dataFlows).values({ clientId: inq.clientId, inquiryId: inq.id, direction: "recebido", counterparty: manual ? `Equipe ${brand.company}` : inst.name, dataset: "Proposta de câmbio", fields: ["taxa", "IOF", "IR", "tarifas", "prazo", "validade"], mode: "manual" });
    return { inq, version: ver, renewed: !!prevSameOffer || !!last, validUntil, manual, instName: inst.name };
  });
  return out;
}

/** Casa da Propósito, dentro da transação. */
async function housePartnerTx(tx: Tx) {
  const [p] = await tx.select().from(partners).where(sql`${partners.config}->>'house' = 'true'`).limit(1);
  if (p) return p;
  // criado dentro da mesma transação: chamar o db global aqui travaria a conexão única do PGlite
  const [n] = await tx.insert(partners).values({ name: HOUSE_NAME, kind: "corretora_cambio", roles: [], products: ["cambio"], active: false, connectorMode: "manual", config: { house: true } }).returning();
  return n;
}

/**
 * Troca o enquadramento da operação sem criar proposta nova: não muda taxa, imposto nem total.
 * Grava na versão confirmada (ou vigente), na operação e no fechamento, quando já existem.
 */
export async function updateNature(inquiryId: number, n: NatureInput, user: User) {
  return db.transaction(async (tx) => {
    await lockInquiry(tx, inquiryId);
    const [inq] = await tx.select().from(inquiries).where(eq(inquiries.id, inquiryId)).limit(1);
    if (!inq) throw new FlowError("Consulta não encontrada.");
    const after = checkNature(n, inq.params);
    const [op] = await tx.select().from(operations).where(eq(operations.inquiryId, inquiryId)).limit(1);
    if (!op) throw new FlowError("Envie a proposta primeiro: o enquadramento é registrado nela.");
    if (op.status === "cancelada") throw new FlowError("Operação cancelada não recebe novo enquadramento.");
    const [v] = await tx.select().from(proposalVersions).where(op.confirmedVersionId ? eq(proposalVersions.id, op.confirmedVersionId) : and(eq(proposalVersions.offerId, op.offerId), isNull(proposalVersions.supersededAt))).limit(1);
    if (!v) throw new FlowError("Envie a proposta primeiro: o enquadramento é registrado nela.");
    await tx.update(proposalVersions).set({ nature: after as any }).where(eq(proposalVersions.id, v.id));
    const closed = ["contratada", "liquidada"].includes(op.status);
    if (closed) {
      await tx.update(operations).set({ nature: after as any, updatedAt: new Date() }).where(eq(operations.id, op.id));
      const [c] = await tx.select().from(closings).where(eq(closings.inquiryId, inquiryId)).limit(1);
      if (c) await tx.update(closings).set({ economics: { ...((c.economics as any) ?? {}), nature: after } as any }).where(eq(closings.id, c.id));
    }
    await tx.insert(caseEvents).values({ inquiryId, operationId: op.id, stepKey: "proposta", label: `Enquadramento atualizado: ${after.code} (${after.label})`, owner: "hub", actor: user.email });
    return { versionId: v.id, before: (v.nature ?? op.nature ?? null) as unknown, after, closed };
  });
}

/** Versão vigente (não substituída) de uma oferta. */
export async function currentVersion(offerId: number) {
  const [v] = await db.select().from(proposalVersions).where(and(eq(proposalVersions.offerId, offerId), isNull(proposalVersions.supersededAt))).limit(1);
  return v ?? null;
}

/**
 * Confirmação do cliente sobre uma versão exata. Recusada se a versão foi substituída
 * (a equipe reenviou), se venceu, ou se a operação não está aguardando confirmação.
 */
export async function confirmVersion(inquiryId: number, versionId: number, user: User, ip: string | null) {
  return db.transaction(async (tx) => {
    await lockInquiry(tx, inquiryId);
    const [op] = await tx.select().from(operations).where(eq(operations.inquiryId, inquiryId)).limit(1);
    if (!op) throw new FlowError("Peça a proposta formal antes de confirmar.");
    if (op.status === "proposta_solicitada") throw new FlowError("A proposta ainda não chegou. Você poderá confirmar assim que ela for registrada.");
    if (op.status !== "aguardando_confirmacao") throw new FlowError("Esta operação não está aguardando confirmação.");
    const [cur] = await tx.select().from(proposalVersions).where(and(eq(proposalVersions.offerId, op.offerId), isNull(proposalVersions.supersededAt))).limit(1);
    if (!cur) throw new FlowError("Esta proposta não tem versão registrada. Peça à equipe para reenviar.");
    if (cur.id !== versionId) throw new FlowError("A proposta foi atualizada pela equipe. Confira os novos valores antes de confirmar.");
    if (new Date(cur.validUntil).getTime() <= Date.now()) throw new FlowError("A validade desta proposta acabou. Peça uma nova.");
    const now = new Date();
    await tx.update(operations).set({ status: "confirmada_cliente", confirmedAt: now, confirmedBy: user.email, confirmationIp: ip, confirmedVersionId: cur.id, updatedAt: now }).where(eq(operations.id, op.id));
    const q = cur.quote as any;
    await tx.insert(caseEvents).values({ inquiryId, operationId: op.id, stepKey: "confirmacao", label: `Cliente confirmou a proposta versão ${cur.version} (custo efetivo ${fmtRate(q.effectiveRate)} por unidade, válida até ${fmtDate(new Date(cur.validUntil))})`, owner: "cliente", actor: user.email });
    await tx.insert(caseEvents).values({ inquiryId, operationId: op.id, stepKey: "contratacao", label: "Contratação a efetivar nas condições confirmadas", owner: "parceiro", mode: "manual", status: "pendente", actor: "hub" });
    return { op, version: cur };
  });
}

/** Gera o fechamento da versão confirmada dentro da transação (receita prevista, margens e comissões). */
async function createClosingTx(tx: Tx, a: { inquiryId: number; op: typeof operations.$inferSelect; user: User; otherDirectCostsBrl: number; costRateOverride?: number; extra?: Record<string, unknown> }) {
  const { inquiryId, op, user, otherDirectCostsBrl, costRateOverride } = a;
  const [v] = await tx.select().from(proposalVersions).where(eq(proposalVersions.id, op.confirmedVersionId!)).limit(1);
  const [inq] = await tx.select().from(inquiries).where(eq(inquiries.id, inquiryId)).limit(1);
  const [cli] = await tx.select().from(hubClients).where(eq(hubClients.id, inq.clientId)).limit(1);
  const [inst] = v.partnerId ? await tx.select().from(partners).where(eq(partners.id, v.partnerId)).limit(1) : [];
  const p = inq.params as any; const q = v.quote as any;
  const pin = { direction: p.direction, amountForeign: Number(p.amountForeign), clientRate: Number(v.clientRate), costRate: num(v.costRate) ?? costRateOverride ?? null, iofPct: Number(v.iofPct), irPct: v.irPct, institutionFeesBrl: Number(v.institutionFeesBrl), passedFeesBrl: Number(v.passedFeesBrl), settlementDays: v.settlementDays };
  // o % do spread é o da proposta aceita; se não estava cadastrado, vale o de agora
  const share = num((v.economics as any)?.bankSharePct) ?? (await bankSharePct(v.partnerId, tx));
  const eco = proposalEconomics({ ...pin, bankSharePct: share }, otherDirectCostsBrl);
  const parties: Party[] = [];
  if (cli?.indicatorId) parties.push({ partyType: "indicador", partyId: cli.indicatorId });
  if (cli?.referralPartnerId) parties.push({ partyType: "parceiro", partyId: cli.referralPartnerId });
  const rules = (await tx.select().from(commissionRules)).map((r) => ({ ...r, pct: Number(r.pct) }));
  const figures = eco ? { gross: eco.revenue, taxes: 0, expenses: eco.directCosts, operatingMargin: eco.operatingMargin } : null;
  const comm = figures ? computeCommissions(parties, rules, "cambio", figures) : { lines: [], missing: parties, total: 0 };
  // repartição pela Base de cálculo: só informação, congelada no fechamento. Base incompleta não trava nem avisa.
  const calcSplit = eco ? await splitForClosingTx(tx, { spread: eco.spreadTotal, institutionId: inst?.id ?? null, institutionName: inst?.name, partnerId: cli?.referralPartnerId ?? null }) : { ok: false as const, error: "Sem taxa de custo: spread não calculado.", missing: [] };
  const [c] = await tx.insert(closings).values({
    product: "Câmbio", bank: inst?.name ?? null, partnerId: inst?.id ?? null, inquiryId, versionId: v.id, originator: "Hub de câmbio", clientName: cli?.name ?? "",
    currency: p.currency, quantity: String(p.amountForeign), closingRate: String(v.clientRate), coverRate: v.costRate ?? (costRateOverride != null ? String(costRateOverride) : null), totalBrl: String(q.finalCost),
    gross: String(eco?.revenue ?? 0), taxes: "0", expenses: String(eco?.directCosts ?? 0),
    revenue: eco ? String(eco.revenue) : null, grossMargin: eco ? String(eco.grossMargin) : null, directCosts: eco ? String(eco.directCosts) : null,
    operatingMargin: eco ? String(eco.operatingMargin) : null, commissionsTotal: String(comm.total), resultAfterCommissions: eco ? String(Math.round((eco.operatingMargin - comm.total) * 100) / 100) : null,
    // receita prevista: o fechamento não é receita recebida (manual, itens 8 e 12)
    economics: { ...(eco ?? {}), clientQuote: q, version: v.version, commissions: comm.lines, missingRules: comm.missing, revenueStatus: "prevista", calcSplit, ...(a.extra ?? {}) } as any, createdBy: user.email,
  }).returning();
  for (const l of comm.lines) {
    await tx.insert(commissions).values({ partyType: l.partyType, indicatorId: l.partyType === "indicador" ? l.partyId : null, partnerId: l.partyType === "parceiro" ? l.partyId : null, ruleId: l.ruleId, closingId: c.id, pct: String(l.pct), base: l.base, baseAmount: String(l.baseAmount), netResult: String(l.baseAmount), amount: String(l.amount) });
  }
  await tx.insert(caseEvents).values({ inquiryId, operationId: op.id, stepKey: "fechamento", label: eco ? `Fechamento gerado da versão ${v.version}` : `Fechamento gerado da versão ${v.version}, sem taxa de custo: margem não calculada`, owner: "hub", actor: user.email });
  return { closing: c, reason: comm.missing.length ? `Sem regra de comissão para ${comm.missing.length} parte(s).` : null };
}

/** Sem taxa de custo não há margem nem comissão: pede o custo antes de gerar o fechamento. */
async function requireCost(tx: Tx, op: typeof operations.$inferSelect, costRateOverride?: number) {
  if (!op.confirmedVersionId) return;
  const [cv] = await tx.select().from(proposalVersions).where(eq(proposalVersions.id, op.confirmedVersionId)).limit(1);
  if (cv && cv.costRate == null && !(costRateOverride && costRateOverride > 0)) throw new FlowError("A proposta confirmada não tem taxa de custo. Informe a taxa de custo da instituição para registrar o fechamento e gerar a margem e as comissões.");
}

export interface CloseInput {
  /** número do contrato ou da boleta na instituição. Vazio: identificador interno provisório, a trocar quando o banco informar. */
  bankReference?: string | null;
  /** enquadramento, quando a versão confirmada não trouxe (proposta firme vinda da API da instituição) */
  nature?: NatureInput | null;
  otherDirectCostsBrl?: number;
  costRateOverride?: number;
  note?: string;
}

/**
 * Fechamento confirmado pela instituição (evento CAMBIO_FECHADO do manual): exige o aceite do cliente na versão
 * vigente, a referência da contratação e o enquadramento. Gera o fechamento (Câmbios Fechados, receita prevista
 * e comissões) uma vez só. A liquidação vem depois, em trilha própria.
 */
export async function closeWithInstitution(inquiryId: number, user: User, a: CloseInput = {}) {
  const other = a.otherDirectCostsBrl ?? 0;
  if (!(other >= 0)) throw new FlowError("Outros custos diretos não podem ser negativos.");
  return db.transaction(async (tx) => {
    await lockInquiry(tx, inquiryId);
    const [op] = await tx.select().from(operations).where(eq(operations.inquiryId, inquiryId)).limit(1);
    if (!op) throw new FlowError("Não há operação nesta consulta.");
    if (op.status === "liquidada" || op.status === "cancelada") throw new FlowError("Operação já encerrada.");
    if (!(op.status === "confirmada_cliente" && op.confirmedAt)) throw new FlowError("O fechamento exige a confirmação explícita do cliente na proposta vigente.");
    if (!op.confirmedVersionId) throw new FlowError("Operação sem versão confirmada.");
    await requireCost(tx, op, a.costRateOverride);
    const [inq] = await tx.select().from(inquiries).where(eq(inquiries.id, inquiryId)).limit(1);
    const [v] = await tx.select().from(proposalVersions).where(eq(proposalVersions.id, op.confirmedVersionId)).limit(1);
    const nature = (v.nature as Record<string, any> | null) ?? checkNature(a.nature, inq.params);
    // travas ligadas pelo Master: cadastro aprovado na instituição e instrução bancária confirmada
    const gate = await closingGateError(tx, { clientId: inq.clientId, partnerId: v.partnerId, direction: (inq.params as any).direction, amountForeign: Number((inq.params as any).amountForeign), currency: String((inq.params as any).currency) });
    if (gate) throw new FlowError(gate);
    // trava fiscal: a tabela pode ter mudado depois da proposta, e a proposta firme da API não passa pelo formulário
    const taxErr = await taxGateError(tx, { purpose: (inq.params as any).purpose, direction: (inq.params as any).direction, iofPct: Number(v.iofPct), irPct: v.irPct, exempt: v.taxExempt });
    if (taxErr) throw new FlowError(taxErr);
    const typed = (a.bankReference ?? "").trim();
    if (typed && v.partnerId) {
      // chave de idempotência: instituição + referência da contratação
      await lockReference(tx, v.partnerId, typed);
      const dup = await tx.select({ id: operations.id }).from(operations).innerJoin(proposalVersions, eq(proposalVersions.id, operations.confirmedVersionId))
        .where(and(eq(operations.bankReference, typed), eq(operations.bankReferenceTemp, false), eq(proposalVersions.partnerId, v.partnerId))).limit(1);
      if (dup.length && dup[0].id !== op.id) throw new FlowError(`A referência ${typed} já está em outra operação desta instituição. Confira o número informado pelo banco.`);
    }
    const bankReference = typed || `PP-${inq.protocol}`;
    const now = new Date();
    const done = await tx.update(operations).set({ status: "contratada", bankReference, bankReferenceTemp: !typed, executedAt: now, nature: nature as any, updatedAt: now })
      .where(and(eq(operations.id, op.id), eq(operations.status, "confirmada_cliente"))).returning({ id: operations.id });
    if (!done.length) throw new FlowError("A operação mudou de estado enquanto você agia. Recarregue e tente de novo.");
    await tx.update(caseEvents).set({ status: "feito", at: now }).where(and(eq(caseEvents.inquiryId, inquiryId), eq(caseEvents.stepKey, "contratacao"), eq(caseEvents.status, "pendente")));
    // o histórico é visto pelo cliente: sem o nome da instituição de origem (pedido manual) nem custos
    await tx.insert(caseEvents).values({ inquiryId, operationId: op.id, stepKey: "contratacao", label: `Fechamento confirmado pela instituição: taxa ${fmtRate(Number(v.clientRate))}, ref. ${bankReference}${typed ? "" : " (provisória)"}` + (a.note ? `. ${a.note}` : ""), owner: "parceiro", mode: "manual", actor: user.email });
    await tx.insert(caseEvents).values({ inquiryId, operationId: op.id, stepKey: "liquidacao", label: "Aguardando formalização, liquidação e comprovante", owner: "parceiro", mode: "manual", status: "pendente", actor: "hub" });
    const [exists] = await tx.select().from(closings).where(eq(closings.inquiryId, inquiryId)).limit(1);
    if (exists) return { closing: exists, reason: "Fechamento já existia.", bankReference, bankReferenceTemp: !typed };
    const r = await createClosingTx(tx, { inquiryId, op: { ...op, status: "contratada" }, user, otherDirectCostsBrl: other, costRateOverride: a.costRateOverride, extra: { bankReference, bankReferenceTemp: !typed, nature } });
    return { ...r, bankReference, bankReferenceTemp: !typed };
  });
}

/** Duas gravações simultâneas do mesmo número no mesmo banco: a segunda espera e encontra a primeira. */
const lockReference = (tx: Tx, partnerId: number, reference: string) => tx.execute(sql`select pg_advisory_xact_lock(${partnerId}, hashtext(${reference}))`);

/** Troca a referência provisória pelo número definitivo informado pela instituição. Nunca gera outra operação. */
export async function setBankReference(inquiryId: number, reference: string) {
  const ref = reference.trim();
  if (ref.length < 3) throw new FlowError("Informe o número da contratação na instituição.");
  return db.transaction(async (tx) => {
    await lockInquiry(tx, inquiryId);
    const [op] = await tx.select().from(operations).where(eq(operations.inquiryId, inquiryId)).limit(1);
    if (!op || !["contratada", "liquidada"].includes(op.status)) throw new FlowError("Só uma operação fechada recebe a referência da instituição.");
    const [v] = op.confirmedVersionId ? await tx.select().from(proposalVersions).where(eq(proposalVersions.id, op.confirmedVersionId)).limit(1) : [];
    if (v?.partnerId) {
      await lockReference(tx, v.partnerId, ref);
      const dup = await tx.select({ id: operations.id }).from(operations).innerJoin(proposalVersions, eq(proposalVersions.id, operations.confirmedVersionId))
        .where(and(eq(operations.bankReference, ref), eq(operations.bankReferenceTemp, false), eq(proposalVersions.partnerId, v.partnerId))).limit(1);
      if (dup.length && dup[0].id !== op.id) throw new FlowError(`A referência ${ref} já está em outra operação desta instituição.`);
    }
    await tx.update(operations).set({ bankReference: ref, bankReferenceTemp: false, updatedAt: new Date() }).where(eq(operations.id, op.id));
    await tx.insert(caseEvents).values({ inquiryId, operationId: op.id, stepKey: "contratacao", label: `Referência da instituição registrada: ${ref}${op.bankReference ? ` (antes ${op.bankReference})` : ""}`, owner: "hub", actor: "equipe" });
    return { before: op.bankReference, after: ref };
  });
}

/**
 * Liquidação (Gate 3 do manual): marca a operação como liquidada e registra a data. Não recria receita.
 * Operações fechadas antes desta regra, ainda sem fechamento, recebem o fechamento aqui, como antes.
 */
export async function settle(inquiryId: number, user: User, otherDirectCostsBrl = 0, note?: string, costRateOverride?: number) {
  if (!(otherDirectCostsBrl >= 0)) throw new FlowError("Outros custos diretos não podem ser negativos.");
  return db.transaction(async (tx) => {
    await lockInquiry(tx, inquiryId);
    const [op] = await tx.select().from(operations).where(eq(operations.inquiryId, inquiryId)).limit(1);
    if (!op || op.status !== "contratada") throw new FlowError("Só uma operação fechada com a instituição pode ser liquidada.");
    if (op.bankReferenceTemp && (await getFxRules(tx)).requireBankReference) throw new FlowError("A referência desta operação é provisória. Registre o número da contratação dado pelo banco antes de confirmar a liquidação.");
    const [exists] = await tx.select().from(closings).where(eq(closings.inquiryId, inquiryId)).limit(1);
    if (!exists) await requireCost(tx, op, costRateOverride);
    const now = new Date();
    await tx.update(operations).set({ status: "liquidada", settledAt: now, updatedAt: now }).where(eq(operations.id, op.id));
    await tx.update(caseEvents).set({ status: "feito", at: now }).where(and(eq(caseEvents.inquiryId, inquiryId), eq(caseEvents.stepKey, "liquidacao"), eq(caseEvents.status, "pendente")));
    await tx.insert(caseEvents).values({ inquiryId, operationId: op.id, stepKey: "liquidacao", label: "Operação liquidada" + (note ? `. ${note}` : ""), owner: "parceiro", mode: "manual", actor: user.email });
    if (exists) {
      await tx.update(closings).set({ economics: { ...((exists.economics as any) ?? {}), settledAt: now.toISOString() } as any }).where(eq(closings.id, exists.id));
      return { closing: exists, reason: null as string | null, created: false };
    }
    if (!op.confirmedVersionId) return { closing: null, reason: "Operação sem versão confirmada: fechamento não gerado automaticamente.", created: false };
    return { created: true, ...(await createClosingTx(tx, { inquiryId, op, user, otherDirectCostsBrl, costRateOverride, extra: { settledAt: now.toISOString(), legacy: "fechamento gerado na liquidação (operação fechada antes da regra do manual)" } })) };
  });
}

/**
 * Cancelar ou registrar que a instituição não executou. Relê a operação com a consulta travada e só grava
 * se o estado ainda for o lido, para não competir com a liquidação (que também trava a consulta).
 * Cancelar depois do fechamento é estorno: o fechamento fica registrado, sai do faturamento e as comissões
 * ainda não pagas são canceladas (evento compensatório, manual item 11.2). Exige motivo.
 */
export async function moveOperation(inquiryId: number, to: "cancelada" | "nao_executada", a: { actor?: string; reason?: string } = {}) {
  return db.transaction(async (tx) => {
    await lockInquiry(tx, inquiryId);
    const [op] = await tx.select().from(operations).where(eq(operations.inquiryId, inquiryId)).limit(1);
    if (!op) throw new FlowError("Não há operação nesta consulta.");
    if (op.status === "liquidada" || op.status === "cancelada") throw new FlowError("Operação já encerrada.");
    if (to === "nao_executada" && op.status !== "confirmada_cliente") throw new FlowError("Só uma operação confirmada pelo cliente e ainda não fechada pode ser marcada como não executada.");
    const reason = (a.reason ?? "").trim();
    if (op.status === "contratada" && reason.length < 5) throw new FlowError("A operação já foi fechada com a instituição. Cancelar é estorno: explique o motivo (mínimo de 5 caracteres).");
    const done = await tx.update(operations).set({ status: to, updatedAt: new Date() }).where(and(eq(operations.id, op.id), eq(operations.status, op.status))).returning({ id: operations.id });
    if (!done.length) throw new FlowError("A operação mudou de estado enquanto você agia. Recarregue e tente de novo.");
    let reversedClosingId: number | null = null; let paid: { id: number; amount: number }[] = []; let cancelledCommissions = 0;
    if (to === "cancelada") {
      const [c] = await tx.select().from(closings).where(eq(closings.inquiryId, inquiryId)).limit(1);
      if (c && !c.reversedAt) {
        await tx.update(closings).set({ reversedAt: new Date(), reversedBy: a.actor ?? "equipe", reverseReason: reason || "Operação cancelada" }).where(eq(closings.id, c.id));
        cancelledCommissions = (await tx.update(commissions).set({ status: "cancelado" }).where(and(eq(commissions.closingId, c.id), eq(commissions.status, "a_pagar"))).returning({ id: commissions.id })).length;
        paid = (await tx.select({ id: commissions.id, amount: commissions.amount }).from(commissions).where(and(eq(commissions.closingId, c.id), eq(commissions.status, "pago")))).map((x) => ({ id: x.id, amount: Number(x.amount) }));
        reversedClosingId = c.id;
      }
    }
    return { op, reversedClosingId, cancelledCommissions, paid };
  });
}

/** Registra no histórico as propostas vencidas e devolve as consultas que mudaram (para o Pipeline). */
export async function logExpiredProposals(now = new Date()) {
  const due = await db.select({ v: proposalVersions, op: operations }).from(proposalVersions)
    .innerJoin(operations, and(eq(operations.offerId, proposalVersions.offerId), eq(operations.inquiryId, proposalVersions.inquiryId)))
    .where(and(isNull(proposalVersions.supersededAt), isNull(proposalVersions.expiryLoggedAt), lt(proposalVersions.validUntil, now), eq(operations.status, "aguardando_confirmacao")));
  const changed: number[] = [];
  for (const { v, op } of due) {
    const done = await db.update(proposalVersions).set({ expiryLoggedAt: now }).where(and(eq(proposalVersions.id, v.id), isNull(proposalVersions.expiryLoggedAt))).returning({ id: proposalVersions.id });
    if (!done.length) continue; // outra instância já registrou
    await db.insert(caseEvents).values({ inquiryId: v.inquiryId, operationId: op.id, stepKey: "proposta", label: `Proposta versão ${v.version} expirou`, owner: "hub", actor: "sistema" });
    changed.push(v.inquiryId);
  }
  return changed;
}

/**
 * Cliente pede a proposta formal de uma oferta. Uma operação por consulta: transação com trava
 * na consulta e índice único como garantia final. Se a oferta já for uma proposta firme do
 * parceiro (vinda da API), ela vira a versão 1, para a confirmação apontar para algo fixo.
 */
export async function requestFormalOp(inquiryId: number, offerId: number) {
  return db.transaction(async (tx) => {
    await lockInquiry(tx, inquiryId);
    const [exists] = await tx.select().from(operations).where(eq(operations.inquiryId, inquiryId)).limit(1);
    if (exists) throw new FlowError("Já existe uma operação em andamento nesta consulta.");
    const [o] = await tx.select().from(offers).where(and(eq(offers.id, offerId), eq(offers.inquiryId, inquiryId))).limit(1);
    if (!o) throw new FlowError("Oferta não encontrada.");
    const q = (o.metrics as any)?.quote;
    const firm = o.kind === "proposta" && !!o.expiresAt && new Date(o.expiresAt).getTime() > Date.now() && !!q;
    if (firm) {
      const [cur] = await tx.select().from(proposalVersions).where(and(eq(proposalVersions.offerId, o.id), isNull(proposalVersions.supersededAt))).limit(1);
      if (!cur) {
        const [last] = await tx.select().from(proposalVersions).where(eq(proposalVersions.inquiryId, inquiryId)).orderBy(desc(proposalVersions.version)).limit(1);
        // custo informado pela API (quando houver) já gera a margem; nunca vai ao cliente
        const internal = (o.metrics as any)?.internal as { costRate: number; institutionFeesBrl: number } | undefined;
        const [inqRow] = await tx.select().from(inquiries).where(eq(inquiries.id, inquiryId)).limit(1);
        const p = inqRow.params as any;
        const economics = internal ? proposalEconomics({ direction: p.direction, amountForeign: Number(p.amountForeign), clientRate: q.rate, costRate: internal.costRate, iofPct: q.iofPct ?? 0, irPct: q.irPct ?? 0, institutionFeesBrl: internal.institutionFeesBrl, passedFeesBrl: q.fees ?? 0, settlementDays: q.settlementDays ?? 0, bankSharePct: await bankSharePct(o.partnerId, tx) }) : null;
        await tx.insert(proposalVersions).values({
          inquiryId, offerId: o.id, version: (last?.version ?? 0) + 1, partnerId: o.partnerId, sourceReference: o.partnerReference, costRate: internal ? String(internal.costRate) : null,
          clientRate: String(q.rate), iofPct: String(q.iofPct ?? 0), irPct: q.irPct ?? 0, institutionFeesBrl: String(internal?.institutionFeesBrl ?? 0), passedFeesBrl: String(q.fees ?? 0),
          settlementDays: q.settlementDays ?? 0, validUntil: new Date(o.expiresAt!), quote: q, economics: economics as any, createdBy: "sistema (proposta do parceiro via API)",
        });
      }
    }
    const [inq] = await tx.select({ clientId: inquiries.clientId }).from(inquiries).where(eq(inquiries.id, inquiryId)).limit(1);
    const [op] = await tx.insert(operations).values({ inquiryId, offerId: o.id, clientId: inq.clientId, product: "cambio", status: firm ? "aguardando_confirmacao" : "proposta_solicitada" }).returning();
    await tx.update(offers).set({ status: "escolhida", updatedAt: new Date() }).where(eq(offers.id, o.id));
    return { op, offer: o, firm };
  });
}

/** Lista de versões para a equipe: quem enviou, quando, de qual instituição, custo e margem. */
export async function versionsFor(inquiryId: number) {
  const rows = await db.select({ v: proposalVersions, inst: partners.name }).from(proposalVersions).leftJoin(partners, eq(partners.id, proposalVersions.partnerId)).where(eq(proposalVersions.inquiryId, inquiryId)).orderBy(desc(proposalVersions.version));
  return rows.map(({ v, inst }) => ({
    id: v.id, version: v.version, offerId: v.offerId, institutionId: v.partnerId, institution: inst, sourceReference: v.sourceReference,
    costRate: num(v.costRate), clientRate: Number(v.clientRate), iofPct: Number(v.iofPct), irPct: v.irPct, institutionFeesBrl: Number(v.institutionFeesBrl), passedFeesBrl: Number(v.passedFeesBrl),
    settlementDays: v.settlementDays, validUntil: new Date(v.validUntil).toISOString(), quote: v.quote as any, economics: v.economics as any,
    clientNote: v.clientNote, internalNote: v.internalNote, nature: (v.nature as Record<string, any> | null) ?? null, taxExempt: v.taxExempt ?? null, createdBy: v.createdBy, createdAt: new Date(v.createdAt).toISOString(),
    supersededAt: v.supersededAt ? new Date(v.supersededAt).toISOString() : null, current: !v.supersededAt,
  }));
}

/** O que o cliente pode ver de uma versão: preço dele, tributos, tarifas repassadas, prazo e validade. Nada de custo, margem ou origem. */
export function publicVersion(v: Awaited<ReturnType<typeof versionsFor>>[number]) {
  return { id: v.id, version: v.version, offerId: v.offerId, clientRate: v.clientRate, iofPct: v.iofPct, irPct: v.irPct, passedFeesBrl: v.passedFeesBrl, settlementDays: v.settlementDays, validUntil: v.validUntil, quote: v.quote, clientNote: v.clientNote, nature: v.nature ? { code: v.nature.code as string, label: v.nature.label as string } : null };
}
