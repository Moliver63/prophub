import test from "node:test";
import assert from "node:assert/strict";
import { legalDocs, contactLine, LEGAL_PATHS, COPYRIGHT_YEAR } from "./legal";
import { PROPOSITO_ENTITIES } from "./contract";

const docs = legalDocs();
const all = (d: (typeof docs)[number]) => d.sections.flatMap((s) => [s.title, ...(s.paras ?? []), ...(s.items ?? []), ...(s.after ?? [])]).join("\n");

test("três documentos com rotas distintas", () => {
  assert.deepEqual(docs.map((d) => d.path), [LEGAL_PATHS.termos, LEGAL_PATHS.privacidade, LEGAL_PATHS.uso]);
  assert.equal(new Set(docs.map((d) => d.slug)).size, 3);
});
test("ids de seção únicos e títulos numerados", () => {
  for (const d of docs) { const ids = d.sections.map((s) => s.id); assert.equal(new Set(ids).size, ids.length, d.slug); for (const s of d.sections) assert.match(s.title, /^\d+\. /, s.title); }
});
test("identifica as empresas com CNPJ", () => {
  for (const d of docs.filter((x) => x.slug !== "uso")) for (const e of PROPOSITO_ENTITIES) assert.ok(all(d).includes(e.cnpj), `${d.slug} ${e.cnpj}`);
});
test("cita as leis que sustentam cada documento", () => {
  const t = all(docs[0]), p = all(docs[1]), u = all(docs[2]);
  for (const k of ["Lei 9.610/1998", "Lei 9.609/1998", "Lei 8.078/1990", "Lei 13.709/2018", `© ${COPYRIGHT_YEAR}`, "Lab Quântico de Software", "Porto Alegre"]) assert.ok(t.includes(k), k);
  for (const k of ["art. 7º", "art. 18", "art. 19", "art. 33", "art. 48", "Lei 12.965/2014", "ANPD", "ph_session", "Google Analytics"]) assert.ok(p.includes(k), k);
  assert.ok(u.includes("Lei 9.613/1998"));
});
test("direitos do titular completos", () => {
  const p = all(docs[1]);
  for (const k of ["confirmação", "correção", "anonimização", "portabilidade", "revogação", "revisão de decisões"]) assert.ok(p.includes(k), k);
});
test("sem travessão e sem marcas de texto genérico", () => {
  for (const d of docs) { const t = all(d); assert.ok(!t.includes("—"), `${d.slug} travessão`); for (const bad of ["além disso", "vale ressaltar", "não só", "no mundo de hoje"]) assert.ok(!t.toLowerCase().includes(bad), `${d.slug} ${bad}`); }
});
test("canal de privacidade: com e sem e-mail", () => {
  assert.ok(contactLine({}).includes("Abrir demanda"));
  assert.ok(contactLine({ privacyEmail: "privacidade@x.com" }).includes("privacidade@x.com"));
  assert.ok(all(legalDocs({ officer: "Maria" })[1]).includes("Encarregado pelo tratamento de dados pessoais: Maria"));
});
test("não promete o que o sistema não faz", () => {
  const t = docs.map(all).join("\n").toLowerCase();
  for (const bad of ["garantimos a aprovação", "100% seguro", "autenticação em dois fatores"]) assert.ok(!t.includes(bad), bad);
});
