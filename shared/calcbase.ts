/**
 * Base de cálculo da Propósito: torna editáveis, na tela "Base de cálculo", os percentuais que o site já usa.
 * Regra pura, sem I/O. Pedido de 28/12/2026: a conta do site continua a mesma; só passa a ser editável.
 * Campo vazio nunca trava nem muda a conta: vale o valor de hoje (ex.: spread padrão de 1%, PTAX do dia).
 * A repartição (fatias e parceiros) é só informação guardada no fechamento quando a base está completa.
 *
 * Conta:
 *   lucro da casa  = spread × % da instituição × (1 − imposto da casa)
 *   base           = lucro da casa × (1 − desconto-base)
 *   fatia 1, fatia 2 = base × %; a fatia 2 se divide entre sócios pela partilha
 *   comissão do parceiro = base × % do parceiro × (1 − retenção)
 * O custo do cliente (IOF, IR, tarifas) não passa por aqui: segue no motor único (fxengine.ts).
 */

export const PTAX_REFERENCES = ["dia", "d1"] as const;
export type PtaxReference = (typeof PTAX_REFERENCES)[number];
export const PTAX_REFERENCE_LABEL: Record<PtaxReference, string> = {
  dia: "PTAX mais recente do dia (como hoje)",
  d1: "PTAX de fechamento do dia útil anterior (D-1)",
};
/** Valores que o site usa hoje. Viram o valor inicial da tela e valem enquanto o campo estiver vazio. */
export const CURRENT_DEFAULTS = { defaultSpreadPct: 1, ptaxReference: "dia" as PtaxReference } as const;
/** Spread padrão efetivo: o da base ou, vazio, o de hoje. */
export const effectiveDefaultSpread = (b: Pick<CalcBase, "defaultSpreadPct">) => (b.defaultSpreadPct ?? CURRENT_DEFAULTS.defaultSpreadPct);

export interface InstitutionBase { bankSharePct: number | null; feeBrl: number | null }
export interface PartnerBase { commissionPct: number | null; retentionPct: number | null }
export interface Share { label: string; pct: number }

export interface CalcBase {
  /** spread sobre a PTAX usado na simulação automática quando a instituição não tem spread próprio cadastrado, em % */
  defaultSpreadPct: number | null;
  /** imposto sobre a receita da casa, em % */
  houseTaxPct: number | null;
  /** desconto antes das fatias, em % */
  baseDiscountPct: number | null;
  slice1Label: string;
  slice1Pct: number | null;
  slice2Label: string;
  slice2Pct: number | null;
  /** partilha da fatia 2 entre sócios; soma 100 */
  slice2Shares: Share[];
  /** por instituição (id do cadastro de instituições e parceiros) */
  institutions: Record<string, InstitutionBase>;
  /** por parceiro comercial (id do mesmo cadastro) */
  partners: Record<string, PartnerBase>;
  /** referência de PTAX da consulta de câmbio. A do dia é a de hoje; D-1 é opção. */
  ptaxReference: PtaxReference;
}

export const EMPTY_BASE: CalcBase = {
  defaultSpreadPct: null, houseTaxPct: null, baseDiscountPct: null,
  slice1Label: "Fatia 1", slice1Pct: null, slice2Label: "Fatia 2", slice2Pct: null, slice2Shares: [],
  institutions: {}, partners: {}, ptaxReference: CURRENT_DEFAULTS.ptaxReference,
};

const pct = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const label = (v: unknown, fallback: string) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 60) : fallback);

/** Lê o que está gravado, descartando lixo. Não completa percentual nenhum. */
export function normalizeBase(v: unknown): CalcBase {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, any>;
  const inst: Record<string, InstitutionBase> = {};
  for (const [k, x] of Object.entries(o.institutions ?? {})) if (/^\d+$/.test(k)) inst[k] = { bankSharePct: pct((x as any)?.bankSharePct), feeBrl: pct((x as any)?.feeBrl) };
  const part: Record<string, PartnerBase> = {};
  for (const [k, x] of Object.entries(o.partners ?? {})) if (/^\d+$/.test(k)) part[k] = { commissionPct: pct((x as any)?.commissionPct), retentionPct: pct((x as any)?.retentionPct) };
  const shares = Array.isArray(o.slice2Shares) ? o.slice2Shares.map((s: any) => ({ label: label(s?.label, ""), pct: pct(s?.pct) })).filter((s: any) => s.label && s.pct != null) as Share[] : [];
  return {
    defaultSpreadPct: pct(o.defaultSpreadPct),
    houseTaxPct: pct(o.houseTaxPct), baseDiscountPct: pct(o.baseDiscountPct),
    slice1Label: label(o.slice1Label, EMPTY_BASE.slice1Label), slice1Pct: pct(o.slice1Pct),
    slice2Label: label(o.slice2Label, EMPTY_BASE.slice2Label), slice2Pct: pct(o.slice2Pct), slice2Shares: shares.slice(0, 10),
    institutions: inst, partners: part,
    ptaxReference: (PTAX_REFERENCES as readonly string[]).includes(o.ptaxReference) ? o.ptaxReference : CURRENT_DEFAULTS.ptaxReference,
  };
}

