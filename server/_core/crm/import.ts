import { sql, eq, and, inArray } from "drizzle-orm";
import { db } from "../../db";
import { crmRecords, crmDatasets, crmImports } from "../../schema";
import { parseCrm, type CrmRecordInput } from "../../../shared/crmimport";
import { isProtected } from "../../../shared/crmsync";
import { planMerge, identity, rowsToData, autoMap, specOf, type SheetKind, type MergePlan, type SheetError } from "../../../shared/crmsheet";

export type Mode = "merge" | "replace";
type Tx = Pick<typeof db, "select" | "insert" | "update" | "delete">;

type Row = { id: number; ref: string; data: Record<string, any>; source: string; manualKeys: string[]; clientId?: number | null; partnerId?: number | null };
async function existingOf(tx: Tx, kind: string) {
  return (await tx.select({ id: crmRecords.id, ref: crmRecords.ref, data: crmRecords.data, source: crmRecords.source, manualKeys: crmRecords.manualKeys, clientId: crmRecords.clientId, partnerId: crmRecords.partnerId }).from(crmRecords).where(eq(crmRecords.kind, kind)).orderBy(crmRecords.id)) as Row[];
}
/**
 * Substituir tudo: apaga só o que veio puro da planilha. O que veio do site, foi criado pela equipe
 * ou teve campo digitado no sistema fica, e a planilha nova é mesclada sobre ele.
 */
/** Registro ligado ao cadastro único (cliente ou parceiro) nunca sai na substituição: o vínculo e o histórico ficam. */
const keep = (r: Row) => isProtected(r) || r.clientId != null || r.partnerId != null;
async function replaceKind(tx: Tx, kind: string, existing: Row[]) {
  const drop = existing.filter((r) => !keep(r)).map((r) => r.id);
  for (let i = 0; i < drop.length; i += 1000) await tx.delete(crmRecords).where(and(eq(crmRecords.kind, kind), inArray(crmRecords.id, drop.slice(i, i + 1000))));
  return { kept: existing.filter(keep), removed: drop.length };
}
async function applyPlan(tx: Tx, plan: MergePlan) {
  for (let i = 0; i < plan.insert.length; i += 500) await tx.insert(crmRecords).values(plan.insert.slice(i, i + 500));
  for (const u of plan.update) await tx.update(crmRecords).set({ data: u.data, name: u.name, updatedAt: new Date(), updatedBy: "planilha" }).where(eq(crmRecords.id, u.id));
}
const counts = (p: MergePlan) => ({ novos: p.insert.length, atualizados: p.update.length, iguais: p.unchanged });

/**
 * Importa o HTML/JSON do CRM de origem.
 * merge (padrão): acha cada registro pela identidade, atualiza campos preenchidos e insere os novos. Não apaga nada.
 * replace: substitui por inteiro os tipos presentes no arquivo.
 * Os conjuntos (metas, financeiro, cabeçalhos) são sempre trocados pela versão do arquivo.
 */
export async function importCrm(input: string, actor: string, mode: Mode = "merge") {
  const parsed = parseCrm(input);
  const kinds = Object.keys(parsed.counts);
  const result: Record<string, { novos: number; atualizados: number; iguais: number }> = {};
  await db.transaction(async (tx) => {
    for (const k of kinds) {
      const incoming = parsed.records.filter((r) => r.kind === k);
      if (mode === "replace") {
        const { kept } = await replaceKind(tx, k, await existingOf(tx, k));
        const plan = planMergeRecords(k, kept, incoming);
        await applyPlan(tx, plan); result[k] = counts(plan);
      } else {
        const plan = planMergeRecords(k, await existingOf(tx, k), incoming);
        await applyPlan(tx, plan); result[k] = counts(plan);
      }
    }
    for (const [key, payload] of Object.entries(parsed.datasets)) {
      await tx.insert(crmDatasets).values({ key, payload, source: parsed.source }).onConflictDoUpdate({ target: crmDatasets.key, set: { payload, source: parsed.source, importedAt: new Date() } });
    }
    await tx.insert(crmImports).values({ actor, source: `${parsed.source} (${mode === "merge" ? "mesclar" : "substituir"})`, counts: parsed.counts });
  });
  return { source: parsed.source, mode, counts: parsed.counts, result };
}

function planMergeRecords(kind: string, existing: Row[], incoming: CrmRecordInput[]): MergePlan {
  return planMerge(kind, existing, incoming.map((r) => r.data), incoming.map((r) => ({ ref: r.ref, line: r.line })));
}

/* ---------------- planilha (.xlsx) ---------------- */
export async function readWorkbook(buf: Buffer): Promise<unknown[][]> {
  const { readSheet } = await import("read-excel-file/node");
  const rows = (await readSheet(buf)) as unknown[][];
  if (!rows.length) throw new Error("Planilha vazia.");
  if (rows.length > 20001) throw new Error("Planilha com mais de 20 mil linhas. Divida o arquivo.");
  return rows;
}

export function sheetHeaders(rows: unknown[][], kind: SheetKind) {
  const headers = rows[0].map((h) => (h == null ? "" : String(h).trim()));
  return { headers, mapping: autoMap(kind, headers), sample: rows.slice(1, 6).map((r) => headers.map((_, i) => (r[i] instanceof Date ? (r[i] as Date).toISOString().slice(0, 10) : r[i] ?? null))), total: rows.length - 1 };
}

/** Simula ou grava. Com dryRun nada muda no banco. */
export async function importSheet(rows: unknown[][], kind: SheetKind, mapping: Record<string, number>, mode: Mode, dryRun: boolean, actor: string, fileName: string) {
  const spec = specOf(kind); if (!spec) throw new Error("Tipo inválido.");
  const missing = spec.fields.filter((f) => f.required && !(mapping[f.key] >= 0)).map((f) => f.label);
  if (missing.length) throw new Error(`Mapeie as colunas obrigatórias: ${missing.join(", ")}.`);
  const { data, errors } = rowsToData(kind, rows.slice(1), mapping);
  const run = async (tx: Tx) => {
    const existing = await existingOf(tx, kind);
    if (mode === "replace") {
      const kept = existing.filter(keep);
      return { plan: planMerge(kind, kept, data), removed: existing.length - kept.length };
    }
    return { plan: planMerge(kind, existing, data), removed: 0 };
  };
  const summary = (plan: MergePlan, removed: number) => ({ novos: plan.insert.length, atualizados: plan.update.length, iguais: plan.unchanged, removidos: removed, comErro: errors.length });
  const errSample: SheetError[] = errors.slice(0, 20);
  if (dryRun) { const { plan, removed } = await run(db); return { dryRun: true, ...summary(plan, removed), errors: errSample }; }
  if (errors.length && errors.length === rows.length - 1) throw new Error("Nenhuma linha válida. Confira o mapeamento das colunas.");
  let out!: ReturnType<typeof summary>;
  await db.transaction(async (tx) => {
    const { plan, removed } = await run(tx);
    if (mode === "replace") await replaceKind(tx, kind, await existingOf(tx, kind));
    await applyPlan(tx, plan);
    out = summary(plan, removed);
    await tx.insert(crmImports).values({ actor, source: `${fileName} (${spec.label}, ${mode === "merge" ? "mesclar" : "substituir"})`, counts: { [kind]: plan.insert.length + plan.update.length } });
  });
  return { dryRun: false, ...out, errors: errSample };
}
