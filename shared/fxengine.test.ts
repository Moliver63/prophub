import { test } from "node:test";
import assert from "node:assert/strict";
import { calcError, fxCalc, fxEconomics, foreignFromFixedBrl, iofPctFromAmount, irFactor, rateWithSpread } from "./fxengine";
import { priceFx } from "./fx";
import { calcBoleta } from "./boleta";
import { proposalQuote } from "./fxmanual";

// alíquotas fictícias de teste
const T = { iofPct: 1.1, irPct: 15 as const, irPtaxD2: 5.1 };

test("IR por gross-up: 15% vira fator 15/85 e 25% vira 25/75", () => {
  assert.ok(Math.abs(irFactor(15) - 15 / 85) < 1e-12);
  assert.ok(Math.abs(irFactor(25) - 25 / 75) < 1e-12);
  assert.equal(irFactor(0), 0);
});

test("valores arredondados ao centavo e custo efetivo coerente", () => {
  const q = fxCalc({ direction: "saida", amountForeign: 1234.56, rate: 5.4321, iofPct: 1.1, irPct: 15, irPtaxD2: 5.4, feesBrl: 10, settlementDays: 1 });
  for (const k of ["gross", "iof", "ir", "fees", "finalCost"] as const) assert.equal(Math.round(q[k] * 100) / 100, q[k]);
  assert.equal(q.finalCost, Math.round((q.gross + q.iof + q.ir + q.fees) * 100) / 100);
  assert.ok(Math.abs(q.effectiveRate - q.finalCost / 1234.56) < 1e-9);
});

test("entrada desconta tributos e tarifas", () => {
  const q = fxCalc({ direction: "entrada", amountForeign: 1000, rate: 5, iofPct: 1, irPct: 0, feesBrl: 20, settlementDays: 0 });
  assert.equal(q.finalCost, 5000 - 50 - 20);
});

test("validações comuns", () => {
  assert.match(calcError({ amountForeign: 0, rate: 5, iofPct: 0, irPct: 0, feesBrl: 0, settlementDays: 0 })!, /valor/i);
  assert.match(calcError({ amountForeign: 1, rate: 5, iofPct: 100, irPct: 0, feesBrl: 0, settlementDays: 0 })!, /IOF/);
  assert.match(calcError({ amountForeign: 1, rate: 5, iofPct: 1, irPct: 7 as any, feesBrl: 0, settlementDays: 0 })!, /IR/);
  assert.match(calcError({ amountForeign: 1, rate: 5, iofPct: 1, irPct: 0, feesBrl: 0, settlementDays: 11 })!, /D\+|prazo/i);
});

test("os quatro caminhos usam o mesmo motor: mesmo dado, mesmo total", () => {
  const amount = 10000, rate = 5.2, fees = 30;
  const engine = fxCalc({ direction: "saida", amountForeign: amount, rate, iofPct: T.iofPct, irPct: T.irPct, irPtaxD2: T.irPtaxD2, feesBrl: fees, settlementDays: 1 });
  // consulta automática (spread 0 sobre a referência = mesma taxa)
  const auto = priceFx({ direction: "saida", currency: "USD", amountForeign: amount }, { buy: rate, sell: rate }, { spreadPct: 0, feeBrl: fees, feeForeign: 0, settlementDays: 1, validityMinutes: 15 }, T);
  assert.equal(auto.finalCost, engine.finalCost);
  // proposta da equipe
  const manual = proposalQuote({ direction: "saida", amountForeign: amount, clientRate: rate, iofPct: T.iofPct, irPct: T.irPct, irPtaxD2: T.irPtaxD2, institutionFeesBrl: 0, passedFeesBrl: fees, settlementDays: 1 });
  assert.equal(manual.finalCost, engine.finalCost);
  // Boletador (BRL fixo, regra da planilha: o IR não entra na conta inversa, então comparamos sem IR)
  const noIr = fxCalc({ direction: "saida", amountForeign: amount, rate, iofPct: T.iofPct, irPct: 0, feesBrl: fees, settlementDays: 0 });
  const b = calcBoleta({ type: "Saída", currency: "USD", amount: noIr.finalCost, priceMode: "client", clientRate: rate, bank: "X", fixedIof: T.iofPct, quoteIof: T.iofPct, ir: "0", tariffMode: "Manual em BRL", tariff: fees });
  assert.ok(Math.abs(b.foreign - amount) < 0.01);
  assert.ok(Math.abs(b.total - noIr.finalCost) < 0.05);
});