const inRange = (n: number | null) => n == null || (n >= 0 && n <= 100);

/** Erro de digitação antes de gravar (faixas e somas). Campo vazio é permitido: só bloqueia na hora da conta. */
export function baseError(b: CalcBase): string | null {
  if (b.defaultSpreadPct != null && !(b.defaultSpreadPct >= 0 && b.defaultSpreadPct <= 99.99)) return "Spread padrão: use um percentual de 0 a 99,99.";
  const named: [string, number | null][] = [["Imposto da casa", b.houseTaxPct], ["Desconto-base", b.baseDiscountPct], [b.slice1Label, b.slice1Pct], [b.slice2Label, b.slice2Pct]];
  for (const [n, v] of named) if (!inRange(v)) return `${n}: use um percentual de 0 a 100.`;
  for (const [id, i] of Object.entries(b.institutions)) {
    if (!inRange(i.bankSharePct)) return `Instituição ${id}: o % sobre o spread vai de 0 a 100.`;
    if (i.feeBrl != null && i.feeBrl < 0) return `Instituição ${id}: a tarifa não pode ser negativa.`;
  }
  for (const [id, p] of Object.entries(b.partners)) if (!inRange(p.commissionPct) || !inRange(p.retentionPct)) return `Parceiro ${id}: comissão e retenção vão de 0 a 100.`;
  if ((b.slice1Pct ?? 0) + (b.slice2Pct ?? 0) > 100) return "As duas fatias somam mais de 100% da base.";
  for (const s of b.slice2Shares) if (!(s.pct > 0 && s.pct <= 100)) return `Partilha "${s.label}": use um percentual acima de 0 e até 100.`;
  if (b.slice2Shares.length) {
    const sum = b.slice2Shares.reduce((a, s) => a + s.pct, 0);
    if (Math.abs(sum - 100) > 0.01) return `A partilha da ${b.slice2Label.toLowerCase()} soma ${String(Math.round(sum * 100) / 100).replace(".", ",")}%, não 100%.`;
  }
  return null;
}

/** O que falta preencher para repartir uma operação desta instituição (e deste parceiro, se houver). */
export function missingFor(b: CalcBase, ctx: { institutionId: number | null; partnerId?: number | null; institutionName?: string; partnerName?: string }): string[] {
  const out: string[] = [];
  const inst = ctx.institutionId != null ? b.institutions[String(ctx.institutionId)] : undefined;
  if (ctx.institutionId == null) out.push("instituição da operação");
  else if (inst?.bankSharePct == null) out.push(`% sobre o spread de ${ctx.institutionName ?? `instituição ${ctx.institutionId}`}`);
  if (b.houseTaxPct == null) out.push("imposto da casa");
  if (b.baseDiscountPct == null) out.push("desconto-base");
  if (b.slice1Pct == null) out.push(b.slice1Label.toLowerCase());
  if (b.slice2Pct == null) out.push(b.slice2Label.toLowerCase());
  if (!b.slice2Shares.length) out.push(`partilha da ${b.slice2Label.toLowerCase()} entre sócios`);
  if (ctx.partnerId != null) {
    const p = b.partners[String(ctx.partnerId)];
    const n = ctx.partnerName ?? `parceiro ${ctx.partnerId}`;
    if (p?.commissionPct == null) out.push(`% de comissão de ${n}`);
    if (p?.retentionPct == null) out.push(`retenção de ${n}`);
  }
  return out;
}

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export interface SplitInput {
  /** spread da operação em reais: (taxa ao cliente − taxa da instituição) × volume */
  spread: number;
  institutionId: number | null;
  institutionName?: string;
  partnerId?: number | null;
  partnerName?: string;
  /** versão da base usada, para o registro */
  baseVersion?: number | null;
}

export interface SplitResult {
  ok: true;
  spread: number;
  bankShare: number;
  houseTax: number;
  houseProfit: number;
  baseDiscount: number;
  base: number;
  slice1: { label: string; pct: number; amount: number };
  slice2: { label: string; pct: number; amount: number; shares: { label: string; pct: number; amount: number }[] };
  partner: { id: number; name: string | null; pct: number; retentionPct: number; gross: number; retention: number; net: number } | null;
  /** base menos as fatias e a comissão bruta do parceiro (destino ainda a confirmar com a gestão) */
  remainder: number;
  /** percentuais usados, congelados para o registro da operação */
  used: { baseVersion: number | null; bankSharePct: number; houseTaxPct: number; baseDiscountPct: number; slice1Pct: number; slice2Pct: number; slice2Shares: Share[]; partnerPct: number | null; partnerRetentionPct: number | null };
}
export type SplitOutcome = SplitResult | { ok: false; error: string; missing: string[] };

