/**
 * Regressões da auditoria de 11/12/2026: concorrência cancelar x liquidar, fechamento manual duplicado,
 * margem negativa, limites de sanidade, segregação de funções, envio de resumo e custo na liquidação.
 * Os percentuais e alíquotas daqui são dados de teste, não condições reais.
 */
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

let M: any; // módulos carregados depois do env
let staff: any, staff2: any, clientUser: any, otherUser: any, master: any;
let instId: number, refPartnerId: number, indicatorId: number, clientId: number;

const future = (min: number) => new Date(Date.now() + min * 60_000).toISOString();
const req = { ip: "127.0.0.1", headers: {} } as any;
const caller = (user: any) => M.appRouter.createCaller({ req, res: {} as any, user });

before(async () => {
  const dbm = await import("../db");
  await dbm.initDb();
  // estes cenários usam alíquota digitada; a trava do IOF/IR (ligada por padrão) tem teste próprio em banco.test.ts
  await dbm.db.insert((await import("../schema")).appSettings).values({ key: "fx_rules", value: { requireTaxRule: false, restrictManualFx: false, requireBankReference: false }, updatedBy: "teste" });
  const schema = await import("../schema");
  const router = await import("../_core/router");
  const proposals = await import("../_core/hub/proposals");
  M = { db: dbm.db, s: schema, appRouter: router.appRouter, proposals };
  const { db } = M; const { users, partners, hubClients, indicators, commissionRules } = schema;
  const mk = async (email: string, role: string) => (await db.insert(users).values({ email, name: email.split("@")[0], passwordHash: "x", role }).returning())[0];
  master = await mk("master@teste.local", "master");
  staff = await mk("ana@teste.local", "analista");
  staff2 = await mk("bia@teste.local", "analista");
  clientUser = await mk("cliente@teste.local", "cliente");
  otherUser = await mk("outro@teste.local", "cliente");
  const indUser = await mk("ind@teste.local", "indicador");
  instId = (await db.insert(partners).values({ name: "Instituição Teste", kind: "banco", roles: ["instituicao"], products: ["cambio"], connectorMode: "manual", active: false, config: {} }).returning())[0].id;
  refPartnerId = (await db.insert(partners).values({ name: "Parceiro Comercial Teste", kind: "parceiro_b2b", roles: ["parceiro"], products: [], connectorMode: "manual", active: true, config: {} }).returning())[0].id;
  indicatorId = (await db.insert(indicators).values({ userId: indUser.id, legalName: "Indicador Teste", document: "000", code: "IND-T", commissionPct: "30", status: "ativo" } as any).returning())[0].id;
  clientId = (await db.insert(hubClients).values({ name: "Cliente Teste", email: clientUser.email, userId: clientUser.id, indicatorId, referralPartnerId: refPartnerId }).returning())[0].id;
  await db.insert(commissionRules).values([
    { partyType: "parceiro", partnerId: refPartnerId, product: "*", pct: "10", base: "margem_operacional", createdBy: "teste" },
    { partyType: "indicador", indicatorId, product: "Câmbio", pct: "20", base: "margem_operacional", createdBy: "teste" },
  ]);
});

let seq = 0;
async function newInquiry(params: Record<string, unknown> = {}) {
  const { db } = M; const { inquiries } = M.s;
  const [inq] = await db.insert(inquiries).values({
    protocol: `A-${Date.now()}-${++seq}`, product: "cambio", clientId, createdBy: clientUser.id, requestMode: "manual", requestKey: `a${seq}-${Date.now()}`,
    params: { direction: "saida", currency: "USD", amountForeign: 10000, purpose: "Teste", ...params }, prefsSnapshot: {}, sharedWithClient: true, referenceRate: { symbol: "USD", buy: 5.1, sell: 5.2, refDate: "2026-12-11", source: "teste" },
  }).returning();
  return inq;
}
const proposal = (inquiryId: number, o: Record<string, unknown> = {}) => ({
  inquiryId, institutionId: instId, sourceReference: "REF", costRate: 5.2, clientRate: 5.25, iofPct: 1.1, irPct: 0 as const,
  institutionFeesBrl: 80, passedFeesBrl: 50, settlementDays: 1, validUntil: future(120), nature: { code: "46978", usdEquivalent: 10000 }, ...o,
});
async function confirmed() {
  const inq = await newInquiry();
  const v = await caller(staff).hub.saveProposal(proposal(inq.id));
  await caller(clientUser).hub.confirm({ inquiryId: inq.id, versionId: v.versionId, accept: true });
  return { inq, v };
}
/** fechada com a instituição: o fechamento já existe (manual operacional, item 8) */
async function contracted() {
  const r = await confirmed();
  await caller(staff).hub.advance({ inquiryId: r.inq.id, to: "contratada", bankReference: `BX-${r.inq.id}` });
  return r;
}
const { eq } = await import("drizzle-orm");

