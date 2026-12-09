import { sql } from "drizzle-orm";
import { db } from "../../db";
import { crmRecords, crmDatasets, crmImports } from "../../schema";
import { parseCrm } from "../../../shared/crmimport";

/**
 * Grava a base do CRM. Substitui por inteiro os tipos presentes no arquivo (idempotente), numa única transação.
 * Tipos que o arquivo não traz ficam como estão.
 */
export async function importCrm(input: string, actor: string) {
  const parsed = parseCrm(input);
  const kinds = Object.keys(parsed.counts);
  await db.transaction(async (tx) => {
    for (const k of kinds) await tx.delete(crmRecords).where(sql`${crmRecords.kind} = ${k}`);
    for (let i = 0; i < parsed.records.length; i += 500) await tx.insert(crmRecords).values(parsed.records.slice(i, i + 500));
    for (const [key, payload] of Object.entries(parsed.datasets)) {
      await tx.insert(crmDatasets).values({ key, payload, source: parsed.source }).onConflictDoUpdate({ target: crmDatasets.key, set: { payload, source: parsed.source, importedAt: new Date() } });
    }
    await tx.insert(crmImports).values({ actor, source: parsed.source, counts: parsed.counts });
  });
  return { source: parsed.source, counts: parsed.counts };
}
