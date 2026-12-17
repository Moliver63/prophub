/**
 * Propostas de câmbio com versões, confirmação presa à versão, uma operação por consulta
 * e fechamento automático na liquidação (receita, margens e comissões).
 *
 * Concorrência: toda escrita que mexe em proposta, operação ou fechamento de uma consulta
 * roda numa transação que trava a linha da consulta (SELECT … FOR UPDATE). Duas pessoas
 * agindo ao mesmo tempo na mesma consulta são atendidas uma depois da outra, e a segunda
 * vê o que a primeira gravou. O índice único operations_inquiry_uq segura qualquer caso que escape.
 */
import { and, desc, eq, isNull, lt, sql } from "drizzle-orm";
import { db } from "../../db";
import { inquiries, offers, operations, caseEvents, dataFlows, partners, proposalVersions, closings, commissions, commissionRules, hubClients, users } from "../../schema";
import { proposalError, proposalEconomics, proposalQuote, validityError } from "../../../shared/fxmanual";
import { computeCommissions, type Party } from "../../../shared/commission";
import type { IrPct } from "../../../shared/fxengine";
import { HOUSE_NAME, isHouse } from "./manual";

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
}

/** Grava uma nova versão de proposta. Nunca sobrescreve: a anterior fica registrada como substituída. */
export async function saveProposal(inp: ProposalSave, user: User) {
  const out = await db.transaction(async (tx) => {
    await lockInquiry(tx, inp.inquiryId);
    const [inq] = await tx.select().from(inquiries).where(eq(inquiries.id, inp.inquiryId)).limit(1);
    if (!inq) throw new FlowError("Consulta não encontrada.");
    const p = inq.params as any;
    const manual = inq.requestMode === "manual";
    const [op] = await tx.select().from(operations).where(eq(operations.inquiryId, inq.id)).limit(1);
    if (op && !["proposta_solicitada", "aguardando_confirmacao"].includes(op.status)) throw new FlowError("O cliente já seguiu com a proposta. Não é possível trocar os valores agora.");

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
    const pin = { direction: p.direction, amountForeign: Number(p.amountForeign), clientRate: inp.clientRate, costRate: inp.costRate ?? null, iofPct: inp.iofPct, irPct: inp.irPct, institutionFeesBrl: inp.institutionFeesBrl, passedFeesBrl: inp.passedFeesBrl, settlementDays: inp.settlementDays, referenceRate: ref ? (p.direction === "saida" ? ref.sell : ref.buy) : null };
    const err = proposalError(pin) ?? validityError(inp.validUntil);
    if (err) throw new FlowError(err);
    if (manual && pin.costRate == null) throw new FlowError("Informe a taxa de custo da instituição.");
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
      createdById: user.id, createdBy: user.email,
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
      await tx.update(operations).set({ status: "aguardando_confirmacao", updatedAt: now }).where(eq(operations.id, op.id));
    }
    await tx.update(caseEvents).set({ status: "feito", at: now }).where(and(eq(caseEvents.inquiryId, inq.id), eq(caseEvents.stepKey, "proposta"), eq(caseEvents.status, "pendente")));
    await tx.insert(caseEvents).values({ inquiryId: inq.id, operationId: opId, stepKey: "proposta", label: `Proposta versão ${ver.version} enviada: taxa ${fmtRate(inp.clientRate)}, válida até ${fmtDate(validUntil)}`, owner: manual ? "hub" : "parceiro", mode: "manual", actor: user.email });
    await tx.insert(dataFlows).values({ clientId: inq.clientId, inquiryId: inq.id, direction: "recebido", counterparty: manual ? "Equipe Propósito Partners" : inst.name, dataset: "Proposta de câmbio", fields: ["taxa", "IOF", "IR", "tarifas", "prazo", "validade"], mode: "manual" });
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

/**
 * Liquidação: marca a operação e gera o fechamento a partir da versão confirmada,
 * com receita, margens e comissões. Um fechamento por consulta (índice único).
 */
export async function settle(inquiryId: number, user: User, otherDirectCostsBrl = 0, note?: string, costRateOverride?: number) {
  if (!(otherDirectCostsBrl >= 0)) throw new FlowError("Outros custos diretos não podem ser negativos.");
  return db.transaction(async (tx) => {
    await lockInquiry(tx, inquiryId);
    const [op] = await tx.select().from(operations).where(eq(operations.inquiryId, inquiryId)).limit(1);
    if (!op || op.status !== "contratada") throw new FlowError("Só uma operação contratada pode ser liquidada.");
    // sem taxa de custo não há margem nem comissão: pede o custo antes de liquidar, para não gerar fechamento incompleto
    if (op.confirmedVersionId) {
      const [cv] = await tx.select().from(proposalVersions).where(eq(proposalVersions.id, op.confirmedVersionId)).limit(1);
      if (cv && cv.costRate == null && !(costRateOverride && costRateOverride > 0)) throw new FlowError("A proposta confirmada não tem taxa de custo. Informe a taxa de custo da instituição para liquidar e gerar a margem e as comissões.");
    }
    const now = new Date();
    await tx.update(operations).set({ status: "liquidada", updatedAt: now }).where(eq(operations.id, op.id));
    await tx.update(caseEvents).set({ status: "feito", at: now }).where(and(eq(caseEvents.inquiryId, inquiryId), eq(caseEvents.stepKey, "liquidacao"), eq(caseEvents.status, "pendente")));
    await tx.insert(caseEvents).values({ inquiryId, operationId: op.id, stepKey: "liquidacao", label: "Operação liquidada" + (note ? `. ${note}` : ""), owner: "parceiro", mode: "manual", actor: user.email });
    if (!op.confirmedVersionId) return { closing: null, reason: "Operação sem versão confirmada: fechamento não gerado automaticamente." };
    const [exists] = await tx.select().from(closings).where(eq(closings.inquiryId, inquiryId)).limit(1);
    if (exists) return { closing: exists, reason: "Fechamento já existia." };
    const [v] = await tx.select().from(proposalVersions).where(eq(proposalVersions.id, op.confirmedVersionId)).limit(1);
    const [inq] = await tx.select().from(inquiries).where(eq(inquiries.id, inquiryId)).limit(1);
    const [cli] = await tx.select().from(hubClients).where(eq(hubClients.id, inq.clientId)).limit(1);
    const [inst] = v.partnerId ? await tx.select().from(partners).where(eq(partners.id, v.partnerId)).limit(1) : [];
    const p = inq.params as any; const q = v.quote as any;
    const pin = { direction: p.direction, amountForeign: Number(p.amountForeign), clientRate: Number(v.clientRate), costRate: num(v.costRate) ?? costRateOverride ?? null, iofPct: Number(v.iofPct), irPct: v.irPct, institutionFeesBrl: Number(v.institutionFeesBrl), passedFeesBrl: Number(v.passedFeesBrl), settlementDays: v.settlementDays };
    const eco = proposalEconomics(pin, otherDirectCostsBrl);
    const parties: Party[] = [];
    if (cli?.indicatorId) parties.push({ partyType: "indicador", partyId: cli.indicatorId });
    if (cli?.referralPartnerId) parties.push({ partyType: "parceiro", partyId: cli.referralPartnerId });
    const rules = (await tx.select().from(commissionRules)).map((r) => ({ ...r, pct: Number(r.pct) }));
    const figures = eco ? { gross: eco.revenue, taxes: 0, expenses: eco.directCosts, operatingMargin: eco.operatingMargin } : null;
    const comm = figures ? computeCommissions(parties, rules, "cambio", figures) : { lines: [], missing: parties, total: 0 };
    const [c] = await tx.insert(closings).values({
      product: "Câmbio", bank: inst?.name ?? null, partnerId: inst?.id ?? null, inquiryId, versionId: v.id, originator: "Hub de câmbio", clientName: cli?.name ?? "",
      currency: p.currency, quantity: String(p.amountForeign), closingRate: String(v.clientRate), coverRate: v.costRate ?? (costRateOverride != null ? String(costRateOverride) : null), totalBrl: String(q.finalCost),
      gross: String(eco?.revenue ?? 0), taxes: "0", expenses: String(eco?.directCosts ?? 0),
      revenue: eco ? String(eco.revenue) : null, grossMargin: eco ? String(eco.grossMargin) : null, directCosts: eco ? String(eco.directCosts) : null,
      operatingMargin: eco ? String(eco.operatingMargin) : null, commissionsTotal: String(comm.total), resultAfterCommissions: eco ? String(Math.round((eco.operatingMargin - comm.total) * 100) / 100) : null,
      economics: { ...(eco ?? {}), clientQuote: q, version: v.version, commissions: comm.lines, missingRules: comm.missing } as any, createdBy: user.email,
    }).returning();
    for (const l of comm.lines) {
      await tx.insert(commissions).values({ partyType: l.partyType, indicatorId: l.partyType === "indicador" ? l.partyId : null, partnerId: l.partyType === "parceiro" ? l.partyId : null, ruleId: l.ruleId, closingId: c.id, pct: String(l.pct), base: l.base, baseAmount: String(l.baseAmount), netResult: String(l.baseAmount), amount: String(l.amount) });
    }
    await tx.insert(caseEvents).values({ inquiryId, operationId: op.id, stepKey: "fechamento", label: eco ? `Fechamento gerado da versão ${v.version}` : `Fechamento gerado da versão ${v.version}, sem taxa de custo: margem não calculada`, owner: "hub", actor: user.email });
    return { closing: c, reason: comm.missing.length ? `Sem regra de comissão para ${comm.missing.length} parte(s).` : null };
  });
}

/**
 * Contratar ou cancelar. Relê a operação com a consulta travada e só grava se o estado ainda for o lido,
 * para não competir com a liquidação (que também trava a consulta).
 */
export async function moveOperation(inquiryId: number, to: "contratada" | "cancelada") {
  return db.transaction(async (tx) => {
    await lockInquiry(tx, inquiryId);
    const [op] = await tx.select().from(operations).where(eq(operations.inquiryId, inquiryId)).limit(1);
    if (!op) throw new FlowError("Não há operação nesta consulta.");
    if (op.status === "liquidada" || op.status === "cancelada") throw new FlowError("Operação já encerrada.");
    if (to === "contratada" && !(op.status === "confirmada_cliente" && op.confirmedAt)) throw new FlowError("A contratação exige a confirmação explícita do cliente.");
    const done = await tx.update(operations).set({ status: to, updatedAt: new Date() }).where(and(eq(operations.id, op.id), eq(operations.status, op.status))).returning({ id: operations.id });
    if (!done.length) throw new FlowError("A operação mudou de estado enquanto você agia. Recarregue e tente de novo.");
    return op;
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
        const economics = internal ? proposalEconomics({ direction: p.direction, amountForeign: Number(p.amountForeign), clientRate: q.rate, costRate: internal.costRate, iofPct: q.iofPct ?? 0, irPct: q.irPct ?? 0, institutionFeesBrl: internal.institutionFeesBrl, passedFeesBrl: q.fees ?? 0, settlementDays: q.settlementDays ?? 0 }) : null;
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
    clientNote: v.clientNote, internalNote: v.internalNote, createdBy: v.createdBy, createdAt: new Date(v.createdAt).toISOString(),
    supersededAt: v.supersededAt ? new Date(v.supersededAt).toISOString() : null, current: !v.supersededAt,
  }));
}

/** O que o cliente pode ver de uma versão: preço dele, tributos, tarifas repassadas, prazo e validade. Nada de custo, margem ou origem. */
export function publicVersion(v: Awaited<ReturnType<typeof versionsFor>>[number]) {
  return { id: v.id, version: v.version, offerId: v.offerId, clientRate: v.clientRate, iofPct: v.iofPct, irPct: v.irPct, passedFeesBrl: v.passedFeesBrl, settlementDays: v.settlementDays, validUntil: v.validUntil, quote: v.quote, clientNote: v.clientNote };
}
