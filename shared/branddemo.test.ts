import test from "node:test";
import assert from "node:assert/strict";
import { demoAnswer, demoBrand, demoOpens, demoProblem, readDemo, contrastWhite, DEMO_LOGO_MAX, type DemoInput } from "./branddemo";
import { brandWords, demo } from "./brand";

const ok: DemoInput = { company: "Modelo Câmbio", short: "Modelo", gender: "m", main: "#0f3b2e", button: "#1f7a5c", logo: "" };
test("no servidor nunca há demonstração", () => { assert.equal(readDemo(), null); assert.equal(demo, null); });
test("aceita marca completa e recusa dado ruim", () => {
  assert.equal(demoProblem(ok), null);
  assert.match(demoProblem({ ...ok, company: " " })!, /nome/);
  assert.match(demoProblem({ ...ok, main: "red;}" })!, /cores/);
  assert.match(demoProblem({ ...ok, main: "#ffee00" })!, /clara/);
  for (const logo of ["https://x.com/a.png", "javascript:alert(1)", "data:image/svg+xml;base64,AAAA", "data:image/png;base64," + "A".repeat(DEMO_LOGO_MAX)]) assert.match(demoProblem({ ...ok, logo })!, /logo/, logo.slice(0, 30));
  assert.equal(demoProblem({ ...ok, logo: "data:image/png;base64,AAAA" }), null);
});
test("a marca de demonstração não traz nada da Propósito", () => {
  const b = brandWords(demoBrand(ok));
  assert.doesNotMatch(JSON.stringify(b), /prop[oó]sito|porto alegre|37\.943/i);
  assert.equal(b.site, "Modelo Hub Financeiro"); assert.equal(b.da, "do"); assert.equal(b.whiteLabelDemo, false);
  for (const v of Object.values(b.theme)) assert.match(v, /^#[0-9a-f]{6}$/i);
  assert.ok(contrastWhite("#000000") > 20);
});
test("painel, hub, conta e login não abrem na demonstração", () => {
  for (const p of ["/", "/demanda", "/demanda?servico=cambio", "/termos-de-uso"]) assert.ok(demoOpens(p), p);
  for (const p of ["/admin", "/admin/crm/clientes", "/hub", "/portal", "/conta", "/entrar", "/convite/x"]) assert.ok(!demoOpens(p), p);
});
test("nada é gravado e nenhum dado de cliente é lido", () => {
  for (const p of ["public.createDemand", "public.track", "indicator.submitApplication", "admin.setLayers", "public.config"]) assert.equal(demoAnswer("mutation", p), "recusa", p);
  for (const p of ["admin.dashboard", "crm.overview", "hub.overview", "indicator.contractPreview"]) assert.equal(demoAnswer("query", p), "recusa", p);
  assert.equal(demoAnswer("query", "auth.me"), "vazio");
  assert.equal(demoAnswer("query", "public.config"), "passa");
});
