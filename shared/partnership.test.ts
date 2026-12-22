import test from "node:test";
import assert from "node:assert/strict";
import { COMMISSION_SPLITS, SCORECARD_WEIGHTS, DISTRIBUTION, weightedScore, parseRatingTable, parseCapitalTable, parsePercent, bandCounts, partnerFlags, share3, capitalTotal, normalizePartnership } from "./partnership";

// Dados fictícios: nomes e números de pessoas reais ficam só no banco.
const RATINGS = "Partnership - rating\t2S2023\t1S2024\t2S2024\t1S2025\t2S2025\nSócia A\t1\t2\t2\t2\t3\nSócio B\t4\t4\t4\t4\t5\nSócio C\t4\t4\t4\t4\t4\nSócia D\tNA\tNA\tNA\t6\t6\nSócio E\t4\t4\t4\t5\tNA\n";

test("divisão da comissão soma 100 em cada linha e o Grupo fica com 35%", () => {
  for (const l of COMMISSION_SPLITS) { assert.equal(l.originator + l.manager + l.firm, 100, l.key); assert.equal(l.firm, 35); }
  assert.equal(SCORECARD_WEIGHTS.reduce((s, w) => s + w.weight, 0), 100);
  assert.equal(DISTRIBUTION.semiannual.byResult + DISTRIBUTION.semiannual.byEquity, 100);
});
test("nota ponderada 50/30/20", () => {
  assert.equal(weightedScore({ own: 1, others: 1, peers: 1 }), 1);
  assert.equal(weightedScore({ own: 1.2, others: 0.5, peers: 1 }), 0.95);
  assert.equal(weightedScore({ own: 1, others: null, peers: 1 }), null);
});
test("lê a tabela de ratings colada do Excel ou do PowerPoint", () => {
  const r = parseRatingTable(RATINGS);
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.deepEqual(r.value.semesters, ["2S2023", "1S2024", "2S2024", "1S2025", "2S2025"]);
  assert.equal(r.value.partners.length, 5);
  assert.deepEqual(r.value.partners[3].ratings, [null, null, null, 6, 6]);
  const c = bandCounts(r.value);
  assert.deepEqual(c[3], { semester: "1S2025", total: 5, bands: { "1-2": 1, "3": 0, "4": 2, "5": 1, "6": 1 } });
  assert.equal(c[4].total, 4);
  assert.equal(share3(r.value, 4), 1 / 3);
});
test("ratings inválidos são recusados com a linha", () => {
  assert.match((parseRatingTable("x\t1S2026\nA\t7") as any).error, /Linha 2/);
  assert.match((parseRatingTable("x\t2026\nA\t1") as any).error, /formato/);
  assert.match((parseRatingTable("x\t2S2026\t1S2026\nA\t1\t1") as any).error, /ordem/);
  assert.match((parseRatingTable("x\t1S2026\nA\t1\na\t2") as any).error, /duas vezes/);
  assert.equal(parseRatingTable("x;1S2026;2S2026\nA;3;—").ok, true);
});
test("alertas pelas regras do scorecard", () => {
  const r = parseRatingTable(RATINGS); if (!r.ok) throw new Error();
  const f = (i: number) => partnerFlags(r.value.partners[i].ratings, r.value.semesters).map((x) => x.kind);
  assert.deepEqual(f(0), []);
  assert.deepEqual(f(1), ["exit"]);
  assert.deepEqual(f(2), ["convert5"]);
  assert.deepEqual(f(3), ["newcomer"]);
  assert.deepEqual(f(4), [], "sem registro no último semestre, sem alerta");
  assert.deepEqual(partnerFlags([4, 4, 4, 4, 4, 5], ["1S2023", "2S2023", "1S2024", "2S2024", "1S2025", "2S2025"]).map((x) => x.kind), ["late", "exit"]);
  assert.deepEqual(partnerFlags([1, 2], ["1S2025", "2S2025"]).map((x) => x.kind), ["growth"]);
});
test("lê a composição acionária e confere o total", () => {
  assert.equal(parsePercent("69,89%"), 69.89); assert.equal(parsePercent("0,01% cada"), 0.01); assert.equal(parsePercent("—"), null); assert.equal(parsePercent("abc"), undefined); assert.equal(parsePercent("120"), undefined);
  const r = parseCapitalTable("Acionista\tAntes\tDepois\nHolding X\t70,00%\t71,00%\nPessoa Y\t30,00%\t28,00%\nNova Z\t—\t1,00%\nTotal\t100,00%\t100,00%");
  assert.ok(r.ok); if (!r.ok) return;
  assert.equal(r.value.rows.length, 3, "linha Total é recalculada");
  assert.equal(capitalTotal(r.value.rows, 1), 100); assert.deepEqual(r.warnings, []);
  const w = parseCapitalTable("A\tAntes\nX\t50%"); assert.ok(w.ok && w.warnings.length === 1);
});
test("dado do banco em formato estranho não quebra a tela", () => {
  assert.deepEqual(normalizePartnership(null), {});
  assert.deepEqual(normalizePartnership({ ratings: { semesters: "x" } }), {});
});
