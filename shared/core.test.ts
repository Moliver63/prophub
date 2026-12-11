import test from "node:test";
import assert from "node:assert/strict";
import { calcBoleta } from "./boleta";
import { buildChecklist, needsKycPj, needsFidc } from "./catalog";
import { assessReadiness } from "./readiness";
import { commissionFor } from "./commission";

test("boleta saída com spread", () => {
  const r = calcBoleta({ type: "Saída", currency: "USD", amount: 100000, priceMode: "spread", rate: 5, spread: 1, bank: "TRAVELEX", fixedIof: 0.38, quoteIof: 0.38, ir: "0", tariffMode: "Isenta" });
  assert.equal(Math.round(r.conversion * 1000) / 1000, 5.05);
  assert.ok(r.total > 100000 - 1);
});
test("tarifa maior que valor falha", () => {
  assert.throws(() => calcBoleta({ type: "Entrada", currency: "USD", amount: 100, priceMode: "client", clientRate: 5, bank: "X", fixedIof: 0, quoteIof: 0, ir: "0", tariffMode: "Manual em BRL", tariff: 200 }));
});
test("checklist sem duplicatas entre serviços", () => {
  const c = buildChecklist("PJ", ["credito", "fidc", "ma"]);
  assert.equal(new Set(c.map((x) => x.id)).size, c.length);
  assert.ok(c.some((x) => x.key === "valuation"));
});
test("flags KYC e FIDC", () => {
  assert.ok(needsKycPj("PJ", ["credito"]));
  assert.ok(!needsKycPj("PF", ["credito"]));
  assert.ok(needsFidc("PJ", ["fidc"]));
});
test("readiness", () => {
  const r = assessReadiness({ profile: "PF", services: ["derivativos"], details: { derivativos: { demanda: "hedge" } } }, {});
  assert.ok(r.ready);
  const r2 = assessReadiness({ profile: "PF", services: ["consorcio"] }, {});
  assert.ok(!r2.ready && r2.missingDocs.length > 0);
});
test("comissão", () => {
  assert.equal(commissionFor({ gross: 1000, taxes: 100, expenses: 100 }, 50).amount, 400);
});

import { priceFx, rankOffers, explainDifference, type PartnerPricing } from "./fx";
import { forecastFx, impactBrl } from "./forecast";
const P: PartnerPricing = { spreadPct: 1, feeBrl: 50, feeForeign: 10, settlementDays: 1, validityMinutes: 15 };
/** alíquota de teste, não é alíquota legal */
const TAX = { iofPct: 0.38, irPct: 0 as const };
const REF = { buy: 5, sell: 5.1 };
test("saída: custo final soma tributos e tarifas", () => {
  const q = priceFx({ direction: "saida", currency: "USD", amountForeign: 10000 }, REF, P, TAX);
  assert.ok(Math.abs(q.rate - 5.151) < 1e-9);
  const gross = 10000 * 5.151;
  assert.ok(Math.abs(q.finalCost - (gross + gross * 0.0038 + 50 + 10 * 5.151)) < 0.011); // motor arredonda cada parcela ao centavo
  assert.ok(q.vsReferencePct > 1);
});
test("entrada: líquido é menor que o bruto", () => {
  const q = priceFx({ direction: "entrada", currency: "USD", amountForeign: 10000 }, REF, P, TAX);
  assert.ok(q.finalCost < 10000 * 5);
  assert.ok(q.effectiveRate < 5);
});
test("limites do parceiro", () => {
  assert.throws(() => priceFx({ direction: "saida", currency: "JPY", amountForeign: 1000 }, REF, { ...P, currencies: ["USD"] }, TAX));
  assert.throws(() => priceFx({ direction: "saida", currency: "USD", amountForeign: 10 }, REF, { ...P, minAmount: 100 }, TAX));
});
test("ranking respeita preferências e explica", () => {
  const offers = [
    { id: 1, partnerId: 1, kind: "simulacao" as const, partnerName: "A", finalCost: 100, effectiveRate: 5.10, settlementDays: 2, expiresAt: null },
    { id: 2, partnerId: 2, kind: "simulacao" as const, partnerName: "B", finalCost: 101, effectiveRate: 5.12, settlementDays: 0, expiresAt: null },
  ];
  assert.equal(rankOffers(offers, "saida", {})[0].id, 1);
  const r = rankOffers(offers, "saida", { priority: "prazo", maxSettlementDays: 1 });
  assert.equal(r[0].id, 2);
  assert.ok(r[0].reasons.some((x) => x.includes("rápida")));
  assert.equal(rankOffers(offers, "saida", {}, "prazo")[0].id, 2);
});
test("explicação da diferença cita spread e prazo", () => {
  const a = { partnerName: "A", q: priceFx({ direction: "saida", currency: "USD", amountForeign: 1000 }, REF, P, TAX) };
  const b = { partnerName: "B", q: priceFx({ direction: "saida", currency: "USD", amountForeign: 1000 }, REF, { ...P, spreadPct: 2, settlementDays: 0 }, TAX) };
  const t = explainDifference(a, b, "saida").join(" ");
  assert.ok(t.includes("spread") && t.includes("Prazo"));
});
test("projeção recusa série curta e produz faixa simétrica em log", () => {
  assert.equal(forecastFx([5, 5.1], 30).ok, false);
  const s = Array.from({ length: 90 }, (_, i) => 5 + 0.1 * Math.sin(i / 5));
  const f = forecastFx(s, 30);
  assert.ok(f.ok && f.band!.p10 < f.spot! && f.band!.p90 > f.spot!);
  assert.ok(Math.abs(Math.log(f.band!.p90 / f.spot!) + Math.log(f.band!.p10 / f.spot!)) < 1e-9);
  const imp = impactBrl(f, 1000, "saida")!;
  assert.ok(imp.p90 > 0 && imp.p10 < 0);
});
