/** Respostas da operação em 29/12/2026: IR só na saída, pela maior entre taxa do cliente e PTAX de venda D-2; % do spread por banco; operação sem imposto; enquadramento manual. Percentuais fictícios. */
import { test, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { eq } from "drizzle-orm";
import { EMPTY_BASE } from "../../shared/calcbase";

process.env.PGLITE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "prophub-eduardo-")), "db");
process.env.JWT_SECRET ??= "test-secret-test-secret-1234567890";
process.env.FX_REF_OVERRIDE = "USD=5.40";
delete process.env.DATABASE_URL; delete process.env.RESEND_API_KEY;

let M: any; const U: Record<string, any> = {}; let bankA: number, bankB: number, clientId: number, seq = 0;
const as = (u: any) => M.router.createCaller({ req: { ip: "127.0.0.1", headers: {} } as any, res: {} as any, user: u });
const P = "Serviços e assinaturas";

before(async () => {
  const dbm = await import("../db"); await dbm.initDb();
  M = { db: dbm.db, s: await import("../schema"), router: (await import("../_core/router")).appRouter, ptax: await import("../_core/integrations/ptax") };
  for (const role of ["master", "analista", "cliente"]) U[role] = (await M.db.insert(M.s.users).values({ email: `${role}@ex.local`, name: role, passwordHash: "x", role, approved: true, emailVerifiedAt: new Date() }).returning())[0];
  const mk = async (name: string) => (await M.db.insert(M.s.partners).values({ name, kind: "banco", roles: ["instituicao"], products: ["cambio"], connectorMode: "parametrizado", active: true, config: { cambio: { spreadPct: 0, feeBrl: 0, feeForeign: 0, settlementDays: 1, validityMinutes: 15 } } }).returning())[0].id;
  bankA = await mk("Banco A"); bankB = await mk("Banco B");
  clientId = (await M.db.insert(M.s.hubClients).values({ name: "Cliente Teste", email: U.cliente.email, userId: U.cliente.id }).returning())[0].id;
  await as(U.master).hub.saveTaxRate({ purpose: P, direction: "saida", iofPct: 1, irPct: 15 });
  await as(U.master).hub.saveTaxRate({ purpose: P, direction: "entrada", iofPct: 1, irPct: 0 });
  await as(U.master).calcBase.save({ base: { ...EMPTY_BASE, institutions: { [bankA]: { bankSharePct: 70, feeBrl: null }, [bankB]: { bankSharePct: 50, feeBrl: null } } }, expectedVersion: 0 });
});

const inquiry = async (direction: string, amountForeign = 60000, purpose = P) => (await M.db.insert(M.s.inquiries).values({ protocol: `E-${++seq}`, product: "cambio", clientId, createdBy: U.cliente.id, requestMode: "manual", requestKey: `k-${seq}-eduardo`, params: { direction, currency: "USD", amountForeign, purpose }, prefsSnapshot: {}, sharedWithClient: true, referenceRate: { buy: 5.4, sell: 5.4 } }).returning())[0];
const prop = (inquiryId: number, institutionId: number, iofPct: number, irPct: 0 | 15 | 25, o: any = {}) => ({ inquiryId, institutionId, costRate: 5.5, clientRate: 5.5, iofPct, irPct, institutionFeesBrl: 0, passedFeesBrl: 0, settlementDays: 1, validUntil: new Date(Date.now() + 7200e3).toISOString(), nature: { code: "99999", manual: true, label: "Informado pelo banco", usdEquivalent: 60000 }, ...o });
const verOf = async (id: number) => (await M.db.select().from(M.s.proposalVersions).where(eq(M.s.proposalVersions.id, id)))[0];
const quoteOf = async (id: number) => (await verOf(id)).quote;

test("D-2 é o penúltimo dia com boletim antes de hoje: pula fim de semana e feriado", () => {
  const rows = ["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-28", "2026-12-29"].map((date) => ({ date }));
  assert.equal(M.ptax.pickD2(rows, "2026-12-29").date, "2026-12-24"); // 25 é feriado, 26 e 27 fim de semana
  assert.equal(M.ptax.pickD2(rows, "2026-12-28").date, "2026-12-23");
  assert.equal(M.ptax.pickD2(rows.slice(0, 1), "2026-12-29"), null);
});

