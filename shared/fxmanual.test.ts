import { test } from "node:test";
import assert from "node:assert/strict";
import { manualBreakdown, manualQuote, manualStatus, proposalError, validityError, vsTarget, MANUAL_STATUS_LABEL } from "./fxmanual";

const base = { direction: "saida" as const, amountForeign: 5000, rate: 5.5, iofPct: 3.5, feesBrl: 120, settlementDays: 1 };

test("pagamento ao exterior: convertido + IOF + tarifas = total a pagar", () => {
  const b = manualBreakdown(base);
  assert.equal(b.converted, 27500);
  assert.equal(b.iof, 962.5);
  assert.equal(b.fees, 120);
  assert.equal(b.total, 28582.5);
});

test("recebimento: líquido = convertido − IOF − tarifas", () => {
  const b = manualBreakdown({ ...base, direction: "entrada", iofPct: 0.38 });
  assert.equal(b.total, 27500 - 104.5 - 120);
});

test("cotação no mesmo formato das ofertas automáticas", () => {
  const q = manualQuote({ ...base, referenceRate: 5.3 });
  assert.equal(q.finalCost, 28582.5);
  assert.equal(q.gross, 27500);
  assert.equal(q.ir, 0);
  assert.ok(Math.abs(q.effectiveRate - 5.7165) < 1e-9);
  assert.ok(q.spreadPct > 0);
  // sem PTAX disponível, usa a própria taxa como referência
  assert.equal(manualQuote(base).spreadPct, 0);
});

test("meta do cliente é só referência: aceita meta abaixo da PTAX e não bloqueia a proposta", () => {
  assert.equal(proposalError(base), null);
  const d = vsTarget(manualQuote(base).effectiveRate, 5.4, "saida");
  assert.ok(d != null && d > 0);
  assert.equal(vsTarget(5.7, null, "saida"), null);
});

test("validações da proposta", () => {
  assert.match(proposalError({ ...base, rate: 0 })!, /taxa/);
  assert.match(proposalError({ ...base, iofPct: -1 })!, /IOF/);
  assert.match(proposalError({ ...base, iofPct: NaN })!, /IOF/);
  assert.match(proposalError({ ...base, feesBrl: -5 })!, /tarifas/);
  assert.match(proposalError({ ...base, settlementDays: 1.5 })!, /prazo/);
  assert.equal(proposalError({ ...base, iofPct: 0, feesBrl: 0, settlementDays: 0 }), null);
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
