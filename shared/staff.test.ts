import test from "node:test";
import assert from "node:assert/strict";
import { canChangeRole, inviteState } from "./staff";

test("não altera o próprio perfil", () => assert.ok(canChangeRole(1, { id: 1, role: "master" }, "analista")));
test("indicador não muda por aqui", () => assert.ok(canChangeRole(1, { id: 2, role: "indicador" }, "assessor")));
test("perfil inválido", () => assert.ok(canChangeRole(1, { id: 2, role: "analista" }, "cliente")));
test("mudança válida", () => assert.equal(canChangeRole(1, { id: 2, role: "analista" }, "assessor"), null));
test("estados do convite", () => {
  const f = new Date(Date.now() + 1e6), p = new Date(Date.now() - 1e6);
  assert.equal(inviteState({ expiresAt: f }), "pendente");
  assert.equal(inviteState({ expiresAt: p }), "expirado");
  assert.equal(inviteState({ expiresAt: f, revokedAt: p }), "revogado");
  assert.equal(inviteState({ expiresAt: p, acceptedAt: p }), "aceito");
});

import { canImportCrm } from "./staff";
test("importar a Base CRM: Master sempre; analista só liberado e ativo; demais nunca", () => {
  assert.equal(canImportCrm({ role: "master" }), true);
  assert.equal(canImportCrm({ role: "analista", canImport: false }), false);
  assert.equal(canImportCrm({ role: "analista", canImport: true, active: true }), true);
  assert.equal(canImportCrm({ role: "analista", canImport: true, active: false }), false);
  assert.equal(canImportCrm({ role: "assessor", canImport: true }), false);
  assert.equal(canImportCrm({ role: "cliente", canImport: true }), false);
});
