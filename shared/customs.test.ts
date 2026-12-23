import { test } from "node:test";
import assert from "node:assert/strict";
import { allocationError, balanceOf, daysToDue, docNumberError, expectedPendency, pendencyChangeError, shownStatus, urgency } from "./customs";

const today = new Date("2026-12-23T15:00:00Z");

test("prazo: vencido, próximo (até 7 dias), em dia; encerrada não vence", () => {
  assert.equal(daysToDue("2026-12-22", today), -1);
  assert.equal(urgency({ status: "a_receber", dueDate: "2026-12-22" }, today), "vencida");
  assert.equal(shownStatus({ status: "a_receber", dueDate: "2026-12-22" }, today), "vencido");
  assert.equal(urgency({ status: "a_receber", dueDate: "2026-12-30" }, today), "proxima");
  assert.equal(urgency({ status: "a_receber", dueDate: "2027-01-31" }, today), "em_dia");
  assert.equal(urgency({ status: "a_receber" }, today), "sem_prazo");
  assert.equal(shownStatus({ status: "aceito_pelo_banco", dueDate: "2026-01-01" }, today), "aceito_pelo_banco");
});

test("pendência esperada pela natureza: importação e exportação, antecipado e posterior", () => {
  assert.deepEqual(expectedPendency("12407", "saida")?.status, "a_emitir");
  assert.equal(expectedPendency("12438", "saida")?.expected, "DI_DUIMP");
  assert.equal(expectedPendency("12438", "saida")?.status, "a_receber");
  assert.equal(expectedPendency("12108", "entrada")?.expected, "DUE");
  assert.equal(expectedPendency("12995", "saida")?.status, "a_receber");
  assert.equal(expectedPendency("46978", "saida"), null, "serviço não gera pendência aduaneira");
});

test("saldo N:N: não passa do saldo, nem duplica operação + parcela, moeda do documento", () => {
  const doc = { eligibleAmount: 10000, currency: "USD", status: "registrado" };
  const active = [{ amount: 6000, inquiryId: 1, installment: 1 }];
  assert.equal(balanceOf(10000, active), 4000);
  assert.equal(allocationError({ amount: 4000, currency: "USD", installment: 1 }, doc, active, 2, "USD"), null, "outra operação usa o saldo");
  assert.match(allocationError({ amount: 4000.01, currency: "USD", installment: 1 }, doc, active, 2, "USD")!, /saldo/);
  assert.match(allocationError({ amount: 100, currency: "USD", installment: 1 }, doc, active, 1, "USD")!, /já está vinculada/);
  assert.equal(allocationError({ amount: 100, currency: "USD", installment: 2 }, doc, active, 1, "USD"), null, "parcela 2 da mesma operação");
  assert.match(allocationError({ amount: 100, currency: "EUR", installment: 1 }, doc, [], 2, "USD")!, /moeda do documento/);
  assert.match(allocationError({ amount: 100, currency: "USD", installment: 1 }, doc, [], 2, "EUR")!, /critério de conversão/);
  assert.equal(allocationError({ amount: 100, currency: "USD", installment: 1, fxNote: "Paridade do banco em 23/12" }, doc, [], 2, "EUR"), null);
  assert.match(allocationError({ amount: 0, currency: "USD", installment: 1 }, doc, [], 2, "USD")!, /maior que zero/);
  assert.match(allocationError({ amount: 1, currency: "USD", installment: 1 }, { ...doc, status: "cancelado" }, [], 2, "USD")!, /cancelado/);
});

test("número da declaração e baixa só com evidência", () => {
  assert.equal(docNumberError("DUIMP", "26BR0000012345-6"), null);
  assert.match(docNumberError("DI", "12")!, /número/);
  assert.match(docNumberError("XX", "1234567")!, /Tipo/);
  assert.match(pendencyChangeError("aceito_pelo_banco", "")!, /evidência/);
  assert.equal(pendencyChangeError("aceito_pelo_banco", "Protocolo 123 do banco em 23/12"), null);
  assert.equal(pendencyChangeError("a_enviar_banco", null), null);
});
