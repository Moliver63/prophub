/** Travas do câmbio lançado à mão e da liquidação. Dados fictícios. */
import { test, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";

process.env.PGLITE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "prophub-travas-")), "db");
process.env.JWT_SECRET ??= "test-secret-test-secret-1234567890";
delete process.env.DATABASE_URL; delete process.env.RESEND_API_KEY;

let M: any; const U: Record<string, any> = {};
const as = (u: any) => M.router.createCaller({ req: { ip: "127.0.0.1", headers: {} } as any, res: {} as any, user: u });
const logs = async (action: string) => (await M.db.select().from(M.s.auditLog)).filter((l: any) => l.action === action);

before(async () => {
  const dbm = await import("../db"); await dbm.initDb();
  M = { db: dbm.db, s: await import("../schema"), router: (await import("../_core/router")).appRouter };
  for (const role of ["master", "socio"]) U[role] = (await M.db.insert(M.s.users).values({ email: `${role}@ex.local`, name: role, passwordHash: "x", role, approved: true, emailVerifiedAt: new Date() }).returning())[0];
});

test("fechamento de câmbio à mão: equipe barrada, Master com motivo; outros produtos livres", async () => {
  const fx = { product: "Câmbio", clientName: "Cliente Teste", gross: 100 };
  await assert.rejects(as(U.socio).admin.addClosing({ ...fx, reason: "motivo bem explicado" }), (e: any) => e.code === "FORBIDDEN");
  await assert.rejects(as(U.master).admin.addClosing(fx), /motivo/);
  assert.equal((await M.db.select().from(M.s.closings)).length, 0);
  await as(U.master).admin.addClosing({ ...fx, reason: "Boleta antiga enviada pelo banco" });
  assert.equal((await logs("closing.add"))[0].meta.motivo, "Boleta antiga enviada pelo banco");
  await as(U.socio).admin.addClosing({ product: "Seguro", clientName: "Cliente Teste", gross: 100 });
});

test("Base CRM: câmbio em negociação é livre; fechado só o Master, com motivo e antes/depois na auditoria", async () => {
  const { id } = await as(U.socio).crm.save({ kind: "cambio", data: { name: "Cliente Teste", quantity: 10 } });
  await as(U.socio).crm.save({ kind: "cambio", id, data: { quantity: 20 } });
  await assert.rejects(as(U.socio).crm.save({ kind: "cambio", id, data: { date: "2026-12-28" } }), (e: any) => e.code === "FORBIDDEN");
  await assert.rejects(as(U.socio).crm.save({ kind: "cambio", data: { name: "Outro", date: "2026-12-28" } }), (e: any) => e.code === "FORBIDDEN");
  await assert.rejects(as(U.master).crm.save({ kind: "cambio", id, data: { date: "2026-12-28" } }), /motivo/);
  await as(U.master).crm.save({ kind: "cambio", id, data: { date: "2026-12-28" }, reason: "Fechado por telefone" });
  await as(U.socio).crm.save({ kind: "cambio", id, data: { origin: "Equipe" } });
  await assert.rejects(as(U.socio).crm.save({ kind: "cambio", id, data: { quantity: 30 } }), (e: any) => e.code === "FORBIDDEN");
  const log = (await logs("crm.edit")).find((l: any) => l.meta.motivo === "Fechado por telefone");
  assert.deepEqual(log.meta.valores, { date: { antes: null, depois: "2026-12-28" } });
});

test("o Master pode desligar a trava, e a mudança fica na auditoria", async () => {
  await as(U.master).hub.saveFxRules({ requireBankApproval: false, requireConfirmedInstruction: false, restrictManualFx: false });
  await as(U.socio).admin.addClosing({ product: "Câmbio", clientName: "Outro Cliente", gross: 50 });
  assert.equal((await logs("fx_rules.save")).at(-1).meta.restrictManualFx, false);
});
