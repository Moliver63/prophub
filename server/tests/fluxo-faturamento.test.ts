/** Fluxo demanda → fechamento → faturamento: cada passo precisa refletir nos outros. Dados de teste. */
import { test, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "prophub-fluxo-"));
process.env.PGLITE_PATH = path.join(dir, "db"); process.env.JWT_SECRET ??= "test-secret-test-secret-1234567890";
delete process.env.DATABASE_URL; delete process.env.RESEND_API_KEY;
let M: any; const U: Record<string, any> = {}; const R: Record<string, any> = {};
const req = { ip: "127.0.0.1", headers: {} } as any;
const caller = (u: any) => M.appRouter.createCaller({ req, res: {} as any, user: u });
const wait = () => new Promise((r) => setTimeout(r, 500));
const mkD = async (n: string, extra: any = {}) => (await M.db.insert(M.s.demands).values({ protocol: `PH-F${n}`, profile: "PJ", services: ["cambio"], payload: {}, contactName: "C" + n, contactEmail: `f${n}@x.com`, companyOrPerson: "Empresa " + n, amount: "100000", ...extra }).returning())[0];
const stageOf = async (id: number) => (await M.db.select().from(M.s.demands)).find((x: any) => x.id === id).stage;

before(async () => {
  const dbm = await import("../db"); await dbm.initDb();
  const s = await import("../schema"); const r = await import("../_core/router");
  M = { db: dbm.db, s, appRouter: r.appRouter };
  U.master = (await M.db.insert(s.users).values({ email: "m@f.local", name: "M", passwordHash: "x", role: "master" }).returning())[0];
  U.ind = (await M.db.insert(s.users).values({ email: "i@f.local", name: "Indic", passwordHash: "x", role: "indicador" }).returning())[0];
  R.ind = (await M.db.insert(s.indicators).values({ userId: U.ind.id, legalName: "Indic Ltda", document: "1", pixKey: "pix", code: "FIND1", commissionPct: "30", status: "ativo" }).returning())[0];
  R.pend = (await M.db.insert(s.indicators).values({ userId: U.ind.id, legalName: "Pend Ltda", document: "2", pixKey: "pix2", code: "FIND2", commissionPct: "30", status: "pendente" }).returning())[0];
});

test("mover para Fechado sem fechamento avisa que não entra no faturamento", async () => {
  const d = await mkD("A");
  const r = await caller(U.master).admin.moveStage({ id: d.id, stage: "fechado" });
  assert.equal(r.needsClosing, true);
  assert.equal((await caller(U.master).admin.dashboard()).closings, 0);
  assert.equal((await caller(U.master).admin.moveStage({ id: d.id, stage: "analise" })).needsClosing, false);
});

test("lançar o fechamento leva a demanda para Fechado e atualiza dashboard, Base CRM e Financeiro", async () => {
  const d = await mkD("B", { indicatorId: R.ind.id }); R.dB = d;
  const r = await caller(U.master).admin.addClosing({ reason: "Lançamento de teste", demandId: d.id, product: "Câmbio", clientName: "Empresa B", bank: "Banco X", currency: "USD", quantity: 10000, closingRate: 5.4, gross: 10000, taxes: 1000, expenses: 500 });
  assert.equal(Number(r.commission?.amount), 2550);
  assert.equal(r.commissionNote, null);
  assert.equal(await stageOf(d.id), "fechado");
  await wait();
  const dash = await caller(U.master).admin.dashboard();
  assert.equal(dash.closings, 1); assert.equal(dash.gross, 10000); assert.equal(dash.net, 8500);
  assert.equal(dash.resultAfterCommissions, 5950);
  const recs = await M.db.select().from(M.s.crmRecords);
  assert.ok(recs.some((x: any) => x.ref === `site:closing:${r.closing.id}` && x.kind === "cambio"));
  const pipe = recs.find((x: any) => x.ref === `site:demand:${d.id}`);
  assert.equal(pipe.data.workflowStage, "Finalizado");
  const fin = await caller(U.master).admin.revenueMonthly();
  assert.equal(fin.length, 1); assert.equal(fin[0].revenue, 10000); assert.equal(fin[0].margin, 8500); assert.equal(fin[0].commissions, 2550); assert.equal(fin[0].result, 5950);
});

test("indicador pendente: o fechamento explica por que não gerou comissão", async () => {
  const d = await mkD("C", { indicatorId: R.pend.id });
  const r = await caller(U.master).admin.addClosing({ demandId: d.id, product: "Seguro", clientName: "Empresa C", gross: 2000, taxes: 0, expenses: 0 });
  assert.equal(r.commission, null);
  assert.match(r.commissionNote ?? "", /Pend Ltda.*pendente/);
});

test("comissão de parceiro aparece na lista e conta no total a pagar", async () => {
  const [p] = await M.db.insert(M.s.partners).values({ name: "Parceiro Ref", kind: "comercial", products: ["cambio"], active: true } as any).returning();
  const [c] = await M.db.insert(M.s.closings).values({ product: "Câmbio", clientName: "X", gross: "1000", taxes: "0", expenses: "0" }).returning();
  await M.db.insert(M.s.commissions).values({ partyType: "parceiro", partnerId: p.id, closingId: c.id, pct: "10", netResult: "1000", amount: "100" });
  const list = await caller(U.master).admin.commissions();
  assert.ok(list.some((x: any) => x.legal_name === "Parceiro Ref" && x.party_type === "parceiro"));
  const due = (await caller(U.master).admin.dashboard()).commissionsDue;
  assert.equal(due.value, 2550 + 100); assert.equal(due.n, 2);
  const mine = list.find((x: any) => x.legal_name === "Parceiro Ref");
  await caller(U.master).admin.payCommission({ id: mine.id, status: "pago" });
  assert.equal((await caller(U.master).admin.dashboard()).commissionsDue.value, 2550);
});
