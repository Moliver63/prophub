/** Alíquotas de IOF e IR por finalidade, editadas pela equipe. Fonte única para consulta automática, proposta e Boletador. */
import { and, eq, sql } from "drizzle-orm";
import { db } from "../../db";
import { fxTaxRates } from "../../schema";
import { audit } from "../trpc";
import type { Direction, IrPct, TaxRate } from "../../../shared/fxengine";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export async function taxFor(purpose: string | null | undefined, direction: Direction, tx: Tx | typeof db = db): Promise<TaxRate | null> {
  if (!purpose) return null;
  const [r] = await tx.select().from(fxTaxRates).where(and(sql`lower(trim(${fxTaxRates.purpose})) = lower(trim(${purpose}))`, eq(fxTaxRates.direction, direction), eq(fxTaxRates.active, true))).limit(1);
  return r ? { iofPct: Number(r.iofPct), irPct: r.irPct as IrPct } : null;
}

export const listTaxRates = () => db.select().from(fxTaxRates).orderBy(fxTaxRates.purpose, fxTaxRates.direction);

export interface TaxRateInput { purpose: string; direction: Direction; iofPct: number; irPct: IrPct; note?: string | null; active: boolean }

/** Grava (ou cria) a alíquota. A auditoria guarda o valor anterior e o novo, com o responsável. */
export async function saveTaxRate(inp: TaxRateInput, actor: string) {
  const [old] = await db.select().from(fxTaxRates).where(and(eq(fxTaxRates.purpose, inp.purpose), eq(fxTaxRates.direction, inp.direction))).limit(1);
  const vals = { iofPct: String(inp.iofPct), irPct: inp.irPct, note: inp.note ?? null, active: inp.active, updatedBy: actor, updatedAt: new Date() };
  const [row] = old
    ? await db.update(fxTaxRates).set(vals).where(eq(fxTaxRates.id, old.id)).returning()
    : await db.insert(fxTaxRates).values({ purpose: inp.purpose, direction: inp.direction, ...vals }).returning();
  await audit(actor, old ? "fx_tax_rate.update" : "fx_tax_rate.create", "fx_tax_rate", row.id, {
    purpose: inp.purpose, direction: inp.direction,
    before: old ? { iofPct: Number(old.iofPct), irPct: old.irPct, active: old.active, note: old.note } : null,
    after: { iofPct: inp.iofPct, irPct: inp.irPct, active: inp.active, note: inp.note ?? null },
  });
  return row;
}
