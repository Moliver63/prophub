/** Hierarquia e vínculo cliente → assessor (pedido de 23/12/2026). Dados de teste. */
import { test, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "prophub-hier-"));
process.env.PGLITE_PATH = path.join(dir, "db");
process.env.JWT_SECRET ??= "test-secret-test-secret-1234567890";
delete process.env.DATABASE_URL;
delete process.env.RESEND_API_KEY;

let M: any;
const req = { ip: "127.0.0.1", headers: {} } as any;
const caller = (u: any) => M.appRouter.createCaller({ req, res: {} as any, user: u });
const U: Record<string, any> = {};

before(async () => {
  const dbm = await import("../db"); await dbm.initDb();
  const s = await import("../schema"); const r = await import("../_core/router");
  M = { db: dbm.db, s, appRouter: r.appRouter };
  const mk = async (email: string, role: string, extra: any = {}) => (await M.db.insert(s.users).values({ email, name: email.split("@")[0], passwordHash: "x", role, emailVerifiedAt: new Date(), ...extra }).returning())[0];
  U.master = await mk("master@h.local", "master"); U.socio = await mk("socio@h.local", "socio"); U.ass = await mk("ass@h.local", "assessor");
  U.corr = await mk("corr@h.local", "correspondente"); U.cli = await mk("cli@h.local", "cliente"); U.pend = await mk("pend@h.local", "cliente", { approved: false });
});

test("sócio não vê nem mexe na hierarquia, nos vínculos nem na Partnership", async () => {
  await assert.rejects(() => caller(U.socio).hierarchy.map(), /restrito ao Master/);
  await assert.rejects(() => caller(U.socio).hierarchy.link({ userId: U.cli.id, advisorId: U.ass.id }), /restrito ao Master/);
  await assert.rejects(() => caller(U.socio).partnership.get(), /restrito ao Master/);
  await assert.rejects(() => caller(U.socio).admin.users(), /restrito ao Master/);
});

test("Master vincula cliente a assessor; correspondente não recebe vínculo", async () => {
  await assert.rejects(() => caller(U.master).hierarchy.link({ userId: U.cli.id, advisorId: U.corr.id }), /perfil Assessor/);
  await assert.rejects(() => caller(U.master).hierarchy.link({ userId: U.ass.id, advisorId: U.ass.id }), /Só contas de cliente/);
  const r = await caller(U.master).hierarchy.link({ userId: U.cli.id, advisorId: U.ass.id });
  assert.equal(r.changed, true);
  const rows = (await M.db.select().from(M.s.hubClients)).filter((c: any) => c.userId === U.cli.id);
  assert.equal(rows.length, 1); assert.equal(rows[0].advisorId, U.ass.id);
  const map = await caller(U.master).hierarchy.map();
  assert.equal(map.order[0], "master");
  assert.equal(map.levels.find((l: any) => l.role === "assessor").people[0].carteira, 1);
  // o assessor passa a ver o cliente na carteira
  const mine = await caller(U.ass).hub.overview();
  assert.ok(mine.clients.some((c: any) => c.email === "cli@h.local"));
});

test("aprovar cliente exige assessor quando há assessor ativo", async () => {
  await assert.rejects(() => caller(U.master).admin.approveUser({ id: U.pend.id, role: "cliente" }), /Escolha o assessor/);
  await caller(U.master).admin.approveUser({ id: U.pend.id, role: "cliente", advisorId: U.ass.id });
  const rows = (await M.db.select().from(M.s.hubClients)).filter((c: any) => c.userId === U.pend.id);
  assert.equal(rows[0].advisorId, U.ass.id);
});

test("ordem da hierarquia: Master sempre no topo", async () => {
  await assert.rejects(() => caller(U.master).hierarchy.setOrder({ order: ["socio", "master", "assessor", "analista", "correspondente", "indicador", "cliente"] }), /Master é sempre/);
  await caller(U.master).hierarchy.setOrder({ order: ["master", "socio", "analista", "assessor", "correspondente", "indicador", "cliente"] });
  assert.equal((await caller(U.master).hierarchy.map()).order[2], "analista");
});