/** Reparte o spread de uma operação. Com campo obrigatório vazio, não calcula e diz o que falta. */
export function calcSplit(b: CalcBase, i: SplitInput): SplitOutcome {
  if (!Number.isFinite(i.spread)) return { ok: false, error: "Spread da operação inválido.", missing: [] };
  const bad = baseError(b);
  if (bad) return { ok: false, error: `Base de cálculo com erro: ${bad}`, missing: [] };
  const missing = missingFor(b, i);
  if (missing.length) return { ok: false, error: `Base de cálculo incompleta. Falta preencher: ${missing.join(", ")}.`, missing };
  const inst = b.institutions[String(i.institutionId)];
  const bankSharePct = inst.bankSharePct!, houseTaxPct = b.houseTaxPct!, baseDiscountPct = b.baseDiscountPct!, s1 = b.slice1Pct!, s2 = b.slice2Pct!;
  const bankShare = round2(i.spread * (bankSharePct / 100));
  const houseTax = round2(bankShare * (houseTaxPct / 100));
  const houseProfit = round2(bankShare - houseTax);
  const baseDiscount = round2(houseProfit * (baseDiscountPct / 100));
  const base = round2(houseProfit - baseDiscount);
  const slice1 = round2(base * (s1 / 100));
  const slice2 = round2(base * (s2 / 100));
  // partilha: o último sócio leva a sobra de centavos, para a soma fechar com a fatia
  const shares = b.slice2Shares.map((s) => ({ label: s.label, pct: s.pct, amount: round2(slice2 * (s.pct / 100)) }));
  if (shares.length) shares[shares.length - 1].amount = round2(slice2 - shares.slice(0, -1).reduce((a, s) => a + s.amount, 0));
  let partner: SplitResult["partner"] = null;
  if (i.partnerId != null) {
    const p = b.partners[String(i.partnerId)];
    const gross = round2(base * (p.commissionPct! / 100));
    const retention = round2(gross * (p.retentionPct! / 100));
    partner = { id: i.partnerId, name: i.partnerName ?? null, pct: p.commissionPct!, retentionPct: p.retentionPct!, gross, retention, net: round2(gross - retention) };
  }
  return {
    ok: true, spread: round2(i.spread), bankShare, houseTax, houseProfit, baseDiscount, base,
    slice1: { label: b.slice1Label, pct: s1, amount: slice1 },
    slice2: { label: b.slice2Label, pct: s2, amount: slice2, shares },
    partner,
    remainder: round2(base - slice1 - slice2 - (partner?.gross ?? 0)),
    used: { baseVersion: i.baseVersion ?? null, bankSharePct, houseTaxPct, baseDiscountPct, slice1Pct: s1, slice2Pct: s2, slice2Shares: b.slice2Shares.map((s) => ({ ...s })), partnerPct: partner?.pct ?? null, partnerRetentionPct: partner?.retentionPct ?? null },
  };
}

/** Diferenças campo a campo, para o histórico (quem, quando, valor anterior e novo). */
export interface BaseChange { field: string; before: unknown; after: unknown }
export function diffBase(before: CalcBase, after: CalcBase): BaseChange[] {
  const out: BaseChange[] = [];
  const cmp = (field: string, a: unknown, b: unknown) => { if (JSON.stringify(a ?? null) !== JSON.stringify(b ?? null)) out.push({ field, before: a ?? null, after: b ?? null }); };
  for (const k of ["defaultSpreadPct", "houseTaxPct", "baseDiscountPct", "slice1Label", "slice1Pct", "slice2Label", "slice2Pct", "slice2Shares", "ptaxReference"] as const) cmp(k, before[k], after[k]);
  for (const id of new Set([...Object.keys(before.institutions), ...Object.keys(after.institutions)])) {
    cmp(`institutions.${id}.bankSharePct`, before.institutions[id]?.bankSharePct, after.institutions[id]?.bankSharePct);
    cmp(`institutions.${id}.feeBrl`, before.institutions[id]?.feeBrl, after.institutions[id]?.feeBrl);
  }
  for (const id of new Set([...Object.keys(before.partners), ...Object.keys(after.partners)])) {
    cmp(`partners.${id}.commissionPct`, before.partners[id]?.commissionPct, after.partners[id]?.commissionPct);
    cmp(`partners.${id}.retentionPct`, before.partners[id]?.retentionPct, after.partners[id]?.retentionPct);
  }
  return out;
}
