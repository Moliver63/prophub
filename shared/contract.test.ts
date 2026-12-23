import test from "node:test";
import assert from "node:assert/strict";
import { CONTRACT_VERSION, PROPOSITO_ENTITIES, contractPlainText, isCompanyDocument } from "./contract";

const party = { legalName: "Empresa Exemplo Ltda", document: "11.222.333/0001-81", address: "Rua A, 1", pixKey: "chave-exemplo", commissionPct: 10 };

test("modelo de dez/2026: quatro empresas, versão nova", () => {
  assert.equal(PROPOSITO_ENTITIES.length, 4);
  assert.ok(PROPOSITO_ENTITIES.some((e) => /CORRETORA DE SEGUROS/.test(e.name)));
  assert.equal(CONTRACT_VERSION, "2026.12-digital");
});
test("texto: PJ, conta PJ, resultado líquido e signatários", () => {
  const t = contractPlainText(party);
  assert.match(t, /pessoa jurídica de direito privado/);
  assert.match(t, /conta PJ/);
  assert.match(t, /10,00% do resultado líquido/);
  assert.match(t, /valor bruto menos impostos menos despesas/);
  assert.match(t, /relacionados pela PARTE1/);
  assert.match(t, /Rodrigo Ribeiro Madke \(CEO\) e Luis Eduardo Pires Valente/);
  for (const e of PROPOSITO_ENTITIES) assert.ok(t.includes(e.cnpj));
});
test("CPF recebe a redação genérica", () => {
  assert.equal(isCompanyDocument("123.456.789-09"), false);
  assert.doesNotMatch(contractPlainText({ ...party, document: "123.456.789-09" }), /pessoa jurídica de direito privado/);
});
