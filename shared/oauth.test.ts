import test from "node:test";
import assert from "node:assert/strict";
import { decideGoogle } from "./oauth";

const p = { sub: "g-1", email: "a@x.com", emailVerified: true, name: "A" };
const u = (id: number, active = true) => ({ id, active });

test("e-mail não verificado nunca entra", () => assert.deepEqual(decideGoogle({ profile: { ...p, emailVerified: false }, intent: "login", identityOwner: u(1) }), { kind: "erro", code: "email_nao_verificado" }));
test("Google já vinculado entra na conta dele", () => assert.deepEqual(decideGoogle({ profile: p, intent: "login", identityOwner: u(7) }), { kind: "entrar", userId: 7 }));
test("Google vinculado a conta inativa é recusado", () => assert.equal(decideGoogle({ profile: p, intent: "login", identityOwner: u(7, false) }).kind, "erro"));
test("mesmo e-mail sem vínculo exige confirmação, nunca entra direto", () => assert.deepEqual(decideGoogle({ profile: p, intent: "login", emailOwner: u(3) }), { kind: "confirmar_vinculo", userId: 3 }));
test("e-mail de conta inativa não conduz ao vínculo", () => assert.equal(decideGoogle({ profile: p, intent: "login", emailOwner: u(3, false) }).kind, "erro"));
test("primeiro acesso sem conta segue para cadastro", () => assert.deepEqual(decideGoogle({ profile: p, intent: "login" }), { kind: "primeiro_acesso" }));
test("logado vincula pela sessão, mesmo com e-mail diferente", () => assert.deepEqual(decideGoogle({ profile: p, intent: "link", sessionUser: u(5), emailOwner: u(9) }), { kind: "vincular_logado", userId: 5 }));
test("vincular Google que é de outra conta é recusado", () => assert.deepEqual(decideGoogle({ profile: p, intent: "link", sessionUser: u(5), identityOwner: u(9) }), { kind: "erro", code: "vinculo_outra_conta" }));
test("conta que já tem Google não vincula outro", () => assert.deepEqual(decideGoogle({ profile: p, intent: "link", sessionUser: u(5), sessionHasGoogle: true }), { kind: "erro", code: "google_ja_vinculado" }));
