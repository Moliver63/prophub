/**
 * Matriz de permissões no servidor: cada procedimento é chamado por 7 perfis com entrada vazia, em banco isolado.
 * O resultado é comparado com permissoes.snapshot.json. Mudou o acesso de alguma função? O teste falha e mostra qual.
 * Para aceitar uma mudança intencional: PERMISSOES_ATUALIZAR=1 npm test (e revisar o diff do arquivo).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "prophub-perm-"));
process.env.PGLITE_PATH = path.join(dir, "db"); process.env.JWT_SECRET ??= "test-secret-test-secret-1234567890";
delete process.env.DATABASE_URL; delete process.env.RESEND_API_KEY;
const SNAP = path.resolve("server/tests/permissoes.snapshot.json");
const WHO = ["anonimo", "master", "socio", "analista", "assessor", "correspondente", "indicador", "cliente", "cliente_pendente"] as const;

test("matriz de permissões igual à aprovada", async () => {
  const dbm = await import("../db"); await dbm.initDb();
  const s = await import("../schema"); const r = await import("../_core/router");
  const U: Record<string, any> = {};
  for (const w of WHO.slice(1)) {
    const role = w === "cliente_pendente" ? "cliente" : w;
    U[w] = (await dbm.db.insert(s.users).values({ email: `${w}@perm.local`, name: w, passwordHash: "x", role, approved: w !== "cliente_pendente", emailVerifiedAt: new Date() }).returning())[0];
  }
  const res = { cookie() {}, clearCookie() {}, setHeader() {} } as any; const req = { ip: "1.1.1.1", headers: {}, cookies: {} } as any;
  const procs = (r.appRouter as any)._def.procedures as Record<string, any>;
  const out: Record<string, string> = {}; const errors: string[] = [];
  for (const p of Object.keys(procs).sort()) {
    let line = "";
    for (const w of WHO) {
      const caller: any = r.appRouter.createCaller({ req, res, user: w === "anonimo" ? null : U[w] });
      let fn: any = caller; for (const k of p.split(".")) fn = fn[k];
      try { await fn({}); line += "S"; }
      catch (e: any) {
        if (e?.code === "UNAUTHORIZED" || e?.code === "FORBIDDEN") line += "-";
        else if (e?.code === "INTERNAL_SERVER_ERROR") { line += "S"; errors.push(`${p} (${w}): ${String(e?.message).slice(0, 120)}`); }
        else line += "S"; // passou do controle de acesso e parou na validação ou na regra de negócio
      }
    }
    out[p] = line;
  }
  if (process.env.PERMISSOES_ATUALIZAR) fs.writeFileSync(SNAP, JSON.stringify({ ordem: WHO.join(" "), procedimentos: out }, null, 1) + "\n");
  const snap = JSON.parse(fs.readFileSync(SNAP, "utf8")).procedimentos as Record<string, string>;
  const diffs = [...new Set([...Object.keys(snap), ...Object.keys(out)])].filter((k) => snap[k] !== out[k]).map((k) => `${k}: aprovado ${snap[k] ?? "(não existia)"} → atual ${out[k] ?? "(removido)"}`);
  assert.deepEqual(diffs, [], `Acesso mudou (ordem: ${WHO.join(" ")}):\n${diffs.join("\n")}`);
  assert.deepEqual(errors, [], "erro interno com entrada vazia");
});
