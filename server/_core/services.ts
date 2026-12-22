import { computeCommissions, type RuleLike } from "../../shared/commission";
import { indicatorRule } from "./hub/commissionRules";
import crypto from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "../db";
import { demands, demandDocs, indicators, commissions, closings } from "../schema";
import { buildChecklist, type Profile, type ServiceKey, type DocStatus } from "../../shared/catalog";
import { assessReadiness, type DemandPayload } from "../../shared/readiness";
import { commissionFor } from "../../shared/commission";

export function newProtocol() {
  const d = new Date();
  return `PP-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
}
export function newIndicatorCode() { return crypto.randomBytes(4).toString("hex").toUpperCase(); }

export async function ensureChecklistRows(demandId: number, profile: Profile, services: ServiceKey[]) {
  const items = buildChecklist(profile, services);
  const existing = await db.select().from(demandDocs).where(eq(demandDocs.demandId, demandId));
  const have = new Set(existing.map((e) => e.itemId));
  const rows = items.filter((i) => !have.has(i.id)).map((i) => ({ demandId, itemId: i.id }));
  if (rows.length) await db.insert(demandDocs).values(rows);
}

export async function demandReadiness(demandId: number) {
  const [d] = await db.select().from(demands).where(eq(demands.id, demandId)).limit(1);
  if (!d) return null;
  const docs = await db.select().from(demandDocs).where(eq(demandDocs.demandId, demandId));
  const best: Record<string, DocStatus> = {};
  const rank: Record<string, number> = { pendente: 0, recusado: 1, recebido: 2, em_analise: 3, conferido: 4, dispensado: 4 };
  for (const r of docs) if (r.fileName || r.status !== "pendente") {
    if (!(r.itemId in best) || rank[r.status] > rank[best[r.itemId]]) best[r.itemId] = r.status as DocStatus;
  }
  const payload = { ...(d.payload as object), profile: d.profile as Profile, services: d.services as ServiceKey[] } as DemandPayload;
  return { demand: d, readiness: assessReadiness(payload, best), docs };
}

/** Registra um fechamento e gera a comissão do indicador vinculado, uma vez por fechamento. */
/**
 * Fechamento lançado à mão. A comissão do indicador segue a regra cadastrada para ele e o produto;
 * sem regra, usa o percentual do cadastro do indicador sobre o resultado líquido, como nos contratos antigos.
 * Margem operacional antes das comissões, num lançamento manual: bruto − tributos − despesas.
 */
export class DuplicateClosingError extends Error { constructor(public existingId: number, public minutes: number) { super(`Já existe um fechamento idêntico (nº ${existingId}) lançado há ${minutes} min. Se for outra operação, confirme o lançamento duplicado.`); } }
const DUPLICATE_WINDOW_MIN = 15;

export async function registerClosing(input: typeof closings.$inferInsert, actor = "sistema", opts: { allowDuplicate?: boolean } = {}) {
  const gross = Number(input.gross), taxes = Number(input.taxes ?? 0), expenses = Number(input.expenses ?? 0);
  const operatingMargin = Math.round((gross - taxes - expenses) * 100) / 100;
  // tudo que usa o banco global fica antes da transação (a conexão única do PGlite travaria)
  const indicatorId = input.indicatorId ?? (input.demandId ? (await db.select().from(demands).where(eq(demands.id, input.demandId)).limit(1))[0]?.indicatorId : null);
  let ind: typeof indicators.$inferSelect | undefined, rule: Awaited<ReturnType<typeof indicatorRule>> | null = null;
  if (indicatorId) {
    [ind] = await db.select().from(indicators).where(eq(indicators.id, indicatorId)).limit(1);
    if (ind && ind.status === "ativo") rule = await indicatorRule(ind.id, input.product);
  }
  return db.transaction(async (tx) => {
    // lançamentos idênticos e simultâneos esperam um pelo outro; o segundo enxerga o primeiro
    const key = [input.product, (input.clientName ?? "").trim().toLowerCase(), input.bank ?? "", input.demandId ?? "", gross, taxes, expenses].join("|");
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"closing:" + key}))`);
    if (!opts.allowDuplicate) {
      const since = new Date(Date.now() - DUPLICATE_WINDOW_MIN * 60_000);
      const [dup] = await tx.select().from(closings).where(and(
        eq(closings.product, input.product), sql`lower(trim(${closings.clientName})) = ${(input.clientName ?? "").trim().toLowerCase()}`,
        sql`coalesce(${closings.bank}, '') = ${input.bank ?? ""}`, input.demandId ? eq(closings.demandId, input.demandId) : sql`${closings.demandId} is null`,
        sql`${closings.gross} = ${gross}`, sql`${closings.taxes} = ${taxes}`, sql`${closings.expenses} = ${expenses}`,
        sql`${closings.inquiryId} is null`, sql`${closings.reversedAt} is null`, sql`${closings.closedAt} > ${since}`)).orderBy(desc(closings.id)).limit(1);
      if (dup) throw new DuplicateClosingError(dup.id, Math.max(0, Math.round((Date.now() - new Date(dup.closedAt).getTime()) / 60_000)));
    }
    const [c] = await tx.insert(closings).values({ ...input, indicatorId: input.indicatorId ?? indicatorId ?? null, revenue: String(gross), directCosts: String(expenses), operatingMargin: String(operatingMargin), createdBy: actor }).returning();
    let commission = null;
    if (ind && ind.status === "ativo") {
      const rules: RuleLike[] = rule ? [rule] : [{ id: 0, partyType: "indicador", indicatorId: ind.id, partnerId: null, product: "*", pct: Number(ind.commissionPct), base: "resultado_liquido", active: true }];
      const r = computeCommissions([{ partyType: "indicador", partyId: ind.id }], rules, c.product, { gross, taxes, expenses, operatingMargin });
      const l = r.lines[0];
      if (l) {
        [commission] = await tx.insert(commissions).values({ partyType: "indicador", indicatorId: ind.id, closingId: c.id, ruleId: rule ? rule.id : null, pct: String(l.pct), base: l.base, baseAmount: String(l.baseAmount), netResult: String(Math.round((gross - taxes - expenses) * 100) / 100), amount: String(l.amount) }).onConflictDoNothing().returning();
        await tx.update(closings).set({ commissionsTotal: String(l.amount), resultAfterCommissions: String(Math.round((operatingMargin - l.amount) * 100) / 100) }).where(eq(closings.id, c.id));
      }
    }
    return { closing: c, commission };
  });
}

