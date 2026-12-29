/**
 * Base de cálculo com banco real (PGlite): quem pode editar, histórico com antes e depois, conflito de versão
 * e o fechamento congelando os percentuais usados. Percentuais daqui são dados de teste.
 */
import { test, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "prophub-base-"));
process.env.PGLITE_PATH = path.join(dir, "db");
process.env.JWT_SECRET ??= "test-secret-test-secret-1234567890";
delete process.env.DATABASE_URL;
delete process.env.RESEND_API_KEY;

let M: any;
let master: any, staff: any, editor: any, clientUser: any;
let instId: number, partnerId: number, clientId: number;
const req = { ip: "127.0.0.1", headers: {} } as any;
const caller = (user: any) => M.appRouter.createCaller({ req, res: {} as any, user });
const future = (min: number) => new Date(Date.now() + min * 60_000).toISOString();

before(async () => {
  const dbm = await import("../db");
  await dbm.initDb();
  // estes cenários usam alíquota digitada; a trava do IOF/IR (ligada por padrão) tem teste próprio em banco.test.ts
  await dbm.db.insert((await import("../schema")).appSettings).values({ key: "fx_rules", value: { requireTaxRule: false, restrictManualFx: false, requireBankReference: false }, updatedBy: "teste" });
  const schema = await import("../schema");
  const router = await import("../_core/router");
  M = { db: dbm.db, s: schema, appRouter: router.appRouter };
  const { db } = M; const { users, partners, hubClients } = schema;
  const mk = async (email: string, role: string) => (await db.insert(users).values({ email, name: email.split("@")[0], passwordHash: "x", role }).returning())[0];
  master = await mk("master@base.local", "master");
  staff = await mk("ana@base.local", "analista");
  editor = await mk("rod@base.local", "socio");
  clientUser = await mk("cliente@base.local", "cliente");
  instId = (await db.insert(partners).values({ name: "Banco Exemplo", kind: "banco", roles: ["instituicao"], products: ["cambio"], connectorMode: "manual", active: false, config: {} }).returning())[0].id;
  partnerId = (await db.insert(partners).values({ name: "Parceiro Exemplo", kind: "parceiro_b2b", roles: ["parceiro_b2b"], products: [], connectorMode: "manual", active: true, config: {} }).returning())[0].id;
  clientId = (await db.insert(hubClients).values({ name: "Cliente Exemplo", email: clientUser.email, userId: clientUser.id, referralPartnerId: partnerId }).returning())[0].id;
});

const fullBase = (o: Record<string, unknown> = {}) => ({
  houseTaxPct: 5, baseDiscountPct: 20, slice1Label: "Fatia 1", slice1Pct: 40, slice2Label: "Fatia 2", slice2Pct: 25,
  slice2Shares: [{ label: "Sócio A", pct: 50 }, { label: "Sócio B", pct: 50 }],
  institutions: { [String(instId)]: { bankSharePct: 60, feeBrl: null } },
  partners: { [String(partnerId)]: { commissionPct: 10, retentionPct: 0 } },
  ptaxReference: "dia" as const, defaultSpreadPct: null, ...o,
});

let seq = 0;
async function closeOne() {
  const { inquiries } = M.s;
  const [inq] = await M.db.insert(inquiries).values({
    protocol: `B-${Date.now()}-${++seq}`, product: "cambio", clientId, createdBy: clientUser.id, requestMode: "manual", requestKey: `b${seq}-${Date.now()}`,
    params: { direction: "saida", currency: "USD", amountForeign: 10000, purpose: "Teste" }, prefsSnapshot: {}, sharedWithClient: true, referenceRate: { symbol: "USD", buy: 5.1, sell: 5.2, refDate: "2026-12-11", source: "teste" },
  }).returning();
  const v = await caller(staff).hub.saveProposal({ inquiryId: inq.id, institutionId: instId, costRate: 5.2, clientRate: 5.25, iofPct: 1.1, irPct: 0, institutionFeesBrl: 0, passedFeesBrl: 0, settlementDays: 1, validUntil: future(120), nature: { code: "46978", usdEquivalent: 10000 } });
  await caller(clientUser).hub.confirm({ inquiryId: inq.id, versionId: v.versionId, accept: true });
  const r = await caller(master).hub.advance({ inquiryId: inq.id, to: "contratada", bankReference: `CT-${seq}` });
  const { eq } = await import("drizzle-orm");
  const [c] = await M.db.select().from(M.s.closings).where(eq(M.s.closings.id, r.closingId));
  return { closing: c, warning: r.warning as string | null };
}

test("só o Master e quem ele liberar abrem a Base de cálculo", async () => {
  await assert.rejects(caller(staff).calcBase.get(), /Master e de quem ele autorizar/);
  await assert.rejects(caller(editor).calcBase.get(), /Master e de quem ele autorizar/);
  await assert.rejects(caller(editor).calcBase.setEditor({ userId: editor.id, allow: true }), /restrito ao Master/);
  await caller(master).calcBase.setEditor({ userId: editor.id, allow: true });
  const { eq } = await import("drizzle-orm");
  const [fresh] = await M.db.select().from(M.s.users).where(eq(M.s.users.id, editor.id));
  editor = fresh;
  const g = await caller(editor).calcBase.get();
  assert.equal(g.version, 0);
  assert.equal(g.base.houseTaxPct, null, "repartição vem vazia");
  assert.equal(g.base.ptaxReference, "dia", "PTAX do dia, como hoje");
  assert.equal(g.current.defaultSpreadPct, 1);
  assert.ok(g.cadastro.institutions.some((i: any) => i.id === instId));
  assert.ok(g.cadastro.partners.some((p: any) => p.id === partnerId));
});

