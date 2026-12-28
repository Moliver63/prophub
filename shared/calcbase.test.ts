import test from "node:test";
import assert from "node:assert/strict";
import { EMPTY_BASE, baseError, calcSplit, diffBase, missingFor, normalizeBase, type CalcBase } from "./calcbase";

// Operação de exemplo, anônima, com percentuais de teste (não são condições reais): spread de R$ 1.000,00.
const filled: CalcBase = normalizeBase({
  houseTaxPct: 5, baseDiscountPct: 20, slice1Label: "Fatia 1", slice1Pct: 40, slice2Label: "Fatia 2", slice2Pct: 25,
  slice2Shares: [{ label: "Sócio A", pct: 66.67 }, { label: "Sócio B", pct: 33.33 }],
  institutions: { "1": { bankSharePct: 60, feeBrl: 0 }, "2": { bankSharePct: 40, feeBrl: null } },
  partners: { "9": { commissionPct: 10, retentionPct: 15 } },
});

test("lucro da casa = spread × % da instituição × (1 − imposto)", () => {
  const a = calcSplit(filled, { spread: 1000, institutionId: 1 });
  const b = calcSplit(filled, { spread: 1000, institutionId: 2 });
  assert.ok(a.ok && b.ok);
  assert.equal(a.bankShare, 600);
  assert.equal(a.houseTax, 30);
  assert.equal(a.houseProfit, 570); // 1000 × 0,60 × 0,95
  assert.equal(b.houseProfit, 380); // 1000 × 0,40 × 0,95
});

test("base, fatias, partilha e comissão do parceiro seguem a ordem da conta", () => {
  const r = calcSplit(filled, { spread: 1000, institutionId: 1, partnerId: 9, partnerName: "Parceiro X", baseVersion: 3 });
  assert.ok(r.ok);
  assert.equal(r.base, 456); // 570 × 0,80
  assert.equal(r.slice1.amount, 182.4);
  assert.equal(r.slice2.amount, 114);
  assert.equal(Math.round((r.slice2.shares[0].amount + r.slice2.shares[1].amount) * 100) / 100, 114);
  assert.deepEqual(r.partner, { id: 9, name: "Parceiro X", pct: 10, retentionPct: 15, gross: 45.6, retention: 6.84, net: 38.76 });
  assert.equal(r.remainder, 114); // 456 − 182,40 − 114 − 45,60
  assert.equal(r.used.baseVersion, 3);
  assert.equal(r.used.bankSharePct, 60);
});

test("campo obrigatório vazio bloqueia a conta e diz o que falta, sem valor padrão", () => {
  const r = calcSplit(EMPTY_BASE, { spread: 1000, institutionId: 1, institutionName: "Banco X" });
  assert.equal(r.ok, false);
  assert.ok(!r.ok && r.missing.includes("% sobre o spread de Banco X"));
  assert.ok(!r.ok && r.missing.includes("imposto da casa"));
  const semParceiro = calcSplit(filled, { spread: 1000, institutionId: 1, partnerId: 77, partnerName: "Parceiro Y" });
  assert.ok(!semParceiro.ok && semParceiro.error.includes("% de comissão de Parceiro Y"));
  const semInst = calcSplit(filled, { spread: 1000, institutionId: 5 });
  assert.equal(semInst.ok, false);
  assert.deepEqual(missingFor(filled, { institutionId: 1 }), []);
});

test("imposto zero é valor preenchido, não vazio", () => {
  const b = normalizeBase({ ...filled, houseTaxPct: 0 });
  const r = calcSplit(b, { spread: 100, institutionId: 1 });
  assert.ok(r.ok && r.houseProfit === 60);
});

test("faixas e somas são conferidas antes de gravar", () => {
  assert.equal(baseError(filled), null);
  assert.match(baseError(normalizeBase({ ...filled, houseTaxPct: 120 }))!, /0 a 100/);
  assert.match(baseError(normalizeBase({ ...filled, slice1Pct: 80, slice2Pct: 30 }))!, /mais de 100/);
  assert.match(baseError(normalizeBase({ ...filled, slice2Shares: [{ label: "A", pct: 50 }] }))!, /não 100%/);
});

test("normalizeBase descarta lixo e mantém D-1 como referência padrão", () => {
  const b = normalizeBase({ institutions: { xyz: { bankSharePct: 1 }, "4": { bankSharePct: "x" } }, ptaxReference: "outra" });
  assert.deepEqual(Object.keys(b.institutions), ["4"]);
  assert.equal(b.institutions["4"].bankSharePct, null);
  assert.equal(b.ptaxReference, "d1");
  assert.equal(b.houseTaxPct, null);
});

test("histórico registra valor anterior e novo campo a campo", () => {
  const after = normalizeBase({ ...filled, houseTaxPct: 6, institutions: { ...filled.institutions, "2": { bankSharePct: 55, feeBrl: null } } });
  const d = diffBase(filled, after);
  assert.deepEqual(d, [{ field: "houseTaxPct", before: 5, after: 6 }, { field: "institutions.2.bankSharePct", before: 40, after: 55 }]);
});

test("spread vazio no cadastro da instituição não vira 1%: a simulação é recusada", async () => {
  const { priceFx } = await import("./fx");
  const p = { feeBrl: 0, feeForeign: 0, settlementDays: 1, validityMinutes: 15 } as any;
  assert.throws(() => priceFx({ direction: "saida", currency: "USD", amountForeign: 1000 }, { buy: 5, sell: 5 }, p, { iofPct: 0.38, irPct: 0 }), /Spread da instituição não cadastrado/);
  const ok = priceFx({ direction: "saida", currency: "USD", amountForeign: 1000 }, { buy: 5, sell: 5 }, { ...p, spreadPct: 0 }, { iofPct: 0, irPct: 0 });
  assert.equal(ok.rate, 5);
});