test("cancelar (estorno) e liquidar ao mesmo tempo: nunca fica cancelada com fechamento valendo nem comissão a pagar", async () => {
  for (let i = 0; i < 8; i++) {
    const { inq } = await contracted();
    const rs = await Promise.allSettled([caller(staff).hub.advance({ inquiryId: inq.id, to: "liquidada" }), caller(master).hub.advance({ inquiryId: inq.id, to: "cancelada", note: "Cliente desistiu antes da liquidação" })]);
    const [op] = await M.db.select().from(M.s.operations).where(eq(M.s.operations.inquiryId, inq.id));
    const cl = await M.db.select().from(M.s.closings).where(eq(M.s.closings.inquiryId, inq.id));
    const cm = cl.length ? await M.db.select().from(M.s.commissions).where(eq(M.s.commissions.closingId, cl[0].id)) : [];
    assert.equal(rs.filter((r) => r.status === "fulfilled").length, 1, "exatamente uma das duas vence");
    assert.equal(cl.length, 1, "o fechamento nasce no fechamento com a instituição e nunca é apagado");
    if (op.status === "cancelada") { assert.ok(cl[0].reversedAt, "estornado"); assert.ok(cm.every((c: any) => c.status !== "a_pagar")); }
    else { assert.equal(op.status, "liquidada"); assert.equal(cl[0].reversedAt, null); }
  }
});

test("cancelar depois do fechamento é estorno: só o Master, com motivo", async () => {
  const { inq } = await contracted();
  await assert.rejects(caller(staff).hub.advance({ inquiryId: inq.id, to: "cancelada", note: "qualquer motivo" }), /Master/);
  await assert.rejects(caller(master).hub.advance({ inquiryId: inq.id, to: "cancelada" }), /motivo/);
  await caller(master).hub.advance({ inquiryId: inq.id, to: "cancelada", note: "Instituição desfez a operação" });
  const [c] = await M.db.select().from(M.s.closings).where(eq(M.s.closings.inquiryId, inq.id));
  assert.ok(c.reversedAt); assert.equal(c.reverseReason, "Instituição desfez a operação");
});

test("fechamento manual idêntico não duplica fechamento nem comissão", async () => {
  const { db } = M;
  const [dem] = await db.insert(M.s.demands).values({ protocol: `D-${Date.now()}`, profile: "PF", services: ["cambio"], payload: {}, contactName: "x", contactEmail: "x@x.com", indicatorId } as any).returning();
  const input = { demandId: dem.id, product: "Câmbio", clientName: "Cliente Manual", bank: "Banco X", gross: 1000, taxes: 100, expenses: 100 };
  const rs = await Promise.allSettled([caller(staff).admin.addClosing(input), caller(staff2).admin.addClosing(input)]);
  assert.equal(rs.filter((r) => r.status === "fulfilled").length, 1);
  assert.match(String((rs.find((r) => r.status === "rejected") as any).reason.message), /idêntico/);
  const cl = await db.select().from(M.s.closings).where(eq(M.s.closings.demandId, dem.id));
  assert.equal(cl.length, 1);
  assert.equal((await db.select().from(M.s.commissions).where(eq(M.s.commissions.closingId, cl[0].id))).length, 1);
  // outro lançamento igual, de propósito, é permitido com a confirmação explícita
  const again = await caller(staff).admin.addClosing({ ...input, allowDuplicate: true });
  assert.ok(again.closing.id !== cl[0].id);
  // valores diferentes não são duplicidade
  await caller(staff).admin.addClosing({ ...input, gross: 1001 });
});

test("margem negativa só com autorização do master", async () => {
  const inq = await newInquiry();
  const loss = proposal(inq.id, { clientRate: 5.1, costRate: 5.2 });
  await assert.rejects(caller(staff).hub.saveProposal(loss), /margem operacional negativa/);
  await assert.rejects(caller(staff).hub.saveProposal({ ...loss, allowLoss: true }), /margem operacional negativa/, "analista não autoriza prejuízo");
  await assert.rejects(caller(master).hub.saveProposal(loss), /margem operacional negativa/, "master precisa marcar a autorização");
  const ok = await caller(master).hub.saveProposal({ ...loss, allowLoss: true });
  assert.ok(ok.versionId);
});

