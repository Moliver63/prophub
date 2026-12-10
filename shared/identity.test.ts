import test from "node:test";
import assert from "node:assert/strict";
import { linkableEmail, tokenState, mailStatus, TOKEN_TTL_MS } from "./identity";

test("e-mail não confirmado não vincula nada", () => {
  assert.equal(linkableEmail({ email: "Ana@X.com", emailVerifiedAt: null }), null);
  assert.equal(linkableEmail({ email: "Ana@X.com" }), null);
});
test("e-mail confirmado vincula em minúsculas", () => {
  assert.equal(linkableEmail({ email: " Ana@X.com ", emailVerifiedAt: new Date() }), "ana@x.com");
});
test("estados do link de e-mail", () => {
  const now = new Date("2026-12-10T12:00:00Z");
  const base = { purpose: "verify", email: "a@x.com", expiresAt: new Date(now.getTime() + 1000) };
  assert.equal(tokenState(base, "verify", "A@x.com", now), "ok");
  assert.equal(tokenState(base, "reset", "a@x.com", now), "outro_proposito");
  assert.equal(tokenState({ ...base, usedAt: now }, "verify", "a@x.com", now), "usado");
  assert.equal(tokenState({ ...base, expiresAt: now }, "verify", "a@x.com", now), "expirado");
  assert.equal(tokenState(base, "verify", "b@x.com", now), "outro_email");
});
test("redefinição de senha vale menos que confirmação", () => assert.ok(TOKEN_TTL_MS.reset < TOKEN_TTL_MS.verify));
test("status do envio de e-mail", () => {
  assert.equal(mailStatus({ ok: true, dev: true }), "nao_configurado");
  assert.equal(mailStatus({ ok: true }), "enviado");
  assert.equal(mailStatus({ ok: false }), "falhou");
});
