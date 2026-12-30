import { test } from "node:test";
import assert from "node:assert/strict";
import { documentError, maskDocument, parseDocument } from "./document";
// números de exemplo, de uso público em testes; o alfanumérico é o exemplo da Receita Federal
test("CPF e CNPJ válidos dizem a pessoa", () => {
  assert.deepEqual(parseDocument("52998224725"), { person: "PF", formatted: "529.982.247-25" });
  assert.deepEqual(parseDocument("11.222.333/0001-81"), { person: "PJ", formatted: "11.222.333/0001-81" });
  assert.deepEqual(parseDocument("12.abc.345/01de-35"), { person: "PJ", formatted: "12.ABC.345/01DE-35" });
});
test("recusa vazio, incompleto, repetido e dígito errado", () => {
  for (const v of ["", null, "123", "52998224724", "00000000000", "11222333000180", "00000000000000", "12ABC34501DE34", "ABCDEFGHIJKLMN"]) { assert.equal(parseDocument(v), null); assert.ok(documentError(v)); }
  assert.equal(documentError("529.982.247-25"), null);
});
test("formata enquanto digita", () => {
  assert.equal(maskDocument("5299"), "529.9"); assert.equal(maskDocument("529982247"), "529.982.247"); assert.equal(maskDocument("112223330001"), "11.222.333/0001"); assert.equal(maskDocument("12a"), "12.A"); assert.equal(maskDocument("112223330001819"), "11.222.333/0001-81");
});
