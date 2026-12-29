import { test } from "node:test";
import assert from "node:assert/strict";
import { gate1Error, instructionError, confirmError, maskAccount, normalizeRules, manualFxError, touchesClosedFx } from "./fxbank";

const op = { amountForeign: 10000, currency: "USD" };
const now = new Date("2026-12-23T12:00:00Z");

test("Gate 1: só cadastro aprovado, vigente, com representante e dentro do limite", () => {
  assert.match(gate1Error(null, op, now)!, /não tem cadastro/);
  assert.match(gate1Error({ status: "em_analise_banco", representative: "Ana" }, op, now)!, /Em análise no banco/);
  assert.match(gate1Error({ status: "aprovado", validUntil: "2026-12-22", representative: "Ana" }, op, now)!, /venceu/);
  assert.equal(gate1Error({ status: "aprovado", validUntil: "2026-12-23", representative: "Ana" }, op, now), null, "vale até o fim do dia");
  assert.match(gate1Error({ status: "aprovado", representative: " " }, op, now)!, /representante/);
  assert.match(gate1Error({ status: "aprovado", representative: "Ana", limitAmount: "5000", limitCurrency: "USD" }, op, now)!, /limite/);
  assert.equal(gate1Error({ status: "aprovado", representative: "Ana", limitAmount: 5000, limitCurrency: "EUR" }, op, now), null, "outra moeda não é convertida aqui");
  assert.equal(gate1Error({ status: "aprovado", representative: "Ana", limitAmount: 20000, limitCurrency: "usd" }, op, now), null);
});

test("instruções: remessa pede beneficiário, banco, conta e SWIFT; ingresso pede a instrução do banco recebedor", () => {
  const out = { direction: "saida" as const, counterpartyName: "Supplier Ltd", country: "China", bankName: "Bank X", account: "CN12345678", swift: "ABCDCNSH", charges: "SHA" };
  assert.equal(instructionError(out), null);
  assert.match(instructionError({ ...out, swift: "ABC" })!, /SWIFT/);
  assert.match(instructionError({ ...out, swift: "" })!, /SWIFT/);
  assert.match(instructionError({ ...out, charges: "XYZ" })!, /OUR, SHA ou BEN/);
  assert.match(instructionError({ ...out, account: "" })!, /IBAN/);
  assert.match(instructionError({ direction: "entrada", counterpartyName: "Buyer Inc", country: "EUA" })!, /recebimento/);
  assert.equal(instructionError({ direction: "entrada", counterpartyName: "Buyer Inc", country: "EUA", details: "Conta 123 do banco recebedor" }), null);
});

test("confirmação: só Master, nunca quem registrou, com canal independente", () => {
  assert.match(confirmError("ana@x.com", { email: "ana@x.com", role: "analista" }, "ligação")!, /Só o Master/);
  assert.match(confirmError("m@x.com", { email: "M@x.com", role: "master" }, "ligação ao cliente")!, /outro Master/);
  assert.match(confirmError("ana@x.com", { email: "m@x.com", role: "master" }, "ok")!, /canal/);
  assert.equal(confirmError("ana@x.com", { email: "m@x.com", role: "master" }, "Ligação ao telefone cadastrado"), null);
});

test("conta mascarada e regras desligadas por padrão", () => {
  assert.equal(maskAccount("CN 1234 5678"), "•••• 5678");
  assert.equal(maskAccount("12"), "••••");
  assert.deepEqual(normalizeRules(null), { requireBankApproval: false, requireConfirmedInstruction: false, requireTaxRule: true, restrictManualFx: true, requireBankReference: true });
  assert.deepEqual(normalizeRules({ requireBankApproval: true, x: 1 }), { requireBankApproval: true, requireConfirmedInstruction: false, requireTaxRule: true, restrictManualFx: true, requireBankReference: true });
});

test("lançamento à mão: só o Master, com motivo; linha em negociação fica livre", () => {
  assert.match(manualFxError("socio", "motivo bem explicado")!, /Master/);
  assert.match(manualFxError("master", "curto")!, /motivo/);
  assert.equal(manualFxError("master", "Boleta antiga do banco"), null);
  assert.equal(touchesClosedFx({ date: "Pipe" }, { date: "Pipe", quantity: 5 }, ["quantity"]), false);
  assert.equal(touchesClosedFx({}, { date: "2026-12-28" }, ["date"]), true);
  assert.equal(touchesClosedFx({ date: "2026-12-28" }, {}, ["date"]), true);
  assert.equal(touchesClosedFx({ date: "2026-12-28" }, { date: "2026-12-28", origin: "x" }, ["origin"]), false);
});
