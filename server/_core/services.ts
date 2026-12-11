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
  const rank: Record<string, number> = { pendente: 0, recusado: 1, recebido: 2, conferido: 3 };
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
        sql`${closings.inquiryId} is null`, sql`${closings.closedAt} > ${since}`)).orderBy(desc(closings.id)).limit(1);
      if (dup) throw new DuplicateClosingError(dup.id, Math.max(0, Math.round((Date.now() - new Date(dup.closedAt).getTime()) / 60_000)));
    }
    const [c] = await tx.insert(closings).values({ ...input, revenue: String(gross), directCosts: String(expenses), operatingMargin: String(operatingMargin), createdBy: actor }).returning();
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

export async function stageCounts() {
  return db.select({ stage: demands.stage, n: sql<number>`count(*)::int` }).from(demands).groupBy(demands.stage);
}
export { and };
