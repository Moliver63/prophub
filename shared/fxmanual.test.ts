import { test } from "node:test";
import assert from "node:assert/strict";
import { manualStatus, proposalEconomics, proposalError, proposalQuote, validityError, vsTarget, MANUAL_STATUS_LABEL } from "./fxmanual";

// valores de teste; IOF aqui não é alíquota legal
const base = { direction: "saida" as const, amountForeign: 5000, clientRate: 5.5, costRate: 5.4, iofPct: 3.5, irPct: 0 as const, institutionFeesBrl: 40, passedFeesBrl: 120, settlementDays: 1 };

test("pagamento ao exterior: convertido + IOF + tarifas repassadas = total a pagar", () => {
  const q = proposalQuote(base);
  assert.equal(q.gross, 27500);
  assert.equal(q.iof, 962.5);
  assert.equal(q.fees, 120);
  assert.equal(q.finalCost, 28582.5);
  assert.equal(q.iofPct, 3.5);
});

test("tarifa da instituição não entra no preço do cliente", () => {
  assert.equal(proposalQuote({ ...base, institutionFeesBrl: 9999 }).finalCost, 28582.5);
});

test("recebimento: líquido = convertido − IOF − tarifas", () => {
  const q = proposalQuote({ ...base, direction: "entrada", iofPct: 0.38 });
  assert.equal(q.finalCost, 27500 - 104.5 - 120);
});

test("cotação com PTAX calcula spread sobre a referência", () => {
  const q = proposalQuote({ ...base, referenceRate: 5.3 });
  assert.ok(Math.abs(q.effectiveRate - 5.7165) < 1e-9);
  assert.ok(q.spreadPct > 0);
  assert.equal(proposalQuote(base).spreadPct, 0);
});

test("margem da proposta: spread + repasse − tarifas da instituição", () => {
  const e = proposalEconomics(base)!;
  assert.equal(e.spreadRevenue, 500);       // (5,50 − 5,40) × 5.000
  assert.equal(e.revenue, 620);             // + 120 repassados
  assert.equal(e.grossMargin, 580);         // − 40 da instituição
  assert.equal(e.operatingMargin, 580);
  assert.equal(proposalEconomics({ ...base, costRate: null }), null);
});

test("meta do cliente é só referência", () => {
  assert.equal(proposalError(base), null);
  const d = vsTarget(proposalQuote(base).effectiveRate, 5.4, "saida");
  assert.ok(d != null && d > 0);
  assert.equal(vsTarget(5.7, null, "saida"), null);
});

test("validações da proposta", () => {
  assert.match(proposalError({ ...base, clientRate: 0 })!, /taxa/);
  assert.match(proposalError({ ...base, iofPct: -1 })!, /IOF/);
  assert.match(proposalError({ ...base, iofPct: NaN })!, /IOF/);
  assert.match(proposalError({ ...base, irPct: 10 as any })!, /IR/);
  assert.match(proposalError({ ...base, passedFeesBrl: -5 })!, /tarifa/i);
  assert.match(proposalError({ ...base, institutionFeesBrl: -1 })!, /instituição/);
  assert.match(proposalError({ ...base, costRate: 0 })!, /custo/);
  assert.match(proposalError({ ...base, settlementDays: 1.5 })!, /prazo|D\+/i);
  assert.equal(proposalError({ ...base, iofPct: 0, passedFeesBrl: 0, settlementDays: 0 }), null);
});

test("validade: futura, no mínimo 5 min e no máximo 30 dias", () => {
  const now = Date.parse("2026-12-11T12:00:00Z");
  assert.match(validityError(null, now)!, /Informe/);
  assert.match(validityError(new Date(now + 60_000), now)!, /5 minutos/);
  assert.equal(validityError(new Date(now + 2 * 3600_000), now), null);
  assert.match(validityError(new Date(now + 31 * 86_400_000), now)!, /30 dias/);
});

test("situação: aguardando, enviada e expirada", () => {
  const now = Date.parse("2026-12-11T12:00:00Z");
  assert.equal(manualStatus(null, now), "aguardando_cotacao");
  assert.equal(manualStatus({ expiresAt: new Date(now + 1000) }, now), "proposta_enviada");
  assert.equal(manualStatus({ expiresAt: new Date(now - 1000) }, now), "proposta_expirada");
  assert.equal(MANUAL_STATUS_LABEL.proposta_expirada, "Proposta expirada");
});
