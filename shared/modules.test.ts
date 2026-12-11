import test from "node:test";
import assert from "node:assert/strict";
import { MODULES, normalizeSettings, stateOf, isShown, isOpen, canSetState, blockedModule, moduleForAdminPath, suggestion, DEFAULT_SETTINGS } from "./modules";

test("chaves do catálogo são únicas e sobreposições apontam para abas existentes", () => {
  const keys = MODULES.map((m) => m.key);
  assert.equal(new Set(keys).size, keys.length);
  for (const m of MODULES) for (const o of m.overlaps ?? []) assert.ok(keys.includes(o), `${m.key} → ${o}`);
});
test("sobreposição é de mão dupla", () => {
  for (const m of MODULES) for (const o of m.overlaps ?? []) assert.ok(MODULES.find((x) => x.key === o)!.overlaps?.includes(m.key), `${o} não aponta de volta para ${m.key}`);
});
test("sem configuração vale o estado de fábrica: ligado, menos as telas do hub que repetem a Base CRM", () => {
  for (const m of MODULES) assert.equal(stateOf(DEFAULT_SETTINGS, m.key), m.defaultState ?? "ligado");
  assert.equal(stateOf(DEFAULT_SETTINGS, "hub_demandas"), "oculto");
  assert.equal(stateOf(DEFAULT_SETTINGS, "boletador"), "ligado");
});
test("religar uma aba oculta de fábrica fica gravado", () => {
  const s = normalizeSettings({ states: { hub_demandas: "ligado", hub_cambio: "oculto" } });
  assert.deepEqual(s.states, { hub_demandas: "ligado" });
  assert.equal(stateOf(s, "hub_demandas"), "ligado"); assert.equal(stateOf(s, "hub_cambio"), "oculto");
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
  assert.equal(moduleForAdminPath("/admin/demanda/12")?.key, "hub_demandas");
  assert.equal(moduleForAdminPath("/admin/crm")?.key, "crm_dashboard");
  assert.equal(moduleForAdminPath("/admin/qualquer"), null);
});
test("sugestão: ocultar a aba vazia que repete outra em uso", () => {
  const u = { crm_cambio: { count: 0, last: null }, hub_cambio: { count: 4, last: "2026-12-01" } };
  assert.ok(suggestion("crm_cambio", u, DEFAULT_SETTINGS));
  assert.equal(suggestion("hub_cambio", u, DEFAULT_SETTINGS), null);
  assert.equal(suggestion("crm_cambio", { crm_cambio: { count: 0, last: null }, hub_cambio: { count: 0, last: null } }, DEFAULT_SETTINGS), null);
  assert.equal(suggestion("crm_cambio", u, normalizeSettings({ states: { crm_cambio: "oculto" } })), null);
  assert.equal(suggestion("boletador", u, DEFAULT_SETTINGS), null);
});