test("limites de sanidade: IOF alto demais e tarifas maiores que o valor", async () => {
  const inq = await newInquiry();
  await assert.rejects(caller(staff).hub.saveProposal(proposal(inq.id, { iofPct: 99.99 })), /IOF acima/);
  const ent = await newInquiry({ direction: "entrada", amountForeign: 10 });
  await assert.rejects(caller(staff).hub.saveProposal(proposal(ent.id, { clientRate: 5.0, costRate: 4.9, passedFeesBrl: 500, institutionFeesBrl: 0, nature: { code: "46978", usdEquivalent: 10 } })), /tarifas repassadas superam/);
});

test("segregação de funções: analista não altera tributos, origem de comissão nem custos diretos", async () => {
  const tax = { purpose: "Teste auditoria", direction: "saida" as const, iofPct: 0.38, irPct: 0 as const, active: true };
  await assert.rejects(caller(staff).hub.saveTaxRate(tax), /restrito ao Master/);
  assert.ok((await caller(master).hub.saveTaxRate(tax)).id);
  await assert.rejects(caller(staff).hub.setClientReferral({ clientId, indicatorId, referralPartnerId: refPartnerId }), /restrito ao Master/);
  assert.deepEqual(await caller(master).hub.setClientReferral({ clientId, indicatorId, referralPartnerId: refPartnerId }), { ok: true });
  const { inq } = await confirmed();
  await assert.rejects(caller(staff).hub.advance({ inquiryId: inq.id, to: "contratada", otherDirectCostsBrl: 5000 }), /Só o master/);
  assert.ok((await caller(master).hub.advance({ inquiryId: inq.id, to: "contratada", otherDirectCostsBrl: 5000 })).ok);
});

test("tabela de alíquotas para o cliente não expõe quem editou nem a nota interna", async () => {
  await caller(master).hub.saveTaxRate({ purpose: "Com nota", direction: "saida", iofPct: 1, irPct: 0, note: "nota interna", active: true });
  const c = await caller(clientUser).hub.taxRates();
  assert.ok(c.length > 0);
  for (const r of c) { assert.equal(r.updatedBy, null); assert.equal(r.note, null); }
  const s = await caller(staff).hub.taxRates();
  assert.ok(s.some((r: any) => r.updatedBy));
});

test("cliente só envia o resumo da oferta para o próprio e-mail", async () => {
  const inq = await newInquiry();
  const v = await caller(staff).hub.saveProposal(proposal(inq.id));
  const [ver] = await M.db.select().from(M.s.proposalVersions).where(eq(M.s.proposalVersions.id, v.versionId));
  await assert.rejects(caller(clientUser).hub.share({ inquiryId: inq.id, offerId: ver.offerId, channel: "email", recipient: "terceiro@externo.com" }), /próprio e-mail/);
  const own = await caller(clientUser).hub.share({ inquiryId: inq.id, offerId: ver.offerId, channel: "email" });
  assert.ok(own.status);
  const st = await caller(staff).hub.share({ inquiryId: inq.id, offerId: ver.offerId, channel: "email", recipient: "cliente2@externo.com" });
  assert.ok(st.status);
});

test("proposta firme de API sem taxa de custo: o fechamento exige o custo e não fica sem margem", async () => {
  const { inq, v } = await confirmed();
  await M.db.update(M.s.proposalVersions).set({ costRate: null }).where(eq(M.s.proposalVersions.id, v.versionId));
  await assert.rejects(caller(master).hub.advance({ inquiryId: inq.id, to: "contratada" }), /taxa de custo/);
  const [still] = await M.db.select().from(M.s.operations).where(eq(M.s.operations.inquiryId, inq.id));
  assert.equal(still.status, "confirmada_cliente", "a operação continua aguardando o fechamento");
  await assert.rejects(caller(staff).hub.advance({ inquiryId: inq.id, to: "contratada", costRate: 5.2 }), /Só o master/);
  const r = await caller(master).hub.advance({ inquiryId: inq.id, to: "contratada", costRate: 5.2 });
  const [c] = await M.db.select().from(M.s.closings).where(eq(M.s.closings.id, r.closingId));
  assert.ok(c.operatingMargin != null && Number(c.operatingMargin) > 0);
  assert.equal(Number(c.coverRate), 5.2);
});
