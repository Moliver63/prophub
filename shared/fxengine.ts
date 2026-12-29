/**
 * Motor único de câmbio. Toda conta de câmbio do sistema passa por aqui:
 * oferta automática (fx.ts), proposta lançada pela equipe, proposta manual, Boletador e fechamento.
 *
 * Regras:
 * - IOF sempre em percentual. As alíquotas vêm da tabela por finalidade (fx_tax_rates), editada pela equipe.
 *   Este arquivo não contém nenhuma alíquota.
 * - IR em 0, 15 ou 25%. O "gross-up" (IR sobre o valor bruto dividido por 1 − alíquota) é a fórmula da planilha de câmbio.
 * - Valores em reais arredondados a centavos.
 */
export type Direction = "saida" | "entrada";
export type IrPct = 0 | 15 | 25;
export const IR_OPTIONS: readonly IrPct[] = [0, 15, 25];

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Fator do IR sobre o valor bruto, com gross-up: alíquota ÷ (1 − alíquota). */
export const irFactor = (irPct: number) => (irPct > 0 ? irPct / 100 / (1 - irPct / 100) : 0);

/**
 * Taxa que converte a base do IR (definição da operação, 29/12/2026): a maior entre a taxa final do cliente, já com spread,
 * e a PTAX de venda de D-2 (dois dias úteis para trás). Vale só para o IR: valor convertido e IOF seguem a taxa do cliente.
 */
export const irBaseRate = (clientRate: number, ptaxD2: number) => Math.max(clientRate, ptaxD2);
export const NO_IR_INBOUND = "Não existe IR em operação de entrada (recebimento). IR só na saída.";
export const IR_PTAX_MISSING = "PTAX de D-2 indisponível no Banco Central. Sem ela o IR não pode ser calculado. Tente de novo em instantes.";

/** Alíquotas de uma finalidade, como vêm da tabela. irPtaxD2: PTAX de venda de D-2, exigida quando há IR. */
export interface TaxRate { iofPct: number; irPct: IrPct; irPtaxD2?: number | null }

export interface FxCalcInput {
  direction: Direction;
  amountForeign: number;
  /** taxa aplicada ao cliente, em R$ por unidade */
  rate: number;
  iofPct: number;
  irPct: number;
  /** PTAX de D-2 (dois dias úteis para trás). Obrigatória quando irPct > 0. */
  irPtaxD2?: number | null;
  /** tarifas cobradas do cliente, em reais */
  feesBrl: number;
  /** tarifas em moeda estrangeira cobradas do cliente, convertidas pela taxa aplicada */
  feesForeign?: number;
  /** PTAX ou referência; sem referência, usa a própria taxa */
  referenceRate?: number | null;
  settlementDays: number;
  /** SHA: o destinatário arca com a tarifa do banco intermediário */
  intermediaryFeeForeign?: number;
}

/** Cotação vista pelo cliente. Mesma forma em todas as origens. */
export interface FxQuote {
  referenceRate: number;
  rate: number;
  spreadPct: number;
  gross: number;
  iof: number;
  ir: number;
  fees: number;
  finalCost: number; // saída: total pago em BRL; entrada: BRL líquido recebido
  effectiveRate: number;
  vsReferencePct: number;
  recipientReceives: number;
  settlementDays: number;
  iofPct: number;
  irPct: number;
  /** só com IR: taxa usada na base do IR e a PTAX de D-2 comparada */
  irRate?: number;
  irPtaxD2?: number;
}

export function calcError(i: Partial<FxCalcInput>): string | null {
  if (!(Number(i.amountForeign) > 0)) return "Informe um valor maior que zero.";
  if (!(Number(i.rate) > 0)) return "Informe a taxa de câmbio.";
  if (i.iofPct == null || !Number.isFinite(i.iofPct) || i.iofPct < 0 || i.iofPct >= 100) return "Informe o IOF em percentual, de 0 a 99,99%.";
  if (i.irPct == null || !IR_OPTIONS.includes(i.irPct as IrPct)) return "O IR precisa ser 0, 15 ou 25%.";
  if (i.direction === "entrada" && i.irPct > 0) return NO_IR_INBOUND;
  if (i.feesBrl == null || !Number.isFinite(i.feesBrl) || i.feesBrl < 0) return "Informe as tarifas em reais (0 se não houver).";
  if (i.feesForeign != null && (!Number.isFinite(i.feesForeign) || i.feesForeign < 0)) return "Confira a tarifa em moeda estrangeira.";
  if (i.settlementDays == null || !Number.isInteger(i.settlementDays) || i.settlementDays < 0 || i.settlementDays > 10) return "O prazo de liquidação vai de D+0 a D+10.";
  return null;
}

