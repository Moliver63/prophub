/** Regras de comissão por parceiro ou indicador e por produto. Toda mudança fica na auditoria com antes e depois. */
import { and, eq, sql } from "drizzle-orm";
import { db } from "../../db";
import { commissionRules, indicators, partners } from "../../schema";
import { audit } from "../trpc";
import { DEFAULT_BASE, pickRule, type CommissionBase, type PartyType } from "../../../shared/commission";
import { pricingFromPartner } from "./connectors";

export async function listRules() {
  const rows = await db.select({ r: commissionRules, ind: indicators.legalName, part: partners.name }).from(commissionRules)
    .leftJoin(indicators, eq(indicators.id, commissionRules.indicatorId)).leftJoin(partners, eq(partners.id, commissionRules.partnerId))
    .orderBy(commissionRules.partyType, commissionRules.id);
  return rows.map(({ r, ind, part }) => ({ ...r, pct: Number(r.pct), partyName: r.partyType === "indicador" ? ind : part }));
}

export interface RuleInput { id?: number; partyType: PartyType; partyId: number; product: string; pct: number; base: CommissionBase; contractRef?: string | null; active: boolean }

export async function saveRule(inp: RuleInput, actor: string) {
  if (!(inp.pct >= 0 && inp.pct <= 100)) throw new Error("Percentual entre 0 e 100.");
  const product = inp.product.trim() || "*";
  const party = inp.partyType === "indicador" ? { indicatorId: inp.partyId, partnerId: null } : { indicatorId: null, partnerId: inp.partyId };
  const [old] = inp.id ? await db.select().from(commissionRules).where(eq(commissionRules.id, inp.id)).limit(1) : [];
  // uma regra ativa por parte e produto: evita dúvida sobre qual vale
  if (inp.active) {
    const dup = await db.select({ id: commissionRules.id }).from(commissionRules).where(and(
      eq(commissionRules.partyType, inp.partyType), sql`lower(${commissionRules.product}) = lower(${product})`, eq(commissionRules.active, true),
      inp.partyType === "indicador" ? eq(commissionRules.indicatorId, inp.partyId) : eq(commissionRules.partnerId, inp.partyId),
    ));
    if (dup.some((d) => d.id !== inp.id)) throw new Error("Já existe uma regra ativa para esta parte e este produto. Edite a regra existente ou desative-a.");
  }
  const vals = { partyType: inp.partyType, ...party, product, pct: String(inp.pct), base: inp.base, contractRef: inp.contractRef ?? null, active: inp.active, updatedBy: actor, updatedAt: new Date() };
  const [row] = old
    ? await db.update(commissionRules).set(vals).where(eq(commissionRules.id, old.id)).returning()
    : await db.insert(commissionRules).values({ ...vals, createdBy: actor }).returning();
  await audit(actor, old ? "commission_rule.update" : "commission_rule.create", "commission_rule", row.id, {
    before: old ? { partyType: old.partyType, indicatorId: old.indicatorId, partnerId: old.partnerId, product: old.product, pct: Number(old.pct), base: old.base, active: old.active, contractRef: old.contractRef } : null,
    after: { partyType: inp.partyType, ...party, product, pct: inp.pct, base: inp.base, active: inp.active, contractRef: inp.contractRef ?? null },
  });
  return row;
}

/** Regra que vale para um indicador num produto, ou null. */
export async function indicatorRule(indicatorId: number, product: string) {
  const rules = (await db.select().from(commissionRules).where(eq(commissionRules.indicatorId, indicatorId))).map((r) => ({ ...r, pct: Number(r.pct) }));
  return pickRule(rules, { partyType: "indicador", partyId: indicatorId }, product);
}

/**
 * Aprovação de indicador. Se ele não tem regra, cria a regra padrão de contrato novo (margem operacional).
 * Se já tem a regra geral, só muda o percentual e mantém a base do contrato dele.
 */
export async function syncIndicatorRule(indicatorId: number, pct: number, actor: string) {
  const [general] = await db.select().from(commissionRules).where(and(eq(commissionRules.indicatorId, indicatorId), eq(commissionRules.product, "*"))).limit(1);
  if (general) {
    if (Number(general.pct) !== pct) await saveRule({ id: general.id, partyType: "indicador", partyId: indicatorId, product: "*", pct, base: general.base as CommissionBase, contractRef: general.contractRef, active: general.active }, actor);
    return;
  }
  await saveRule({ partyType: "indicador", partyId: indicatorId, product: "*", pct, base: DEFAULT_BASE, contractRef: "Aprovação do indicador", active: true }, actor);
}

/** Tarifa cadastrada da instituição, pelo nome usado no Boletador. */
export async function institutionFeeByName(name: string) {
  const [p] = await db.select().from(partners).where(sql`lower(trim(${partners.name})) = lower(trim(${name}))`).limit(1);
  if (!p) return null;
  const c = pricingFromPartner(p as any);
  return { feeBrl: c.feeBrl ?? 0, feeForeign: c.feeForeign ?? 0 };
}
