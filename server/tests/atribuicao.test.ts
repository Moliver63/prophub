/** Atribuição de demanda a assessor ou analista pelo Master. Dados de teste. */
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

let M: any; let demandId: number; let otherDemandId: number;
const req = { ip: "127.0.0.1", headers: {} } as any;
const caller = (u: any) => M.appRouter.createCaller({ req, res: {} as any, user: u });
const U: Record<string, any> = {};

before(async () => {
  const dbm = await import("../db"); await dbm.initDb();
  const s = await import("../schema"); const r = await import("../_core/router");
  M = { db: dbm.db, s, appRouter: r.appRouter };
  const mk = async (email: string, role: string, extra: any = {}) => (await M.db.insert(s.users).values({ email, name: email.split("@")[0], passwordHash: "x", role, ...extra }).returning())[0];
  U.master = await mk("master@t.local", "master"); U.ana = await mk("ana@t.local", "analista"); U.ass = await mk("ass@t.local", "assessor"); U.ass2 = await mk("ass2@t.local", "assessor");
  U.off = await mk("off@t.local", "assessor", { active: false }); U.cli = await mk("cli@t.local", "cliente");
  const mkD = async (n: string) => (await M.db.insert(s.demands).values({ protocol: `PH-${n}`, profile: "PJ", services: ["cambio"], payload: { notes: "Quer cotar dólar", kyc: { cnpj: "SEGREDO-KYC" } }, contactName: "Contato " + n, contactEmail: `c${n}@x.com`, companyOrPerson: "Empresa " + n }).returning())[0].id;
  demandId = await mkD("1"); otherDemandId = await mkD("2");
});

test("só o Master atribui, e só a assessor ou analista ativo", async () => {
  await assert.rejects(() => caller(U.ana).admin.assignDemand({ id: demandId, assessorId: U.ass.id }), /restrito ao Master/);
  await assert.rejects(() => caller(U.master).admin.assignDemand({ id: demandId, assessorId: U.cli.id }), /assessor ou analista ativo/);
  await assert.rejects(() => caller(U.master).admin.assignDemand({ id: demandId, assessorId: U.off.id }), /assessor ou analista ativo/);
  await assert.rejects(() => caller(U.master).admin.assignDemand({ id: 99999, assessorId: U.ass.id }), /não encontrada/);
  const r = await caller(U.master).admin.assignDemand({ id: demandId, assessorId: U.ass.id });
  assert.equal(r.changed, true);
  assert.equal((await caller(U.master).admin.assignDemand({ id: demandId, assessorId: U.ass.id })).changed, false);
  const d = (await M.db.select().from(M.s.demands)).find((x: any) => x.id === demandId);
  assert.equal(d.assessorId, U.ass.id); assert.equal(d.assignedBy, "master@t.local"); assert.ok(d.assignedAt);
  const staff = await caller(U.master).admin.assignableStaff();
  assert.deepEqual(staff.map((x: any) => x.email).sort(), ["ana@t.local", "ass2@t.local", "ass@t.local"]);
});

test("o assessor vê só as próprias demandas, sem KYC, e não mexe nas dos outros", async () => {
  const mine = await caller(U.ass).admin.myDemands();
  assert.equal(mine.length, 1);
  const d = await caller(U.ass).admin.myDemand({ id: demandId });
  assert.equal(d.clientNote, "Quer cotar dólar");
  assert.ok(!JSON.stringify(d).includes("SEGREDO-KYC"));
  await assert.rejects(() => caller(U.ass).admin.myDemand({ id: otherDemandId }), /não encontrada para você/);
  await assert.rejects(() => caller(U.ass2).admin.myDemand({ id: demandId }), /não encontrada para você/);
  assert.equal((await caller(U.ass2).admin.myDemands()).length, 0);
  await assert.rejects(() => caller(U.cli).admin.myDemands(), /restrito à equipe/);
  await assert.rejects(() => caller(U.ass).admin.pipeline(), /restrito à equipe/);
  await assert.rejects(() => caller(U.ass).admin.demand({ id: demandId }), /restrito à equipe/);
});

test("reatribuir troca o responsável, remover limpa, e o pipeline mostra o nome", async () => {
  await caller(U.master).admin.assignDemand({ id: demandId, assessorId: U.ana.id });
  assert.equal((await caller(U.ass).admin.myDemands()).length, 0);
  assert.equal((await caller(U.ana).admin.myDemands()).length, 1);
  const p = (await caller(U.master).admin.pipeline()).find((x: any) => x.id === demandId);
  assert.equal(p.assessorName, "ana");
  assert.equal((await caller(U.ana).admin.demand({ id: demandId })).assessorName, "ana");
  await caller(U.master).admin.assignDemand({ id: demandId, assessorId: null });
  const [d] = (await M.db.select().from(M.s.demands)).filter((x: any) => x.id === demandId);
  assert.equal(d.assessorId, null); assert.equal(d.assignedAt, null);
  const trail = await M.db.select().from(M.s.auditLog);
  assert.ok(trail.some((a: any) => a.action === "demand.assign") && trail.some((a: any) => a.action === "demand.unassign"));
  const log = await caller(U.master).admin.mailLog({ q: "ana@t.local" });
  assert.ok(log.rows.some((m: any) => /atribuída a você/.test(m.subject)));
});