test("saída: IR sobre a maior entre a taxa final do cliente e a PTAX de venda D-2; banco não muda imposto, só o repasse", async () => {
  const d2 = (await M.ptax.getPtaxD2("USD"))!;
  for (const [bank, share] of [[bankA, 70], [bankB, 50]]) for (const clientRate of [d2.sell + 0.1, d2.sell - 0.1]) {
    const inq = await inquiry("saida");
    const costRate = clientRate - 0.05;
    const v = await verOf((await as(U.analista).hub.saveProposal(prop(inq.id, bank, 1, 15, { clientRate, costRate }))).versionId);
    const base = Math.max(clientRate, d2.sell), gross = Math.round(60000 * clientRate * 100) / 100;
    assert.equal(v.quote.irRate, base); assert.equal(v.quote.irPtaxD2, d2.sell);
    assert.ok(Math.abs(v.quote.ir - 60000 * base * 15 / 85) < 0.02);
    assert.ok(Math.abs(v.quote.finalCost - (gross + v.quote.iof + v.quote.ir)) < 0.011);
    assert.equal(v.economics.spreadTotal, 3000); assert.equal(v.economics.bankSharePct, share);
    assert.equal(v.economics.spreadRevenue, 3000 * share / 100); assert.equal(v.economics.revenue, 3000 * share / 100);
  }
});

test("entrada: não existe IR em lugar nenhum; desconta só o IOF", async () => {
  const inq = await inquiry("entrada");
  await assert.rejects(as(U.analista).hub.saveProposal(prop(inq.id, bankA, 1, 15, { costRate: 5.55 })), /Não existe IR/);
  const v = await verOf((await as(U.analista).hub.saveProposal(prop(inq.id, bankA, 1, 0, { costRate: 5.55 }))).versionId);
  assert.deepEqual([v.quote.gross, v.quote.iof, v.quote.ir, v.quote.finalCost], [330000, 3300, 0, 326700]);
  assert.equal(v.economics.spreadRevenue, 2100);
  await assert.rejects(as(U.master).hub.saveTaxRate({ purpose: P, direction: "entrada", iofPct: 1, irPct: 15 }), /Não existe IR/);
  const b = await as(U.analista).tools.boleta({ type: "Entrada", currency: "USD", amount: 10000, priceMode: "client", clientRate: 4, bank: "Banco A", fixedIof: 0, quoteIof: 0, ir: "15" });
  assert.equal(b.ir, 0);
  const s = await as(U.analista).tools.boleta({ type: "Saída", currency: "USD", amount: 10000, priceMode: "client", clientRate: 4, bank: "Banco A", fixedIof: 0, quoteIof: 0, ir: "15" });
  assert.equal(s.irRate, (await M.ptax.getPtaxD2("USD"))!.sell);
});

test("operação sem IR e sem IOF: marcação explícita com motivo; sem ela a trava fiscal segue igual", async () => {
  const none = await inquiry("saida", 60000, "Finalidade sem alíquota");
  await assert.rejects(as(U.analista).hub.saveProposal(prop(none.id, bankA, 0, 0)), /Não há IOF\/IR cadastrado/);
  await assert.rejects(as(U.analista).hub.saveProposal(prop(none.id, bankA, 0, 0, { taxExempt: { iof: true, ir: true, reason: "curto" } })), /mínimo/);
  await assert.rejects(as(U.analista).hub.saveProposal(prop(none.id, bankA, 1, 0, { taxExempt: { iof: true, ir: true, reason: "Natureza sem imposto" } })), /zerada/);
  const r = await as(U.analista).hub.saveProposal(prop(none.id, bankA, 0, 0, { taxExempt: { iof: true, ir: true, reason: "Natureza sem imposto" } }));
  assert.deepEqual([(await quoteOf(r.versionId)).iof, (await quoteOf(r.versionId)).ir, (await quoteOf(r.versionId)).finalCost], [0, 0, 330000]);
  const cv = await as(U.cliente).hub.inquiry({ id: none.id });
  assert.doesNotMatch(JSON.stringify(cv), /Natureza sem imposto|bankSharePct|spreadTotal/);
  await as(U.cliente).hub.confirm({ inquiryId: none.id, versionId: r.versionId, accept: true });
  assert.ok((await as(U.analista).hub.advance({ inquiryId: none.id, to: "contratada", bankReference: "CT-9" })).closingId);
  // só um dos dois: o outro continua vindo da tabela
  const one = await inquiry("saida"); const ex = { iof: false, ir: true, reason: "Natureza sem IR por lei" };
  await assert.rejects(as(U.analista).hub.saveProposal(prop(one.id, bankA, 2, 0, { taxExempt: ex })), /tabela/);
  assert.equal((await quoteOf((await as(U.analista).hub.saveProposal(prop(one.id, bankA, 1, 0, { taxExempt: ex }))).versionId)).ir, 0);
});

