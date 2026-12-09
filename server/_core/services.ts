import crypto from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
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
export async function registerClosing(input: typeof closings.$inferInsert) {
  const [c] = await db.insert(closings).values(input).returning();
  let commission = null;
  const indicatorId = c.indicatorId ?? (c.demandId ? (await db.select().from(demands).where(eq(demands.id, c.demandId)).limit(1))[0]?.indicatorId : null);
  if (indicatorId) {
    const [ind] = await db.select().from(indicators).where(eq(indicators.id, indicatorId)).limit(1);
    if (ind && ind.status === "ativo") {
      const calc = commissionFor({ gross: Number(c.gross), taxes: Number(c.taxes), expenses: Number(c.expenses) }, Number(ind.commissionPct));
      [commission] = await db.insert(commissions).values({ indicatorId: ind.id, closingId: c.id, pct: ind.commissionPct, netResult: String(calc.net), amount: String(calc.amount) }).onConflictDoNothing().returning();
    }
  }
  return { closing: c, commission };
}

export async function stageCounts() {
  return db.select({ stage: demands.stage, n: sql<number>`count(*)::int` }).from(demands).groupBy(demands.stage);
}
export { and };
