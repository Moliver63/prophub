import { test } from "node:test";
import assert from "node:assert/strict";
import { ANNEX_III, ANNEX_IV, annexFor, natureError, natureRecord, findNature, NATURE_CATALOG_VERSION } from "./fxnature";

test("catálogo: 10 códigos no Anexo III, 95 no IV, sem repetição dentro do anexo", () => {
  assert.equal(ANNEX_III.length, 10);
  assert.equal(ANNEX_IV.length, 95);
  for (const list of [ANNEX_III, ANNEX_IV]) {
    assert.equal(new Set(list.map((c) => c.code)).size, list.length);
    for (const c of list) assert.match(c.code, /^\d{5}$/);
  }
});

test("anexo pelo valor: US$ 50 mil exatos ficam no III; acima vai ao IV", () => {
  assert.equal(annexFor(49_999.99), "III");
  assert.equal(annexFor(50_000), "III");
  assert.equal(annexFor(50_000.01), "IV");
  assert.equal(annexFor(10_000, { preferIV: true }), "III", "sem concordância do banco continua no III");
  assert.equal(annexFor(10_000, { preferIV: true, bankAgreed: true }), "IV");
});

test("sem natureza, sem valor ou com código fora do anexo não há proposta firme", () => {
  assert.match(natureError(null)!, /natureza/);
  assert.match(natureError({ code: "12995", usdEquivalent: 0 })!, /dólares/);
  assert.equal(natureError({ code: "46978", usdEquivalent: 10_000 }), null);
  assert.match(natureError({ code: "12407", usdEquivalent: 10_000 })!, /Anexo III/, "código do IV abaixo do limite");
  assert.equal(natureError({ code: "12407", usdEquivalent: 80_000 }), null);
  assert.match(natureError({ code: "46978", usdEquivalent: 80_000 })!, /Anexo IV/, "código do III acima do limite");
  assert.match(natureError({ code: "12407", usdEquivalent: 10_000, preferIV: true })!, /concordância do banco/);
  assert.equal(natureError({ code: "12407", usdEquivalent: 10_000, preferIV: true, bankAgreed: true }), null);
});

test("casos especiais pedem a validação registrada", () => {
  assert.match(natureError({ code: "12186", usdEquivalent: 90_000 })!, /Compliance/);
  assert.equal(natureError({ code: "12186", usdEquivalent: 90_000, reviewNote: "Banco X aprovou em 22/12" }), null);
  assert.match(natureError({ code: "91992", usdEquivalent: 5_000 })!, /Validar/);
  assert.equal(natureError({ code: "12995", usdEquivalent: 5_000 }), null, "orientação não bloqueia");
});

test("registro guarda anexo, descrição e versão do catálogo", () => {
  const r = natureRecord({ code: " 12995 ", usdEquivalent: 12_000.456, subnature: "Importação antecipada até 180 dias", usdSource: "moeda já em USD" });
  assert.equal(r.code, "12995"); assert.equal(r.annex, "III"); assert.equal(r.label, findNature("III", "12995")!.label);
  assert.equal(r.usdEquivalent, 12_000.46); assert.equal(r.catalogVersion, NATURE_CATALOG_VERSION);
  assert.equal(r.subnature, "Importação antecipada até 180 dias");
});
