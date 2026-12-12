/** Novo master com senha provisória (troca obrigatória) e histórico de e-mails. Dados de teste, nada real. */
import { test, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "prophub-test-"));
process.env.PGLITE_PATH = path.join(dir, "db");
process.env.JWT_SECRET ??= "test-secret-test-secret-1234567890";
delete process.env.DATABASE_URL;
delete process.env.RESEND_API_KEY;

let M: any;
const req = { ip: "127.0.0.1", headers: {} } as any;
const caller = (user: any) => M.appRouter.createCaller({ req, res: { cookie() {}, clearCookie() {} } as any, user });
const fresh = async (email: string) => (await M.db.select().from(M.s.users).where(M.eq(M.s.users.email, email)))[0];

before(async () => {
  const dbm = await import("../db");
  await dbm.initDb();
  const schema = await import("../schema");
  const router = await import("../_core/router");
  const { eq } = await import("drizzle-orm");
  const { hashPassword } = await import("../_core/auth");
  M = { db: dbm.db, s: schema, appRouter: router.appRouter, eq, hashPassword };
  await M.db.insert(schema.users).values({ email: "master@teste.local", name: "Master", passwordHash: "x", role: "master" });
  await M.db.insert(schema.users).values({ email: "ana@teste.local", name: "Ana", passwordHash: "x", role: "analista" });
});

test("master cria outro master com troca obrigatória: bloqueia o sistema até trocar a senha", async () => {
  const boss = await fresh("master@teste.local");
  await caller(boss).admin.createStaff({ name: "Admin Dois", email: "Admin2@Teste.local", password: "provisoria-123", role: "master" });
  let u = await fresh("admin2@teste.local");
  assert.equal(u.role, "master");
  assert.equal(u.mustChangePassword, true);
  // bloqueado em qualquer área da equipe
  await assert.rejects(() => caller(u).admin.users(), /Troque a senha provisória/);
  // mas consegue ver a própria conta e trocar a senha
  assert.equal((await caller(u).auth.me())?.mustChangePassword, true);
  await assert.rejects(() => caller(u).auth.changePassword({ current: "provisoria-123", password: "provisoria-123" }), /diferente da atual/);
  await caller(u).auth.changePassword({ current: "provisoria-123", password: "senha-nova-456" });
  u = await fresh("admin2@teste.local");
  assert.equal(u.mustChangePassword, false);
  assert.ok((await caller(u).admin.users()).length >= 3);
});

test("sem troca obrigatória (mustChange false) a conta nasce liberada", async () => {
  const boss = await fresh("master@teste.local");
  await caller(boss).admin.createStaff({ name: "Admin Tres", email: "admin3@teste.local", password: "provisoria-123", role: "master", mustChange: false });
  const u = await fresh("admin3@teste.local");
  assert.equal(u.mustChangePassword, false);
  assert.ok(Array.isArray(await caller(u).admin.users()));
});

test("analista não cria conta nem vê o histórico de e-mails", async () => {
  const ana = await fresh("ana@teste.local");
  await assert.rejects(() => caller(ana).admin.createStaff({ name: "X", email: "x@teste.local", password: "provisoria-123", role: "master" }), /restrito ao Master/);
  await assert.rejects(() => caller(ana).admin.mailLog({}), /restrito ao Master/);
});

test("histórico de e-mails registra envios sem guardar o corpo", async () => {
  const { sendMail } = await import("../_core/integrations/notify");
  await sendMail("cliente@exemplo.com", "Assunto de teste", "<p>link secreto https://x/reset/TOKEN</p>");
  const boss = await fresh("master@teste.local");
  const r = await caller(boss).admin.mailLog({ q: "cliente@exemplo" });
  assert.equal(r.rows.length, 1);
  assert.equal(r.rows[0].status, "simulado");
  assert.equal(r.rows[0].subject, "Assunto de teste");
  assert.ok(!JSON.stringify(r.rows[0]).includes("TOKEN"));
  assert.ok((r.last7.simulado ?? 0) >= 1);
  const none = await caller(boss).admin.mailLog({ status: "falhou" });
  assert.equal(none.rows.length, 0);
});
