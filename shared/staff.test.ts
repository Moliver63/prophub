import test from "node:test";
import assert from "node:assert/strict";
import { canChangeRole, inviteState, accountState, inactiveLoginMessage, canDecide, canReconsider, APPROVAL_ROLES } from "./staff";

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

test("situação da conta", () => {
  const d = new Date();
  assert.equal(accountState({ role: "cliente", active: true, approved: false }), "aguardando");
  assert.equal(accountState({ role: "cliente", active: true, approved: true }), "ativo");
  assert.equal(accountState({ role: "analista", active: true, approved: false }), "ativo");
  assert.equal(accountState({ role: "cliente", active: false, approved: false, rejectedAt: d }), "recusado");
  assert.equal(accountState({ role: "cliente", active: false, approved: true }), "desativado");
});
test("mensagem do login para conta inativa", () => {
  assert.match(inactiveLoginMessage({ rejectedAt: new Date(), rejectReason: "CNPJ não confere" }), /não foi aprovado.*CNPJ não confere/);
  assert.match(inactiveLoginMessage({ rejectedAt: new Date() }), /não foi aprovado/);
  assert.match(inactiveLoginMessage({}), /desativada/);
});
test("quem pode ser aprovado ou recusado", () => {
  assert.equal(canDecide({ role: "cliente", active: true, approved: false }), null);
  assert.ok(canDecide({ role: "cliente", active: true, approved: true }));
  assert.ok(canDecide({ role: "cliente", active: false, approved: false }));
  assert.ok(canDecide({ role: "indicador", active: true, approved: false }));
});
test("reconsiderar só recusado", () => {
  assert.equal(canReconsider({ role: "cliente", active: false, approved: false, rejectedAt: new Date() }), null);
  assert.ok(canReconsider({ role: "cliente", active: false, approved: false }));
  assert.ok(canReconsider({ role: "cliente", active: true, approved: false, rejectedAt: new Date() }));
});
test("aprovação nunca entrega Master", () => assert.ok(!(APPROVAL_ROLES as readonly string[]).includes("master")));

test("perfis de 23/12/2026: Analista aparece como Assistente; Sócio e Correspondente existem", async () => {
  const { ROLE_LABEL, STAFF_ROLES, TEAM_ROLES, PORTFOLIO_ROLES } = await import("./staff");
  assert.equal(ROLE_LABEL.analista, "Assistente");
  assert.equal(ROLE_LABEL.socio, "Sócio");
  assert.equal(ROLE_LABEL.correspondente, "Correspondente");
  for (const r of ["socio", "correspondente"]) assert.ok((STAFF_ROLES as readonly string[]).includes(r));
  // Sócio copia o Assistente (painel); Correspondente copia o Assessor (carteira)
  assert.deepEqual([...TEAM_ROLES], ["master", "socio", "analista"]);
  assert.deepEqual([...PORTFOLIO_ROLES], ["assessor", "correspondente"]);
});
test("promover a Master pela troca de perfil é permitido (nunca a si mesmo)", () => {
  assert.equal(canChangeRole(1, { id: 2, role: "assessor" }, "master"), null);
  assert.ok(canChangeRole(2, { id: 2, role: "assessor" }, "master"));
});
test("Sócio importa a Base CRM só com liberação, como o Assistente; Correspondente nunca", async () => {
  const { canImportCrm } = await import("./staff");
  assert.equal(canImportCrm({ role: "socio", canImport: true, active: true }), true);
  assert.equal(canImportCrm({ role: "socio", canImport: false }), false);
  assert.equal(canImportCrm({ role: "correspondente", canImport: true, active: true }), false);
});
