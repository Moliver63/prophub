/** Alíquotas de IOF e IR por finalidade, editadas pela equipe. Fonte única para consulta automática, proposta e Boletador. */
import { and, eq, sql } from "drizzle-orm";
import { db } from "../../db";
import { fxTaxRates } from "../../schema";
import { getPtaxD2 } from "../integrations/ptax";
import { audit } from "../trpc";
import { NO_IR_INBOUND, type Direction, type IrPct, type TaxRate } from "../../../shared/fxengine";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Alíquota da finalidade no sentido. IR só existe na saída (remessa): na entrada volta sempre 0. */
export async function taxFor(purpose: string | null | undefined, direction: Direction, tx: Tx | typeof db = db): Promise<TaxRate | null> {
  if (!purpose) return null;
  const [r] = await tx.select().from(fxTaxRates).where(and(sql`lower(trim(${fxTaxRates.purpose})) = lower(trim(${purpose}))`, eq(fxTaxRates.direction, direction), eq(fxTaxRates.active, true))).limit(1);
  return r ? { iofPct: Number(r.iofPct), irPct: (direction === "saida" ? r.irPct : 0) as IrPct } : null;
}

/** Alíquota pronta para a conta: com IR, leva junto a PTAX de venda de D-2 (null se o Banco Central não respondeu). */
export async function taxWithPtax(purpose: string | null | undefined, direction: Direction, currency: string): Promise<TaxRate | null> {
  const t = await taxFor(purpose, direction);
  return t && t.irPct > 0 ? { ...t, irPtaxD2: (await getPtaxD2(currency))?.sell ?? null } : t;
}

export const listTaxRates = () => db.select().from(fxTaxRates).orderBy(fxTaxRates.purpose, fxTaxRates.direction);

export interface TaxRateInput { purpose: string; direction: Direction; iofPct: number; irPct: IrPct; note?: string | null; active: boolean }

/** Grava (ou cria) a alíquota. A auditoria guarda o valor anterior e o novo, com o responsável. */
export async function saveTaxRate(inp: TaxRateInput, actor: string) {
  if (inp.direction === "entrada" && inp.irPct > 0) throw new Error(NO_IR_INBOUND);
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
