import { eq, inArray, sql } from "drizzle-orm";
import { db } from "../db";
import { appSettings, crmRecords } from "../schema";
import { MODULES, normalizeSettings, type ModuleSettings, type Usage } from "../../shared/modules";

const KEY = "modules";
const TTL = 30_000;
let cache: { at: number; value: ModuleSettings } | null = null;

/** Configuração do painel de manutenção, com cache curto (vale para uma instância; com várias, o atraso máximo é o TTL). */
export async function getModuleSettings(): Promise<ModuleSettings> {
  if (cache && Date.now() - cache.at < TTL) return cache.value;
  try {
    const [row] = await db.select().from(appSettings).where(eq(appSettings.key, KEY)).limit(1);
    cache = { at: Date.now(), value: normalizeSettings(row?.value) };
  } catch {
    // Banco fora do ar ou migração ainda não aplicada: tudo ligado, nunca derruba o site.
    cache = { at: Date.now(), value: normalizeSettings(null) };
  }
  return cache.value;
}

export async function saveModuleSettings(value: ModuleSettings, by: string) {
  const clean = normalizeSettings(value);
  await db.insert(appSettings).values({ key: KEY, value: clean, updatedBy: by, updatedAt: new Date() })
    .onConflictDoUpdate({ target: appSettings.key, set: { value: clean, updatedBy: by, updatedAt: new Date() } });
  cache = { at: Date.now(), value: clean };
  return clean;
}

/** Tabelas que podem ser contadas (lista fechada: o nome nunca vem de fora). */
const TABLES: Record<string, { name: string; date: string }> = {
  commission_rules: { name: "commission_rules", date: "created_at" },
  demands: { name: "demands", date: "created_at" },
  indicators: { name: "indicators", date: "created_at" },
  inquiries: { name: "inquiries", date: "created_at" },
  closings: { name: "closings", date: "closed_at" },
  partners: { name: "partners", date: "created_at" },
  outbox: { name: "outbox", date: "created_at" },
  api_keys: { name: "api_keys", date: "created_at" },
  inbox_messages: { name: "inbox_messages", date: "created_at" },
};

/** Quantos registros cada aba tem e a data do último, para decidir o que ocultar. */
export async function moduleUsage(): Promise<Record<string, Usage>> {
  const out: Record<string, Usage> = {};
  const tableUse: Record<string, Usage> = {};
  for (const [k, t] of Object.entries(TABLES)) {
    try {
      const r = await db.execute(sql.raw(`select count(*)::int as n, max(${t.date}) as last from ${t.name}`));
      const row = ((r as any).rows ?? r)[0] ?? {};
      tableUse[k] = { count: Number(row.n ?? 0), last: row.last ? new Date(row.last).toISOString() : null };
    } catch { tableUse[k] = { count: 0, last: null }; }
  }
  const kinds = [...new Set(MODULES.flatMap((m) => m.usage?.crmKinds ?? []))];
  const kindUse: Record<string, Usage> = {};
  try {
    const rows = await db.select({ kind: crmRecords.kind, n: sql<number>`count(*)::int`, last: sql<string | null>`max(${crmRecords.createdAt})` })
      .from(crmRecords).where(inArray(crmRecords.kind, kinds)).groupBy(crmRecords.kind);
    for (const r of rows) kindUse[r.kind] = { count: Number(r.n), last: r.last ? new Date(r.last).toISOString() : null };
  } catch { /* sem Base CRM */ }
  for (const m of MODULES) {
    if (m.usage?.table) out[m.key] = tableUse[m.usage.table] ?? { count: 0, last: null };
    else if (m.usage?.crmKinds) {
      const parts = m.usage.crmKinds.map((k) => kindUse[k]).filter(Boolean) as Usage[];
      out[m.key] = { count: parts.reduce((a, b) => a + b.count, 0), last: parts.map((p) => p.last).filter(Boolean).sort().pop() ?? null };
    }
  }
  return out;
}
