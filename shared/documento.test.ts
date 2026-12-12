import { test } from "node:test";
import assert from "node:assert/strict";
import { parseDoc, docError, formatDoc, docKey } from "./documento";

test("CPF válido e inválido", () => {
  assert.deepEqual(parseDoc("529.982.247-25"), { key: "52998224725", kind: "CPF" });
  assert.equal(parseDoc("529.982.247-24"), null);
  assert.equal(parseDoc("111.111.111-11"), null, "sequência repetida não vale");
});
test("CNPJ numérico e alfanumérico", () => {
  assert.deepEqual(parseDoc("11.222.333/0001-81"), { key: "11222333000181", kind: "CNPJ" });
  assert.equal(parseDoc("11.222.333/0001-82"), null);
  assert.deepEqual(parseDoc("12.ABC.345/01DE-35"), { key: "12ABC34501DE35", kind: "CNPJ" }, "exemplo oficial da Receita");
  assert.equal(parseDoc("12.ABC.345/01DE-36"), null);
});
test("mensagens e formato", () => {
  assert.equal(docError(""), null, "vazio é cadastro provisório");
  assert.match(docError("123")!, /CPF \(11 dígitos\)/);
  assert.match(docError("52998224724")!, /CPF inválido/);
  assert.equal(formatDoc("52998224725"), "529.982.247-25");
  assert.equal(formatDoc("12abc34501de35"), "12.ABC.345/01DE-35");
  assert.equal(docKey(" 11.222.333/0001-81 "), "11222333000181");
});
