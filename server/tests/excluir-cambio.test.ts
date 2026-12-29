/** Excluir câmbio: só o Master, na rota; cópia completa na auditoria; nada mais é tocado. Dados fictícios. */
import { test, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { getHTTPStatusCodeFromError } from "@trpc/server/http";

process.env.PGLITE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "prophub-excluir-")), "db");
process.env.JWT_SECRET ??= "test-secret-test-secret-1234567890";
delete process.env.DATABASE_URL; delete process.env.RESEND_API_KEY;

let M: any; const U: Record<string, any> = {};
const as = (u: any) => M.router.createCaller({ req: { ip: "127.0.0.1", headers: {} } as any, res: {} as any, user: u });
let n = 0;
const rec = async (kind: string, source: string, data: Record<string, any>) =>
  (await M.db.insert(M.s.crmRecords).values({ kind, ref: `t${++n}`, line: n, name: data.name, data, source }).returning())[0];
const all = async () => (await M.db.select().from(M.s.crmRecords)).map((r: any) => r.id).sort((a: number, b: number) => a - b);

before(async () => {
  const dbm = await import("../db"); await dbm.initDb();
  M = { db: dbm.db, s: await import("../schema"), router: (await import("../_core/router")).appRouter };
  for (const role of ["master", "socio", "analista", "assessor", "correspondente", "indicador", "cliente"])
    U[role] = (await M.db.insert(M.s.users).values({ email: `${role}@ex.local`, name: role, passwordHash: "x", role, approved: true, emailVerifiedAt: new Date() }).returning())[0];
});

test("perfil que não é Master recebe 403 e o registro fica", async () => {
  const r = await rec("cambio", "planilha", { name: "Cliente Teste", date: "Pipe" });
  for (const role of Object.keys(U).filter((k) => k !== "master"))
    await assert.rejects(as(U[role]).crm.remove({ id: r.id }), (e: any) => getHTTPStatusCodeFromError(e) === 403, role);
  await assert.rejects(as(null).crm.remove({ id: r.id }), (e: any) => getHTTPStatusCodeFromError(e) === 401);
  assert.ok((await all()).includes(r.id));
});

test("Master exclui só o câmbio pedido e a auditoria guarda o registro completo", async () => {
  const data = { name: "Cliente Teste", date: "Declinado", currency: "USD", quantity: 10, bank: "Banco", side: "saída", rate: 0, coverage: 0, total: 0, net: 0 };
  const alvo = await rec("cambio", "planilha", data);
  await rec("cambio", "planilha", { ...data, date: "2026-01-02" }); await rec("pipe", "planilha", { name: "Cliente Teste", area: "Câmbio" }); await rec("client", "planilha", { name: "Cliente Teste" });
  const antes = await all();
  await as(U.master).crm.remove({ id: alvo.id });
  assert.deepEqual(await all(), antes.filter((i: number) => i !== alvo.id));
  const log = (await M.db.select().from(M.s.auditLog)).filter((l: any) => l.action === "crm.remove" && l.entityId === String(alvo.id));
  assert.equal(log.length, 1); assert.equal(log[0].actor, "master@ex.local"); assert.equal(log[0].meta.perfil, "master"); assert.ok(log[0].createdAt);
  assert.deepEqual(log[0].meta.registro, JSON.parse(JSON.stringify(alvo)));
});

test("câmbio do site e registro da planilha de outro tipo continuam sem exclusão", async () => {
  for (const [k, s] of [["cambio", "site"], ["pipe", "planilha"], ["client", "planilha"]]) {
    const r = await rec(k, s, { name: "Cliente Teste" });
    await assert.rejects(as(U.master).crm.remove({ id: r.id }), (e: any) => e.code === "BAD_REQUEST");
    assert.ok((await all()).includes(r.id));
  }
});