test("fechamento: receita e repartição usam o % do banco uma vez só", async () => {
  const inq = await inquiry("saida");
  const r = await as(U.analista).hub.saveProposal(prop(inq.id, bankB, 1, 15, { clientRate: 5.6, costRate: 5.5 }));
  await as(U.cliente).hub.confirm({ inquiryId: inq.id, versionId: r.versionId, accept: true });
  await as(U.analista).hub.advance({ inquiryId: inq.id, to: "contratada", bankReference: "CT-10" });
  const [cl] = await M.db.select().from(M.s.closings).where(eq(M.s.closings.inquiryId, inq.id));
  assert.equal(cl.economics.spreadTotal, 6000); assert.equal(Number(cl.revenue), 3000);
});

test("consulta automática usa a mesma regra de IR", async () => {
  const r = await as(U.cliente).hub.createFxInquiry({ profile: "PJ", clientId, direction: "saida", currency: "USD", amountForeign: 1000, purpose: P, consent: true });
  const [o] = await M.db.select().from(M.s.offers).where(eq(M.s.offers.inquiryId, (r as any).id));
  const q = o.metrics.quote; assert.equal(q.irRate, Math.max(q.rate, q.irPtaxD2));
});

test("enquadramento manual: criar, editar, valer na operação e no fechamento, sem mudar valores", async () => {
  const inq = await inquiry("saida");
  const r = await as(U.analista).hub.saveProposal(prop(inq.id, bankA, 1, 15));
  const before = await quoteOf(r.versionId);
  await as(U.analista).hub.saveNature({ inquiryId: inq.id, nature: { code: "88888", manual: true, label: "Corrigido pelo banco", usdEquivalent: 60000, reviewNote: "Mesa, 29/12" } });
  let v = (await as(U.analista).hub.inquiry({ id: inq.id })).versions![0];
  assert.equal((v.nature as any).code, "88888"); assert.deepEqual(await quoteOf(r.versionId), before);
  await as(U.cliente).hub.confirm({ inquiryId: inq.id, versionId: r.versionId, accept: true });
  await as(U.analista).hub.advance({ inquiryId: inq.id, to: "contratada", bankReference: "CT-1" });
  await as(U.analista).hub.saveNature({ inquiryId: inq.id, nature: { code: "77777", manual: true, label: "Ajuste depois do fechamento", usdEquivalent: 60000 } });
  const [op] = await M.db.select().from(M.s.operations).where(eq(M.s.operations.inquiryId, inq.id));
  const [cl] = await M.db.select().from(M.s.closings).where(eq(M.s.closings.inquiryId, inq.id));
  assert.equal(op.nature.code, "77777"); assert.equal(cl.economics.nature.code, "77777");
  const logs = (await M.db.select().from(M.s.auditLog)).filter((l: any) => l.action === "operation.nature");
  assert.deepEqual(logs.map((l: any) => [l.meta.before.code, l.meta.after.code]), [["99999", "88888"], ["88888", "77777"]]);
  await assert.rejects(as(U.cliente).hub.saveNature({ inquiryId: inq.id, nature: { code: "11111", manual: true, label: "abc", usdEquivalent: 60000 } }));
});
