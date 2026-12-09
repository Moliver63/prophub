import { test } from "node:test";
import assert from "node:assert/strict";
import { emailError, phoneError, normalizePhoneBR } from "./contact";

test("e-mail: aceita reais e recusa malformados ou de teste", () => {
  for (const ok of ["ana.souza@empresa.com.br", "a+b@gmail.com", "joao_99@outlook.com"]) assert.equal(emailError(ok), null, ok);
  for (const bad of ["", "ana", "ana@", "@x.com", "ana@x", "ana@x..com", "ana@.com", "a b@x.com", "ana@x.c", "ana@123.456", "ana@teste.com", "x@mailinator.com", "a@b.c"]) assert.ok(emailError(bad), bad);
});

test("telefone BR: celular e fixo válidos, lixo recusado", () => {
  assert.equal(normalizePhoneBR("(51) 99999-1234"), "51999991234");
  assert.equal(normalizePhoneBR("+55 51 99876-5432"), "51998765432");
  assert.equal(normalizePhoneBR("(51) 3333-4444"), "5133334444");
  for (const bad of ["12345", "(00) 99999-1234", "(51) 88888-1234", "(51) 99999-9999", "(51) 1234-5678", "abc"]) assert.equal(normalizePhoneBR(bad), null, bad);
});

test("phoneError: vazio é permitido a menos que obrigatório", () => {
  assert.equal(phoneError("", false), null);
  assert.ok(phoneError("", true));
  assert.ok(phoneError("123", false));
  assert.equal(phoneError("(11) 98888-7777", true), null);
});
