import test from "node:test";
import assert from "node:assert/strict";
import { MODULES, normalizeSettings, stateOf, isShown, isOpen, canSetState, blockedModule, moduleForAdminPath, suggestion, DEFAULT_SETTINGS, LEGACY_ADMIN_PATHS } from "./modules";

test("chaves do catálogo são únicas e sobreposições apontam para abas existentes", () => {
  const keys = MODULES.map((m) => m.key);
  assert.equal(new Set(keys).size, keys.length);
  for (const m of MODULES) for (const o of m.overlaps ?? []) assert.ok(keys.includes(o), `${m.key} → ${o}`);
});
test("sobreposição é de mão dupla", () => {
  for (const m of MODULES) for (const o of m.overlaps ?? []) assert.ok(MODULES.find((x) => x.key === o)!.overlaps?.includes(m.key), `${o} não aponta de volta para ${m.key}`);
});
test("sem configuração vale o estado de fábrica: tudo ligado (não há mais aba duplicada escondida)", () => {
  for (const m of MODULES) assert.equal(stateOf(DEFAULT_SETTINGS, m.key), m.defaultState ?? "ligado");
  for (const m of MODULES) assert.equal(m.defaultState ?? "ligado", "ligado", m.key);
  assert.equal(stateOf(DEFAULT_SETTINGS, "boletador"), "ligado");
});
test("consolidação: as abas repetidas saíram do catálogo e o endereço antigo leva à aba do CRM", () => {
  const keys = MODULES.map((m) => m.key);
  for (const k of ["hub_painel", "hub_demandas", "hub_cambio", "hub_instituicoes"]) assert.ok(!keys.includes(k), k);
  assert.equal(MODULES.length, 29);
  assert.ok(MODULES.every((m) => !m.overlaps?.length), "nenhuma sobreposição declarada");
  assert.deepEqual(LEGACY_ADMIN_PATHS, { "/admin/painel": "/admin/crm/dashboard", "/admin/pipeline": "/admin/crm/pipeline?v=site", "/admin/cambio": "/admin/crm/cambio?v=consultas", "/admin/parceiros": "/admin/crm/parceiros?v=cadastro" });
  for (const to of Object.values(LEGACY_ADMIN_PATHS)) assert.ok(moduleForAdminPath(to.split("?")[0]), to);
  // estado gravado de aba que não existe mais é descartado sem erro
  assert.deepEqual(normalizeSettings({ states: { hub_cambio: "oculto", boletador: "oculto" } }).states, { boletador: "oculto" });
});
test("normalização descarta lixo e nunca desliga aba travada", () => {
  const s = normalizeSettings({ states: { usuarios: "desligado", boletador: "oculto", mercado: "xyz", inexistente: "desligado", crm_mfo: "ligado" }, maintenance: { on: "sim", message: 5 } });
  assert.deepEqual(s.states, { boletador: "oculto" });
  assert.deepEqual(s.maintenance, { on: false, message: "" });
  assert.deepEqual(normalizeSettings(null), DEFAULT_SETTINGS);
});
test("oculto some do menu mas abre; desligado não abre", () => {
  const s = normalizeSettings({ states: { boletador: "oculto", mercado: "desligado" } });
  assert.equal(isShown(s, "boletador"), false); assert.equal(isOpen(s, "boletador"), true);
  assert.equal(isShown(s, "mercado"), false); assert.equal(isOpen(s, "mercado"), false);
});
test("validação de troca de estado", () => {
  assert.ok(canSetState("manutencao", "desligado"));
  assert.ok(canSetState("boletador", "talvez"));
  assert.ok(canSetState("nada", "ligado"));
  assert.equal(canSetState("boletador", "oculto"), null);
  assert.equal(canSetState("usuarios", "ligado"), null);
});
test("servidor recusa só o que está desligado e só para o público", () => {
  const s = normalizeSettings({ states: { site_demanda: "desligado", site_hub_cliente: "desligado", site_acompanhar: "oculto" } });
  assert.equal(blockedModule(s, "public.createDemand", null)?.key, "site_demanda");
  assert.equal(blockedModule(s, "public.createDemand", "cliente")?.key, "site_demanda");
  assert.equal(blockedModule(s, "public.createDemand", "master"), null);
  assert.equal(blockedModule(s, "public.createDemand", "analista"), null);
  assert.equal(blockedModule(s, "hub.overview", "cliente")?.key, "site_hub_cliente");
  assert.equal(blockedModule(s, "public.track", null), null);
  assert.equal(blockedModule(s, "auth.login", null), null);
  assert.equal(blockedModule(s, "public.createDemandX", null), null);
});
test("modo manutenção para todas as ações públicas, menos login", () => {
  const s = normalizeSettings({ maintenance: { on: true, message: "Volta às 10h" } });
  assert.ok(blockedModule(s, "public.track", null));
  assert.ok(blockedModule(s, "auth.register", null));
  assert.equal(blockedModule(s, "auth.login", null), null);
  assert.equal(blockedModule(s, "public.track", "master"), null);
});
test("endereço do painel para aba", () => {
  assert.equal(moduleForAdminPath("/admin/boletador")?.key, "boletador");
  assert.equal(moduleForAdminPath("/admin/demanda/12")?.key, "crm_pipeline");
  assert.equal(moduleForAdminPath("/admin/crm")?.key, "crm_dashboard");
  assert.equal(moduleForAdminPath("/admin/qualquer"), null);
});
test("sem abas repetidas não há sugestão de ocultar", () => {
  const u = { crm_cambio: { count: 0, last: null } };
  for (const m of MODULES) assert.equal(suggestion(m.key, u, DEFAULT_SETTINGS), null, m.key);
});