test("base vazia: o fechamento sai igual ao de hoje, sem aviso; a repartição só fica marcada como incompleta", async () => {
  const { closing, warning } = await closeOne();
  assert.equal(Number(closing.revenue), 500);
  assert.equal(closing.economics.calcSplit.ok, false);
  assert.ok(closing.economics.calcSplit.missing.includes("imposto da casa"));
  assert.ok(!/Base de cálculo/.test(warning ?? ""), "nenhum aviso novo por causa da base");
});

test("cotação automática: instituição sem spread próprio usa 1% como hoje; a base pode mudar esse valor", async () => {
  const { runConnector } = await import("../_core/hub/connectors");
  const p = (await M.db.insert(M.s.partners).values({ name: "Instituição Simulada", kind: "banco", roles: ["instituicao"], products: ["cambio"], connectorMode: "parametrizado", active: false, config: { cambio: { feeBrl: 0, feeForeign: 0, settlementDays: 1, validityMinutes: 15 } } }).returning())[0];
  const ctx = { request: { direction: "saida", currency: "USD", amountForeign: 1000 }, ref: { buy: 5, sell: 5, source: "teste" }, protocol: "T", tax: { iofPct: 0, irPct: 0 } } as any;
  const r1: any = await runConnector(p, ctx);
  const r6 = (n: number) => Math.round(n * 1e6) / 1e6;
  assert.equal(r1.type, "offer");
  assert.equal(r6(r1.quote.rate), 5.05);
  const comSpread = { ...p, config: { cambio: { ...p.config.cambio, spreadPct: 0.5 } } };
  assert.equal(r6(((await runConnector(comSpread, ctx)) as any).quote.rate), 5.025, "spread próprio da instituição continua valendo");
  const g = await caller(master).calcBase.get();
  await caller(master).calcBase.save({ base: { ...g.base, defaultSpreadPct: 2, institutions: {}, partners: {} } as any, expectedVersion: g.version });
  assert.equal(r6(((await runConnector(p, ctx)) as any).quote.rate), 5.1);
  const g2 = await caller(master).calcBase.get();
  await caller(master).calcBase.save({ base: { ...g2.base, defaultSpreadPct: null }, expectedVersion: g2.version });
});

test("gravar cria versão e histórico com antes e depois; versão velha é recusada", async () => {
  const v0 = (await caller(editor).calcBase.get()).version;
  const s1 = await caller(editor).calcBase.save({ base: fullBase(), expectedVersion: v0 });
  assert.equal(s1.version, v0 + 1);
  await assert.rejects(caller(master).calcBase.save({ base: fullBase({ houseTaxPct: 6 }), expectedVersion: v0 }), /alterada por rod@base.local/);
  const s2 = await caller(master).calcBase.save({ base: fullBase({ houseTaxPct: 6 }), expectedVersion: s1.version });
  assert.equal(s2.version, s1.version + 1);
  const h = await caller(editor).calcBase.history();
  assert.equal(h[0].version, s2.version);
  assert.equal(h[0].changedBy, "master@base.local");
  assert.deepEqual(h[0].changes, [{ field: "houseTaxPct", before: 5, after: 6 }]);
  await assert.rejects(caller(master).calcBase.save({ base: fullBase({ slice1Pct: 80 }), expectedVersion: s2.version }), /mais de 100/);
});

test("fechamento congela os percentuais usados; mudança depois não mexe nele", async () => {
  const vb = (await caller(master).calcBase.get()).version;
  await caller(master).calcBase.save({ base: fullBase(), expectedVersion: vb });
  const { closing } = await closeOne();
  const cs = closing.economics.calcSplit;
  assert.equal(cs.ok, true);
  // spread (5,25 − 5,20) × 10.000 = 500; × 60% = 300; − 5% = 285; base × 0,80 = 228
  assert.equal(cs.houseProfit, 285);
  assert.equal(cs.base, 228);
  assert.equal(cs.partner.gross, 22.8);
  assert.equal(cs.used.baseVersion, vb + 1);
  await caller(master).calcBase.save({ base: fullBase({ houseTaxPct: 10 }), expectedVersion: vb + 1 });
  const { eq } = await import("drizzle-orm");
  const [again] = await M.db.select().from(M.s.closings).where(eq(M.s.closings.id, closing.id));
  assert.equal(again.economics.calcSplit.used.houseTaxPct, 5);
});

test("simulação usa o que está na tela, sem gravar", async () => {
  const r = await caller(editor).calcBase.simulate({ spread: 1000, institutionId: instId, partnerId: null, base: fullBase({ institutions: { [String(instId)]: { bankSharePct: 40, feeBrl: null } } }) });
  assert.equal(r.ok, true);
  assert.equal((r as any).houseProfit, 380);
  const g = await caller(editor).calcBase.get();
  assert.equal(g.base.institutions[instId].bankSharePct, 60);
});