/** Linha de comissão do indicador para um fechamento, pela regra do produto ou pelo percentual do indicador. */
async function indicatorCommissionLine(ind: typeof indicators.$inferSelect, c: typeof closings.$inferSelect) {
  const rule = await indicatorRule(ind.id, c.product);
  const gross = Number(c.gross), taxes = Number(c.taxes), expenses = Number(c.expenses);
  const operatingMargin = Math.round((gross - taxes - expenses) * 100) / 100;
  const rules: RuleLike[] = rule ? [rule] : [{ id: 0, partyType: "indicador", indicatorId: ind.id, partnerId: null, product: "*", pct: Number(ind.commissionPct), base: "resultado_liquido", active: true }];
  const r = computeCommissions([{ partyType: "indicador", partyId: ind.id }], rules, c.product, { gross, taxes, expenses, operatingMargin });
  return { line: r.lines[0] ?? null, ruleId: rule ? rule.id : null, gross, operatingMargin };
}

/**
 * Indicador aprovado depois do fechamento: gera as comissões que ficaram sem lançar
 * (fechamentos não estornados dele ou das demandas que ele indicou, sem comissão dele ainda).
 */
export async function generateMissingCommissions(indicatorId: number, actor: string) {
  const [ind] = await db.select().from(indicators).where(eq(indicators.id, indicatorId)).limit(1);
  if (!ind || ind.status !== "ativo") return { created: 0 };
  const rows: any = await db.execute(sql`select c.id from closings c left join demands d on d.id = c.demand_id
    where c.reversed_at is null and (c.indicator_id = ${indicatorId} or d.indicator_id = ${indicatorId})
    and not exists (select 1 from commissions m where m.closing_id = c.id and m.indicator_id = ${indicatorId})`);
  let created = 0;
  for (const { id } of (rows.rows ?? rows) as { id: number }[]) {
    const [c] = await db.select().from(closings).where(eq(closings.id, id)).limit(1); if (!c) continue;
    const { line: l, ruleId, gross, operatingMargin } = await indicatorCommissionLine(ind, c);
    if (!l) continue;
    const ins = await db.insert(commissions).values({ partyType: "indicador", indicatorId: ind.id, closingId: c.id, ruleId, pct: String(l.pct), base: l.base, baseAmount: String(l.baseAmount), netResult: String(Math.round((gross - Number(c.taxes) - Number(c.expenses)) * 100) / 100), amount: String(l.amount) } as any).onConflictDoNothing().returning();
    if (!ins.length) continue;
    const total = Number(c.commissionsTotal ?? 0) + l.amount;
    await db.update(closings).set({ indicatorId: c.indicatorId ?? ind.id, commissionsTotal: String(Math.round(total * 100) / 100), resultAfterCommissions: String(Math.round((operatingMargin - total) * 100) / 100) }).where(eq(closings.id, c.id));
    created++;
  }
  return { created };
}

