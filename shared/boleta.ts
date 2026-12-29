/**
 * Boletador de câmbio (cenário BRL FIXED), calculado pelo motor único de câmbio.
 * Função pura. Lança Error com mensagem em português para a tela exibir.
 */
import { foreignFromFixedBrl, fxCalc, rateWithSpread } from "./fxengine";

export interface BoletaInput {
  type: "Entrada" | "Saída";
  currency: string;
  amount: number; // valor fixo em BRL
  priceMode: "spread" | "client";
  rate?: number; // taxa de cobertura / banco
  spread?: number; // % (0..99.99)
  clientRate?: number;
  bank: string;
  fixedIof: number; // %
  quoteIof: number; // %
  ir: "0" | "15" | "25";
  tariffMode?: "Isenta" | "Manual em BRL" | "Tarifa cadastrada" | "Regra da planilha";
  tariff?: number;
  ptax?: number;
  /** PTAX de D-2 da moeda, buscada pelo servidor; exigida quando há IR */
  irPtaxD2?: number | null;
}

export interface BoletaResult {
  entry: number | null;
  exit: number | null;
  conversion: number;
  foreign: number;
  gross: number;
  iof: number;
  ir: number;
  fee: number;
  total: number;
  difference: number;
  incoming: boolean;
  /** só com IR: taxa usada na base do IR e a PTAX de D-2 comparada */
  irRate?: number;
  irPtaxD2?: number;
}

/** Tarifa cadastrada da instituição (partners.config.cambio): em reais e/ou em moeda estrangeira. */
export interface InstitutionFee { feeBrl?: number; feeForeign?: number }

/** "Regra da planilha" é o nome antigo de "Tarifa cadastrada" e continua aceito. */
const isRegistered = (m?: string) => m === "Tarifa cadastrada" || m === "Regra da planilha";

/** Boletador no cenário BRL fixo. A conta é feita pelo motor único; a tarifa vem do cadastro da instituição, não do código. */
export function calcBoleta(b: BoletaInput, inst?: InstitutionFee | null): BoletaResult {
  const incoming = b.type === "Entrada";
  if (!b.amount || b.amount <= 0) throw new Error("Informe o valor fixo em reais.");
  let entry: number | null = null, exit: number | null = null, conversion: number;
  if (b.priceMode === "client") {
    if (!b.clientRate || b.clientRate <= 0) throw new Error("Informe uma taxa do cliente positiva.");
    conversion = b.clientRate;
  } else {
    if (!b.rate || b.rate <= 0) throw new Error("Informe a taxa do banco.");
    const sp = b.spread ?? 0;
    if (sp < 0 || sp > 99.99) throw new Error("Confira o spread de 0% a 99,99%.");
    entry = rateWithSpread("entrada", b.rate, sp);
    exit = rateWithSpread("saida", b.rate, sp);
    conversion = incoming ? entry : exit;
  }
  if (!(conversion > 0)) throw new Error("Confira a taxa de conversão calculada.");

  let fee = 0;
  if (b.tariffMode === "Manual em BRL") fee = b.tariff ?? 0;
  else if (isRegistered(b.tariffMode)) {
    if (!inst || (!inst.feeBrl && !inst.feeForeign)) throw new Error("Esta instituição não tem tarifa cadastrada. Escolha Isenta ou informe a tarifa em reais.");
    const feeRate = b.currency === "USD" ? conversion : b.ptax ?? 0;
    if (inst.feeForeign && !feeRate) throw new Error("Informe a PTAX USD D-1 para converter a tarifa.");
    fee = (inst.feeBrl ?? 0) + (inst.feeForeign ?? 0) * (feeRate || 0);
  }
  const foreign = foreignFromFixedBrl(b.amount, fee, b.fixedIof, conversion);
  const irPct = incoming ? 0 : Number(b.ir); // IR só existe na saída
  const q = fxCalc({ direction: incoming ? "entrada" : "saida", amountForeign: foreign, rate: conversion, iofPct: b.quoteIof, irPct, irPtaxD2: b.irPtaxD2, feesBrl: fee, settlementDays: 0 });
  return { entry, exit, conversion, foreign, gross: q.gross, iof: q.iof, ir: q.ir, fee: q.fees, total: q.finalCost, difference: q.finalCost - b.amount, incoming, irRate: q.irRate, irPtaxD2: q.irPtaxD2 };
}
