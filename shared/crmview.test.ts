import test from "node:test";
import assert from "node:assert/strict";
import { pipeWorkflowStage, pipePhase, scorecardRating, goalRows, goalTotals, financeAggregate, monthLabel } from "./crmview";

test("etapa do workflow a partir do texto da planilha", () => {
  assert.equal(pipeWorkflowStage({ stage: "Completo", details: "" }), "Em análise");
  assert.equal(pipeWorkflowStage({ stage: "2 Aprovado" }), "Aprovado");
  assert.equal(pipeWorkflowStage({ stage: "Contrato" }), "Formalização");
  assert.equal(pipeWorkflowStage({ stage: "novo" }), "Pré-cadastro");
  assert.equal(pipeWorkflowStage({ stage: "", details: "Declinado pelo banco" }), "Encerrado / declinado");
  assert.equal(pipeWorkflowStage({ stage: "Fechado" }), "Finalizado");
  assert.equal(pipeWorkflowStage({ workflowStage: "Aprovado", stage: "x" }), "Aprovado");
  assert.equal(pipePhase({ stage: "Liquidado" }), "Fechado");
});
test("rating do scorecard", () => {
  assert.equal(scorecardRating(0.79, 1), 4); assert.equal(scorecardRating(0.8, 0), 3); assert.equal(scorecardRating(1, 0), 3);
  assert.equal(scorecardRating(1.2, 1), 1); assert.equal(scorecardRating(1.2, 0.5), 2); assert.equal(scorecardRating(null, 1), null);
});
test("metas: sem meta positiva não há percentual", () => {
  const rows = goalRows([{ area: "A", block: "A", years: { "2026": { target: 100, actual: 50 } } }, { area: "B", block: "B", years: { "2026": { target: 0, actual: 10 } } }, { area: "C", block: "C", years: {} }], "2026");
  assert.equal(rows.length, 2); assert.equal(rows[0].attainment, 0.5); assert.equal(rows[1].attainment, null);
  assert.equal(goalTotals(rows).difference, -40);
});
test("agregado financeiro ignora Holding só no faturamento", () => {
  const rows: [string, (number | null)[]][] = [["Holding", [10, 1]], ["Corban", [5, 2]]];
  assert.equal(financeAggregate(rows, 0), 5); assert.equal(financeAggregate(rows, 1), 3); assert.equal(financeAggregate([["X", [null]]], 0), null);
  assert.equal(monthLabel("2026-12"), "dez/26");
});