export class ReverseError extends Error {}
/**
 * Estorno de fechamento: nada é apagado. O fechamento fica marcado, sai do faturamento e das contas do painel,
 * e as comissões ainda não pagas são canceladas. Comissão já paga fica como está e é informada para acerto.
 */
export async function reverseClosing(id: number, reason: string, actor: string) {
  return db.transaction(async (tx) => {
    const [c] = await tx.select().from(closings).where(eq(closings.id, id)).limit(1);
    if (!c) throw new ReverseError("Fechamento não encontrado.");
    if (c.reversedAt) throw new ReverseError("Este fechamento já foi estornado.");
    await tx.update(closings).set({ reversedAt: new Date(), reversedBy: actor, reverseReason: reason }).where(eq(closings.id, id));
    const cancelled = await tx.update(commissions).set({ status: "cancelado" }).where(and(eq(commissions.closingId, id), eq(commissions.status, "a_pagar"))).returning({ id: commissions.id });
    const paid = await tx.select({ id: commissions.id, amount: commissions.amount }).from(commissions).where(and(eq(commissions.closingId, id), eq(commissions.status, "pago")));
    return { closing: c, cancelled: cancelled.length, paid: paid.map((p) => ({ id: p.id, amount: Number(p.amount) })) };
  });
}

/**
 * Muda a etapa de uma demanda: mesma regra no painel e no servidor MCP.
 * Registra auditoria, avisa integrações, atualiza a Base CRM e diz se "Fechado" ainda não tem fechamento lançado.
 */
export async function moveDemandStage(where: { id: number } | { protocol: string }, stage: string, actor: string) {
  const cond = "id" in where ? eq(demands.id, where.id) : eq(demands.protocol, where.protocol.toUpperCase());
  const [d] = await db.update(demands).set({ stage, updatedAt: new Date() }).where(cond).returning();
  if (!d) return null;
  const { audit } = await import("./trpc");
  const { emitEvent } = await import("./integrations/notify");
  const { syncDemand } = await import("./crm/sync");
  await audit(actor, "demand.stage", "demand", d.id, { stage });
  emitEvent("demand.stage_changed", { protocol: d.protocol, stage });
  void syncDemand(d.id);
  let needsClosing = false;
  if (stage === "fechado") {
    const [c] = await db.select({ n: sql<number>`count(*)::int` }).from(closings).where(and(eq(closings.demandId, d.id), sql`${closings.reversedAt} is null`));
    needsClosing = (c?.n ?? 0) === 0;
  }
  return { demand: d, needsClosing };
}

export async function stageCounts() {
  return db.select({ stage: demands.stage, n: sql<number>`count(*)::int` }).from(demands).groupBy(demands.stage);
}
export { and };
