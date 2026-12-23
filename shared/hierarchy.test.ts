import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_ORDER, HIERARCHY_PRESETS, HIERARCHY_ROLES, validateOrder, normalizeOrder, ranking, nextBelow, normalizeSettings, nextInRotation, canBeLinked, canReceiveClients, ROTATION_AVAILABLE } from "./hierarchy";

test("ordem padrão começa no Master e tem todos os perfis", () => {
  assert.equal(DEFAULT_ORDER[0], "master");
  assert.equal(validateOrder(DEFAULT_ORDER), null);
  for (const p of Object.values(HIERARCHY_PRESETS)) assert.equal(validateOrder(p.order), null);
});
test("ordem inválida: Master fora do topo, repetido, faltando ou desconhecido", () => {
  assert.ok(validateOrder(["socio", "master", "analista", "assessor", "correspondente", "indicador", "cliente"]));
  assert.ok(validateOrder(["master", "socio", "socio", "assessor", "correspondente", "indicador", "cliente"]));
  assert.ok(validateOrder(["master", "socio"]));
  assert.ok(validateOrder(["master", "socio", "analista", "assessor", "correspondente", "indicador", "chefe"]));
  assert.ok(validateOrder("master"));
});
test("leitura do banco tolera lixo e sempre devolve ordem válida", () => {
  assert.deepEqual(normalizeOrder(null), DEFAULT_ORDER);
  const o = normalizeOrder(["cliente", "x", "master", "cliente"]);
  assert.equal(o[0], "master"); assert.equal(o[1], "cliente"); assert.equal(validateOrder(o), null);
  assert.equal(o.length, HIERARCHY_ROLES.length);
});
test("ranking numera do topo para baixo e diz quem vem abaixo", () => {
  const r = ranking(HIERARCHY_PRESETS.acesso.order);
  assert.deepEqual(r.slice(0, 3).map((x) => [x.role, x.level]), [["master", 1], ["socio", 2], ["analista", 3]]);
  assert.equal(r[2].label, "Assistente");
  assert.equal(nextBelow(HIERARCHY_PRESETS.comercial.order, "master"), "socio");
  assert.equal(nextBelow(HIERARCHY_PRESETS.comercial.order, "cliente"), null);
});
test("rodízio (catraca): próximo por id, volta ao primeiro, ignora repetidos", () => {
  assert.equal(nextInRotation([], null), null);
  assert.equal(nextInRotation([7, 3, 5], null), 3);
  assert.equal(nextInRotation([7, 3, 5], 3), 5);
  assert.equal(nextInRotation([7, 3, 5], 7), 3);
  assert.equal(nextInRotation([7, 3, 3, 5], 4), 5);
  assert.equal(nextInRotation([7, 3, 5], 99), 3);
});
test("rodízio fica desligado até o Master pedir: configuração gravada como rodízio volta para manual", () => {
  assert.equal(ROTATION_AVAILABLE, false);
  assert.equal(normalizeSettings({ assign: { mode: "rodizio", lastAdvisorId: 4 } }).assign.mode, "manual");
  assert.equal(normalizeSettings({ assign: { lastAdvisorId: -1 } }).assign.lastAdvisorId, null);
  assert.equal(normalizeSettings(undefined).order[0], "master");
});
test("vínculo: só conta de cliente; só assessor ativo e aprovado recebe", () => {
  assert.equal(canBeLinked({ role: "cliente" }), null);
  assert.ok(canBeLinked({ role: "assessor" }));
  assert.ok(canBeLinked(null));
  assert.equal(canReceiveClients({ role: "assessor", active: true, approved: true }), null);
  assert.ok(canReceiveClients({ role: "analista", active: true, approved: true }));
  assert.ok(canReceiveClients({ role: "correspondente", active: true, approved: true }));
  assert.ok(canReceiveClients({ role: "assessor", active: false, approved: true }));
});
