/** Comissão do Indicador: percentual sobre o resultado líquido (bruto, menos impostos, menos despesas). */
export interface Net { gross: number; taxes: number; expenses: number }
export const netResult = (n: Net) => Math.round((n.gross - n.taxes - n.expenses) * 100) / 100;
export function commissionFor(n: Net, pct: number) {
  if (pct < 0 || pct > 100) throw new Error("Percentual inválido.");
  const net = netResult(n);
  return { net, amount: net > 0 ? Math.round(net * (pct / 100) * 100) / 100 : 0 };
}

/* ---------- regras por parceiro e por produto ---------- */

/** margem_operacional: padrão dos contratos novos (margem operacional antes das comissões).
 *  resultado_liquido: contratos anteriores (bruto − impostos − despesas do fechamento). */
export type CommissionBase = "margem_operacional" | "resultado_liquido";
export const COMMISSION_BASE_LABEL: Record<CommissionBase, string> = {
  margem_operacional: "Margem operacional antes das comissões",
  resultado_liquido: "Resultado líquido (regra dos contratos anteriores)",
};
export const DEFAULT_BASE: CommissionBase = "margem_operacional";

export type PartyType = "indicador" | "parceiro";
export interface Party { partyType: PartyType; partyId: number }
export interface RuleLike { id: number; partyType: string; indicatorId: number | null; partnerId: number | null; product: string; pct: number; base: string; active: boolean }
export interface ClosingFigures { gross: number; taxes: number; expenses: number; operatingMargin?: number | null }
export interface CommissionLine { partyType: PartyType; partyId: number; ruleId: number; base: CommissionBase; baseAmount: number; pct: number; amount: number }

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const normProduct = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();

/** Regra que vale para a parte e o produto: a do produto vence a geral ("*"). Inativas são ignoradas. */
export function pickRule<R extends RuleLike>(rules: R[], party: Party, product: string): R | null {
  const mine = rules.filter((r) => r.active && r.partyType === party.partyType && (party.partyType === "indicador" ? r.indicatorId === party.partyId : r.partnerId === party.partyId));
  const p = normProduct(product);
  return mine.find((r) => normProduct(r.product) === p) ?? mine.find((r) => r.product === "*") ?? null;
}

/** Valor da base. A margem operacional é sempre a de antes de qualquer comissão (as comissões não se descontam umas das outras). */
export function baseAmount(base: string, f: ClosingFigures): number {
  if (base === "resultado_liquido") return netResult(f);
  if (base === "margem_operacional") {
    if (f.operatingMargin == null) throw new Error("Fechamento sem margem operacional: não dá para calcular comissão sobre margem.");
    return r2(f.operatingMargin);
  }
  throw new Error(`Base de comissão desconhecida: ${base}`);
}

/** Comissões de todas as partes de um fechamento. Base negativa ou zero gera comissão zero. */
export function computeCommissions<R extends RuleLike>(parties: Party[], rules: R[], product: string, f: ClosingFigures): { lines: CommissionLine[]; missing: Party[]; total: number } {
  const lines: CommissionLine[] = []; const missing: Party[] = [];
  for (const party of parties) {
    const rule = pickRule(rules, party, product);
    if (!rule) { missing.push(party); continue; }
    if (rule.pct < 0 || rule.pct > 100) throw new Error("Percentual de comissão inválido.");
    const b = baseAmount(rule.base, f);
    lines.push({ ...party, ruleId: rule.id, base: rule.base as CommissionBase, baseAmount: b, pct: rule.pct, amount: b > 0 ? r2(b * (rule.pct / 100)) : 0 });
  }
  return { lines, missing, total: r2(lines.reduce((s, l) => s + l.amount, 0)) };
}