/** Cálculo único: valor convertido, IOF, IR, tarifas, total e custo efetivo. */
export function fxCalc(i: FxCalcInput): FxQuote {
  const err = calcError(i); if (err) throw new Error(err);
  const out = i.direction === "saida";
  const gross = round2(i.amountForeign * i.rate);
  const iof = round2(gross * (i.iofPct / 100));
  const d2 = Number(i.irPtaxD2);
  if (i.irPct > 0 && !(d2 > 0)) throw new Error(IR_PTAX_MISSING);
  const irRate = i.irPct > 0 ? irBaseRate(i.rate, d2) : i.rate;
  const ir = round2(round2(i.amountForeign * irRate) * irFactor(i.irPct));
  const fees = round2(i.feesBrl + (i.feesForeign ?? 0) * i.rate);
  const finalCost = round2(out ? gross + iof + ir + fees : gross - iof - fees);
  const ref = i.referenceRate && i.referenceRate > 0 ? i.referenceRate : i.rate;
  const effectiveRate = finalCost / i.amountForeign;
  return {
    referenceRate: ref, rate: i.rate,
    spreadPct: ((i.rate - ref) / ref) * 100 * (out ? 1 : -1),
    gross, iof, ir, fees, finalCost, effectiveRate,
    vsReferencePct: ((effectiveRate - ref) / ref) * 100 * (out ? 1 : -1),
    recipientReceives: out ? i.amountForeign - (i.intermediaryFeeForeign ?? 0) : i.amountForeign,
    settlementDays: i.settlementDays, iofPct: i.iofPct, irPct: i.irPct, ...(i.irPct > 0 ? { irRate, irPtaxD2: d2 } : {}),
  };
}

/** Taxa ao cliente a partir de uma referência e de um spread em %. */
export const rateWithSpread = (direction: Direction, reference: number, spreadPct: number) =>
  direction === "saida" ? reference * (1 + spreadPct / 100) : reference * (1 - spreadPct / 100);

/** Converte um IOF informado em reais (ex.: resposta de API de parceiro) para percentual sobre o bruto. */
export const iofPctFromAmount = (iofBrl: number, gross: number) => (gross > 0 ? (iofBrl / gross) * 100 : 0);

/* ---------- resultado da Propósito ---------- */

export interface EconomicsInput {
  direction: Direction;
  amountForeign: number;
  clientRate: number;
  /** taxa de custo da instituição de origem */
  costRate: number;
  /** tarifas que a instituição cobra da Propósito */
  institutionFeesBrl: number;
  /** tarifas cobradas do cliente (repassadas) */
  passedFeesBrl: number;
  /** outros custos diretos da operação, informados na liquidação */
  otherDirectCostsBrl?: number;
  /** % do spread que o banco repassa à Propósito (Base de cálculo, por instituição). Vazio: não cadastrado, a receita mostra o spread inteiro. */
  bankSharePct?: number | null;
}

export interface Economics {
  /** spread total da operação, antes do repasse do banco */
  spreadTotal: number;
  /** % do spread repassado pelo banco; null quando não cadastrado */
  bankSharePct: number | null;
  /** receita de spread = spread total × % repassado pelo banco */
  spreadRevenue: number;
  passedFees: number;
  /** receita = spread + tarifas repassadas */
  revenue: number;
  institutionFees: number;
  otherDirectCosts: number;
  /** custos diretos = tarifas da instituição + outros custos diretos */
  directCosts: number;
  /** margem bruta = receita − tarifas da instituição */
  grossMargin: number;
  /** margem operacional = receita − custos diretos, antes das comissões */
  operatingMargin: number;
}

/**
 * Resultado da Propósito numa operação. IOF e IR são tributos repassados ao governo e não entram na receita.
 * Saída: o cliente paga taxa maior que o custo; entrada: o cliente recebe taxa menor que o custo.
 */
export function fxEconomics(e: EconomicsInput): Economics {
  if (!(e.amountForeign > 0) || !(e.clientRate > 0) || !(e.costRate > 0)) throw new Error("Valor, taxa ao cliente e taxa de custo precisam ser maiores que zero.");
  if (e.institutionFeesBrl < 0 || e.passedFeesBrl < 0 || (e.otherDirectCostsBrl ?? 0) < 0) throw new Error("Tarifas e custos não podem ser negativos.");
  const out = e.direction === "saida";
  if (e.bankSharePct != null && !(e.bankSharePct >= 0 && e.bankSharePct <= 100)) throw new Error("O percentual do spread repassado pelo banco vai de 0 a 100.");
  const spreadTotal = round2((out ? e.clientRate - e.costRate : e.costRate - e.clientRate) * e.amountForeign);
  const bankSharePct = e.bankSharePct ?? null;
  // spread negativo é prejuízo da operação: não há repasse que o reduza
  const spreadRevenue = bankSharePct == null || spreadTotal < 0 ? spreadTotal : round2(spreadTotal * (bankSharePct / 100));
  const passedFees = round2(e.passedFeesBrl);
  const revenue = round2(spreadRevenue + passedFees);
  const institutionFees = round2(e.institutionFeesBrl);
  const otherDirectCosts = round2(e.otherDirectCostsBrl ?? 0);
  const directCosts = round2(institutionFees + otherDirectCosts);
  return { spreadTotal, bankSharePct, spreadRevenue, passedFees, revenue, institutionFees, otherDirectCosts, directCosts, grossMargin: round2(revenue - institutionFees), operatingMargin: round2(revenue - directCosts) };
}

/* ---------- Boletador (cenário BRL fixo) ---------- */

/** Quantidade em moeda que cabe num valor fixo em reais, descontada a tarifa e o IOF embutido. */
export function foreignFromFixedBrl(amountBrl: number, feeBrl: number, fixedIofPct: number, rate: number) {
  if (!(amountBrl > 0)) throw new Error("Informe o valor fixo em reais.");
  if (feeBrl >= amountBrl) throw new Error("A tarifa deve ser menor que o valor fixo em reais.");
  if (!(rate > 0)) throw new Error("Confira a taxa de conversão calculada.");
  return (amountBrl - feeBrl) / (1 + fixedIofPct / 100) / rate;
}
