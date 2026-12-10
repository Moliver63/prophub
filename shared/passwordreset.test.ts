import test from "node:test";
import assert from "node:assert/strict";
import { resetState, maskEmail, canAdminChangeEmail, RESET_MINUTES_SELF, RESET_HOURS_ADMIN } from "./passwordreset";

test("estados do link de nova senha", () => {
  const f = new Date(Date.now() + 1e6), p = new Date(Date.now() - 1e6);
  assert.equal(resetState({ expiresAt: f }), "valido");
  assert.equal(resetState({ expiresAt: p }), "expirado");
  assert.equal(resetState({ expiresAt: f, usedAt: p }), "usado");
  assert.equal(resetState({ expiresAt: p, usedAt: p }), "usado");
});
test("link vence no instante exato do prazo", () => {
  const t = new Date("2026-12-10T12:00:00Z");
  assert.equal(resetState({ expiresAt: t }, t), "expirado");
});
test("prazos: o da própria pessoa é menor que o gerado pelo Master", () => assert.ok(RESET_MINUTES_SELF < RESET_HOURS_ADMIN * 60));
test("e-mail mascarado mostra o começo e o domínio", () => {
  assert.equal(maskEmail("admin@propositohub.com.br"), "ad***@propositohub.com.br");
  assert.equal(maskEmail("ab@x.com"), "a*@x.com");
  assert.equal(maskEmail("a@x.com"), "a*@x.com");
  assert.equal(maskEmail("sem-arroba"), "sem-arroba");
});
test("Master troca e-mail da equipe e de indicador, não de cliente", () => {
  assert.equal(canAdminChangeEmail({ role: "master", email: "a@x.com" }, "admin@y.com"), null);
  assert.equal(canAdminChangeEmail({ role: "analista", email: "a@x.com" }, "b@x.com"), null);
  assert.equal(canAdminChangeEmail({ role: "indicador", email: "a@x.com" }, "b@x.com"), null);
  assert.ok(canAdminChangeEmail({ role: "cliente", email: "a@x.com" }, "b@x.com"));
});
test("e-mail igual ao atual é recusado, sem diferença de maiúsculas", () => assert.ok(canAdminChangeEmail({ role: "master", email: "a@x.com" }, " A@X.com ")));
