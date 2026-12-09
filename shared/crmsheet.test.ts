import test from "node:test";
import assert from "node:assert/strict";
import { autoMap, rowsToData, planMerge, toNumber, toDate, identity } from "./crmsheet";

test("mapeia colunas pelo título, mesmo com acento, caixa e apelido", () => {
  const m = autoMap("client", ["CLIENTE", "CPF / CNPJ", "E-MAIL", "Celular", "Coluna solta"]);
  assert.deepEqual([m.name, m.doc, m.email, m.phone, m.bank], [0, 1, 2, 3, -1]);
});
test("número e data no formato brasileiro", () => {
  assert.equal(toNumber("R$ 1.234,50"), 1234.5); assert.equal(toNumber("12"), 12); assert.equal(toNumber("abc"), null);
  assert.equal(toDate("05/01/2026"), "2026-01-05"); assert.equal(toDate(new Date("2026-01-05T00:00:00Z")), "2026-01-05");
  assert.equal(toDate("PIPE"), "PIPE"); assert.equal(toDate("31/02/2026"), null);
});
test("linhas inválidas viram erro com o número da linha; linhas vazias são ignoradas", () => {
  const map = autoMap("cambio", ["Data", "Cliente", "Quantidade"]);
  const { data, errors } = rowsToData("cambio", [["05/01/2026", "Cliente A", "1.000,00"], [null, null, null], ["06/01/2026", null, "x"]], map);
  assert.equal(data.length, 1); assert.equal(data[0].quantity, 1000);
  assert.equal(errors.length, 1); assert.equal(errors[0].row, 4); assert.match(errors[0].message, /Cliente em branco/);
});
test("mesclar: atualiza o que existe, insere o novo e não apaga nem zera campo vazio", () => {
  const existing = [{ id: 1, ref: "l4", data: { name: "Cliente A", doc: "111.111.111-11", phone: "1", email: null } }, { id: 2, ref: "l5", data: { name: "Cliente B", doc: null } }];
  const p = planMerge("client", existing, [
    { name: "CLIENTE A LTDA", doc: "11111111111", phone: null, email: "a@x.test" }, // mesmo CPF: atualiza e-mail, mantém telefone
    { name: "Cliente B", doc: null },                                              // igual: sem mudança
    { name: "Cliente C", doc: null },                                              // novo
  ]);
  assert.equal(p.update.length, 1); assert.equal(p.update[0].data.phone, "1"); assert.equal(p.update[0].data.email, "a@x.test");
  assert.equal(p.unchanged, 1); assert.equal(p.insert.length, 1); assert.equal(p.insert[0].name, "Cliente C");
});
test("registros repetidos legítimos não se fundem (sufixo por ocorrência)", () => {
  const row = { date: "2026-01-05", name: "X", currency: "USD", quantity: 10, bank: "B" };
  const p = planMerge("cambio", [{ id: 1, ref: "x1", data: row }], [row, row]);
  assert.equal(p.unchanged, 1); assert.equal(p.insert.length, 1);
  assert.equal(identity("contact", { email: "A@X.test" }), "e:a@x.test");
});
test("tipos sem identidade pelo conteúdo casam pelo ref", () => {
  const p = planMerge("position", [{ id: 1, ref: "s1", data: { name: "A", last: 1 } }], [{ name: "A", last: 2 }, { name: "B", last: 3 }], [{ ref: "s1", line: 1 }, { ref: "s2", line: 2 }]);
  assert.equal(p.update.length, 1); assert.equal(p.insert.length, 1); assert.equal(p.insert[0].ref, "s2");
});
