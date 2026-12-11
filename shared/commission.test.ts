import { test } from "node:test";
import assert from "node:assert/strict";
import { baseAmount, computeCommissions, pickRule, DEFAULT_BASE, type RuleLike } from "./commission";

const rule = (o: Partial<RuleLike>): RuleLike => ({ id: 1, partyType: "parceiro", indicatorId: null, partnerId: 7, product: "*", pct: 10, base: "margem_operacional", active: true, ...o });
const figs = { gross: 1000, taxes: 100, expenses: 300, operatingMargin: 700 };

test("padrão de contrato novo é a margem operacional", () => assert.equal(DEFAULT_BASE, "margem_operacional"));

test("regra de produto tem prioridade sobre a geral, sem diferenciar acento", () => {
  const rules = [rule({ id: 1, product: "*", pct: 10 }), rule({ id: 2, product: "Câmbio", pct: 20 })];
  assert.equal(pickRule(rules, { partyType: "parceiro", partyId: 7 }, "cambio")!.id, 2);
  assert.equal(pickRule(rules, { partyType: "parceiro", partyId: 7 }, "Crédito")!.id, 1);
  assert.equal(pickRule(rules, { partyType: "parceiro", partyId: 8 }, "cambio"), null);
  assert.equal(pickRule([rule({ active: false })], { partyType: "parceiro", partyId: 7 }, "cambio"), null);
});

test("contrato antigo continua sobre o resultado líquido", () => {
  assert.equal(baseAmount("resultado_liquido", figs), 600);
  assert.equal(baseAmount("margem_operacional", figs), 700);
  assert.throws(() => baseAmount("margem_operacional", { ...figs, operatingMargin: null }));
});

test("duas comissões sobre a mesma margem, sem cascata", () => {
  const rules = [rule({ id: 1, partyType: "parceiro", partnerId: 7, pct: 10 }), rule({ id: 2, partyType: "indicador", partnerId: null, indicatorId: 3, pct: 20 })];
  const r = computeCommissions([{ partyType: "parceiro", partyId: 7 }, { partyType: "indicador", partyId: 3 }], rules, "Câmbio", figs);
  assert.deepEqual(r.lines.map((l) => l.amount), [70, 140]);
  assert.ok(r.lines.every((l) => l.baseAmount === 700));
  assert.equal(r.total, 210);
});

test("parte sem regra fica listada e margem negativa não gera comissão", () => {
  const r = computeCommissions([{ partyType: "parceiro", partyId: 99 }], [rule({})], "Câmbio", figs);
  assert.equal(r.lines.length, 0); assert.equal(r.missing.length, 1);
  const neg = computeCommissions([{ partyType: "parceiro", partyId: 7 }], [rule({})], "Câmbio", { ...figs, operatingMargin: -50 });
  assert.equal(neg.lines[0].amount, 0);
});

test("comissão arredondada ao centavo", () => {
  const r = computeCommissions([{ partyType: "parceiro", partyId: 7 }], [rule({ pct: 3.333 })], "Câmbio", { ...figs, operatingMargin: 123.45 });
  assert.equal(r.lines[0].amount, 4.11);
});