test("spread e conversões auxiliares", () => {
  assert.ok(Math.abs(rateWithSpread("saida", 5, 1) - 5.05) < 1e-12);
  assert.ok(Math.abs(rateWithSpread("entrada", 5, 1) - 4.95) < 1e-12);
  assert.ok(Math.abs(iofPctFromAmount(19, 5000) - 0.38) < 1e-12);
  const f = foreignFromFixedBrl(10000, 0, 0, 5);
  assert.ok(Math.abs(f - 2000) < 1e-9);
});

test("economia: receita, margens e custos diretos", () => {
  const e = fxEconomics({ direction: "saida", amountForeign: 10000, clientRate: 5.25, costRate: 5.2, institutionFeesBrl: 80, passedFeesBrl: 50, otherDirectCostsBrl: 20 });
  assert.equal(e.spreadRevenue, 500);
  assert.equal(e.revenue, 550);
  assert.equal(e.grossMargin, 470);
  assert.equal(e.directCosts, 100);
  assert.equal(e.operatingMargin, 450);
  // recebimento: a Propósito ganha comprando abaixo do custo de venda da instituição
  const r = fxEconomics({ direction: "entrada", amountForeign: 10000, clientRate: 5.15, costRate: 5.2, institutionFeesBrl: 0, passedFeesBrl: 0 });
  assert.equal(r.spreadRevenue, 500);
  assert.throws(() => fxEconomics({ direction: "saida", amountForeign: 1, clientRate: 5, costRate: 0, institutionFeesBrl: 0, passedFeesBrl: 0 }));
});

test("Boletador: tarifa cadastrada vem da instituição, sem tabela no código", () => {
  const args = { type: "Saída" as const, currency: "USD", amount: 100000, priceMode: "client" as const, clientRate: 5, bank: "QUALQUER", fixedIof: 1, quoteIof: 1, ir: "0" as const, tariffMode: "Tarifa cadastrada" as const };
  assert.throws(() => calcBoleta(args, null), /tarifa cadastrada/);
  const r = calcBoleta(args, { feeBrl: 0, feeForeign: 25 });
  assert.equal(r.fee, 125);
});

test("IR: base na maior entre a taxa final do cliente e a PTAX de venda D-2; IOF e valor convertido não mudam", () => {
  const base = { direction: "saida" as const, amountForeign: 10000, iofPct: 1, irPct: 15, feesBrl: 0, settlementDays: 1 };
  const a = fxCalc({ ...base, rate: 5.5, irPtaxD2: 5.4 }); // (a) taxa do cliente maior
  assert.deepEqual([a.irRate, a.gross, a.iof, a.ir, a.finalCost], [5.5, 55000, 550, 9705.88, 65255.88]);
  const b = fxCalc({ ...base, rate: 5.5, irPtaxD2: 5.6 }); // (b) PTAX D-2 maior
  assert.deepEqual([b.irRate, b.gross, b.iof, b.ir, b.finalCost], [5.6, 55000, 550, 9882.35, 65432.35]);
  assert.throws(() => fxCalc({ ...base, rate: 5.5 }), /D-2/);
  assert.equal(fxCalc({ ...base, rate: 5.5, irPct: 0 }).irRate, undefined);
});

test("saída soma IOF e IR; entrada desconta só o IOF e não aceita IR", () => {
  const base = { amountForeign: 10000, rate: 5.5, iofPct: 1, feesBrl: 0, settlementDays: 1 };
  assert.equal(fxCalc({ ...base, direction: "saida", irPct: 15, irPtaxD2: 5.4 }).finalCost, 55000 + 550 + 9705.88);
  const inn = fxCalc({ ...base, direction: "entrada", irPct: 0 });
  assert.deepEqual([inn.ir, inn.finalCost], [0, 55000 - 550]);
  assert.throws(() => fxCalc({ ...base, direction: "entrada", irPct: 15, irPtaxD2: 5.4 }), /Não existe IR/);
});

test("receita de spread = spread total × % repassado pelo banco; sem % mostra o spread inteiro; prejuízo não encolhe", () => {
  const base = { direction: "saida" as const, amountForeign: 10000, clientRate: 5.5, costRate: 5.4, institutionFeesBrl: 0, passedFeesBrl: 0 };
  assert.deepEqual([70, 50, null].map((bankSharePct) => fxEconomics({ ...base, bankSharePct }).spreadRevenue), [700, 500, 1000]);
  assert.equal(fxEconomics({ ...base, costRate: 5.6, bankSharePct: 50 }).spreadRevenue, -1000);
});
