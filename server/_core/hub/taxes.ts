/** Alíquotas de IOF e IR por finalidade, editadas pela equipe. Fonte única para consulta automática, proposta e Boletador. */
import { and, eq, sql } from "drizzle-orm";
import { db } from "../../db";
import { fxBankTaxRates, fxTaxRates, partners } from "../../schema";
import { getPtaxD2, ptaxSide } from "../integrations/ptax";
import { audit } from "../trpc";
import type { Direction, IrPct, TaxRate } from "../../../shared/fxengine";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Alíquota da finalidade: a da instituição, se ela tiver uma ativa; senão, a da tabela geral. */
export async function taxFor(purpose: string | null | undefined, direction: Direction, tx: Tx | typeof db = db, partnerId?: number | null): Promise<TaxRate | null> {
  if (!purpose) return null;
  if (partnerId != null) {
    const [b] = await tx.select().from(fxBankTaxRates).where(and(eq(fxBankTaxRates.partnerId, partnerId), sql`lower(trim(${fxBankTaxRates.purpose})) = lower(trim(${purpose}))`, eq(fxBankTaxRates.direction, direction), eq(fxBankTaxRates.active, true))).limit(1);
    if (b) return { iofPct: Number(b.iofPct), irPct: b.irPct as IrPct };
  }
  const [r] = await tx.select().from(fxTaxRates).where(and(sql`lower(trim(${fxTaxRates.purpose})) = lower(trim(${purpose}))`, eq(fxTaxRates.direction, direction), eq(fxTaxRates.active, true))).limit(1);
  return r ? { iofPct: Number(r.iofPct), irPct: r.irPct as IrPct } : null;
}

/** Alíquota pronta para a conta: com IR, leva junto a PTAX de D-2 do sentido (null se o Banco Central não respondeu). */
export async function taxWithPtax(purpose: string | null | undefined, direction: Direction, currency: string, partnerId?: number | null): Promise<TaxRate | null> {
  const t = await taxFor(purpose, direction, db, partnerId);
  return t && t.irPct > 0 ? { ...t, irPtaxD2: ptaxSide(await getPtaxD2(currency), direction) } : t;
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

export const listBankTaxRates = () => db.select({ t: fxBankTaxRates, institution: partners.name }).from(fxBankTaxRates).innerJoin(partners, eq(partners.id, fxBankTaxRates.partnerId)).orderBy(partners.name, fxBankTaxRates.purpose, fxBankTaxRates.direction);

/** Grava (ou cria) a alíquota de uma instituição, com antes e depois na auditoria. */
export async function saveBankTaxRate(inp: TaxRateInput & { partnerId: number }, actor: string) {
  const [p] = await db.select().from(partners).where(eq(partners.id, inp.partnerId)).limit(1);
  if (!p || (p.config as any)?.house === true || !(p.roles ?? []).includes("instituicao")) throw new Error("Escolha a instituição financeira.");
  const where = and(eq(fxBankTaxRates.partnerId, inp.partnerId), eq(fxBankTaxRates.purpose, inp.purpose), eq(fxBankTaxRates.direction, inp.direction));
  const [old] = await db.select().from(fxBankTaxRates).where(where).limit(1);
  const vals = { iofPct: String(inp.iofPct), irPct: inp.irPct, note: inp.note ?? null, active: inp.active, updatedBy: actor, updatedAt: new Date() };
  const [row] = await db.insert(fxBankTaxRates).values({ partnerId: inp.partnerId, purpose: inp.purpose, direction: inp.direction, ...vals })
    .onConflictDoUpdate({ target: [fxBankTaxRates.partnerId, fxBankTaxRates.purpose, fxBankTaxRates.direction], set: vals }).returning();
  await audit(actor, old ? "fx_bank_tax_rate.update" : "fx_bank_tax_rate.create", "fx_bank_tax_rate", row.id, {
    institution: p.name, purpose: inp.purpose, direction: inp.direction,
    before: old ? { iofPct: Number(old.iofPct), irPct: old.irPct, active: old.active, note: old.note } : null,
    after: { iofPct: inp.iofPct, irPct: inp.irPct, active: inp.active, note: inp.note ?? null },
  });
  return row;
}
