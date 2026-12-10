export const PORT = 3999;
export const BASE = `http://localhost:${PORT}`;
const B = BASE + "/api/trpc/";
export function client() {
  let cookie = "";
  const save = (r) => { const s = r.headers.get("set-cookie"); if (s && s.startsWith("ph_session=")) cookie = s.split(";")[0]; };
  const c = {
    get cookie() { return cookie; }, set cookie(v) { cookie = v; },
    async q(p, input) { const r = await fetch(B + p + (input === undefined ? "" : "?input=" + encodeURIComponent(JSON.stringify(input))), { headers: { cookie } }); save(r); const j = await r.json(); if (j.error) throw new Error(p + ": " + j.error.message); return j.result.data; },
    async m(p, input) { const r = await fetch(B + p, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(input ?? {}) }); save(r); const j = await r.json(); if (j.error) throw new Error(p + ": " + j.error.message); return j.result.data; },
    async raw(path, init = {}) { return fetch(BASE + path, { redirect: "manual", ...init, headers: { cookie, ...(init.headers ?? {}) } }); },
  };
  return c;
}
let fails = 0;
export function check(name, ok, extra = "") { console.log(`${ok ? "PASSOU" : "FALHOU"}  ${name}${extra ? "  · " + extra : ""}`); if (!ok) fails++; }
export const failures = () => fails;
export async function expectErr(fn) { try { await fn(); return null; } catch (e) { return e.message; } }
export const demandInput = (email, name) => ({ profile: "PF", services: ["home_equity"], details: { home_equity: { valor: "500000" } }, notes: "TESTE fase 1", contactName: name, contactEmail: email, contactPhone: "47999990000" });
