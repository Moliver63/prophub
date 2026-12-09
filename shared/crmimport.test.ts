import test from "node:test";
import assert from "node:assert/strict";
import { parseCrm, extractBlocks } from "./crmimport";

// Dados 100% fictícios, só para testar a forma.
const fake = {
  contactSeed: { rows: [["Empresa Alfa", "Ana", "ana@exemplo.test"]] },
  otherSeed: { rows: [[7, "Corban", "Banco X", "2026-01-01", "Fulano", "Escrow", "Cliente Z", 1000, 1, 810, 283.5, 243, 0, null]] },
  seed: { name: "fake.xlsx", rows: [[15, "Banco Y", "2026-01-02", "Fulano", "saída", "Cliente Z", "USD", 100, 5.1, 5.0, 510, 3.2]], detail: { headers: ["a"], rows: [] } },
  managementSeed: {
    source: "fake.xlsx",
    clients: [[4, ["a", "Cliente Z", null, "Sim", "000", "Com", "Int", "Ind", "Ass", "Contato", "1", "z@exemplo.test", "Câmbio", ".", "Banco Y", "1", null, null, "Aprovado", null, null, null, null]]],
    pipe: [["Corporate", 3, "Cliente Z", null, "Completo", "Capital", 1000, "Banco", "A", "B", "C", "det", null, null]],
    pipeIds: { "Corporate|3": "Corporate|4" },
    partners: [[3, "Parceiro", "00", "Sim", 0.5, "c", "o", "m", "p", "e", "b", "a", "c", "p", "i", 0, null]],
    partnerAccess: [["Nome", "doc", "Inst", "Gestor", "e@x.test", "Aprovado", "http://x"]],
    partnerReferrals: [], institutions: [{ id: "source:abc", name: "ABC", sourceLine: 2 }],
    positions: [["Cliente Z", "Binz", "2026-09", 10, 1, [0, 10]]], positionAssets: [["Cliente Z", 1, "Fundo", "Fundos", 6, [0, 10]]],
    positionMonths: ["2025-01", "2025-02"], finance: { Holding: { ref: "2026-12-08", records: {} } }, dashboard: [], scorecard: [],
  },
};
const html = (j: typeof fake) => Object.entries(j).map(([k, v]) => `<script id="${k}" type="application/json">${JSON.stringify(v)}</script>`).join("\n");

test("lê o HTML e normaliza cada tipo de registro", () => {
  const p = parseCrm(`<html>${html(fake)}</html>`);
  assert.equal(p.counts.client, 1); assert.equal(p.counts.cambio, 1); assert.equal(p.counts.other, 1);
  assert.equal(p.counts.pipe, 1); assert.equal(p.counts.position_asset, 1); assert.equal(p.counts.institution, 1);
  assert.equal(p.records.find((r) => r.kind === "pipe")!.ref, "Corporate|4"); // id remapeado como no CRM de origem
  assert.equal(p.records.find((r) => r.kind === "client")!.data.name, "Cliente Z");
  assert.deepEqual(p.datasets.positionMonths, ["2025-01", "2025-02"]);
  assert.ok(p.datasets.closureSheet);
});
test("aceita JSON já extraído e recusa arquivo sem dados", () => {
  assert.equal(parseCrm(JSON.stringify(fake)).counts.client, 1);
  assert.throws(() => parseCrm("<html>nada</html>"));
  assert.deepEqual(extractBlocks("<html></html>"), {});
});
test("refs são únicas por tipo (reimportar atualiza, não duplica)", () => {
  const p = parseCrm(JSON.stringify(fake));
  const keys = p.records.map((r) => r.kind + "|" + r.ref);
  assert.equal(new Set(keys).size, keys.length);
});
