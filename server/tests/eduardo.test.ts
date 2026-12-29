/** Respostas da operação em 29/12/2026: IR pela maior entre fechamento e PTAX D-2, enquadramento manual e alíquota por instituição. Percentuais fictícios. */
import { test, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { eq } from "drizzle-orm";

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
  for (const direction of ["saida", "entrada"] as const) {
    await as(U.master).hub.saveBankTaxRate({ partnerId: bankA, purpose: P, direction, iofPct: 1, irPct: 15 });
    await as(U.master).hub.saveBankTaxRate({ partnerId: bankB, purpose: P, direction, iofPct: 2, irPct: 25 });
  }
});

const inquiry = async (direction: string, amountForeign = 60000) => (await M.db.insert(M.s.inquiries).values({ protocol: `E-${++seq}`, product: "cambio", clientId, createdBy: U.cliente.id, requestMode: "manual", requestKey: `k-${seq}-eduardo`, params: { direction, currency: "USD", amountForeign, purpose: P }, prefsSnapshot: {}, sharedWithClient: true, referenceRate: { buy: 5.4, sell: 5.4 } }).returning())[0];
const prop = (inquiryId: number, institutionId: number, iofPct: number, irPct: 0 | 15 | 25, o: any = {}) => ({ inquiryId, institutionId, costRate: 5.5, clientRate: 5.5, iofPct, irPct, institutionFeesBrl: 0, passedFeesBrl: 0, settlementDays: 1, validUntil: new Date(Date.now() + 7200e3).toISOString(), nature: { code: "99999", manual: true, label: "Informado pelo banco", usdEquivalent: 60000 }, ...o });
const quoteOf = async (id: number) => (await M.db.select().from(M.s.proposalVersions).where(eq(M.s.proposalVersions.id, id)))[0].quote;

test("D-2 é o penúltimo dia com boletim antes de hoje: pula fim de semana e feriado", () => {
  const rows = ["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-28", "2026-12-29"].map((date) => ({ date }));
  assert.equal(M.ptax.pickD2(rows, "2026-12-29").date, "2026-12-24"); // 25 é feriado, 26 e 27 fim de semana
  assert.equal(M.ptax.pickD2(rows, "2026-12-28").date, "2026-12-23");
  assert.equal(M.ptax.pickD2(rows.slice(0, 1), "2026-12-29"), null);
});

test("proposta: cada banco com sua alíquota, IR pela maior taxa, saída soma e entrada desconta", async () => {
  const d2 = (await M.ptax.getPtaxD2("USD"))!;
  for (const direction of ["saida", "entrada"]) for (const [bank, iof, ir] of [[bankA, 1, 15], [bankB, 2, 25]] as const) {
    const inq = await inquiry(direction);
    const other = bank === bankA ? bankB : bankA;
    await assert.rejects(as(U.analista).hub.saveProposal(prop(inq.id, other, iof, ir)), /tabela/); // percentual de um banco não serve no outro
    const r = await as(U.analista).hub.saveProposal(prop(inq.id, bank, iof, ir));
    const q = await quoteOf(r.versionId);
    const side = direction === "saida" ? d2.sell : d2.buy;
    const irRate = Math.max(5.5, side);
    assert.equal(q.irRate, irRate); assert.equal(q.irPtaxD2, side);
    assert.equal(q.iof, 330000 * iof / 100);
    assert.equal(q.ir, Math.round(60000 * irRate * (ir / (100 - ir)) * 100) / 100);
    assert.equal(q.finalCost, Math.round((330000 + (direction === "saida" ? 1 : -1) * (q.iof + q.ir)) * 100) / 100);
  }
});

test("consulta automática e Boletador usam a mesma regra; sem linha do banco vale a tabela geral", async () => {
  const r = await as(U.cliente).hub.createFxInquiry({ clientId, direction: "saida", currency: "USD", amountForeign: 1000, purpose: P, consent: true });
  assert.equal(r.noOffers, false);
  const offers = await M.db.select().from(M.s.offers).where(eq(M.s.offers.inquiryId, (r as any).id));
  const by = Object.fromEntries(offers.map((o: any) => [o.partnerId, o.metrics.quote]));
  assert.deepEqual([by[bankA].iofPct, by[bankA].irPct, by[bankB].iofPct, by[bankB].irPct], [1, 15, 2, 25]);
  assert.ok(by[bankA].irRate >= by[bankA].rate && by[bankA].irRate >= by[bankA].irPtaxD2);
  const b = await as(U.analista).tools.boleta({ type: "Saída", currency: "USD", amount: 10000, priceMode: "client", clientRate: 4, bank: "Banco A", fixedIof: 0, quoteIof: 0, ir: "15" });
  assert.equal(b.irRate, (await M.ptax.getPtaxD2("USD"))!.sell); assert.ok(b.irRate > 4);
  const { taxFor } = await import("../_core/hub/taxes");
  await as(U.master).hub.saveTaxRate({ purpose: "Outra finalidade", direction: "saida", iofPct: 3, irPct: 0 });
  assert.deepEqual(await taxFor("Outra finalidade", "saida", M.db, bankA), { iofPct: 3, irPct: 0 });
  await assert.rejects(as(U.analista).hub.saveBankTaxRate({ partnerId: bankA, purpose: P, direction: "saida", iofPct: 9, irPct: 0 }), /Master/);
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
