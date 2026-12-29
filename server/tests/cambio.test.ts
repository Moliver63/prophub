/**
 * Integração do fluxo de câmbio com banco real (PGlite) e as migrações do projeto.
 * Cobre: concorrência entre confirmar e reenviar, duplicidade de operação, segurança da resposta
 * ao cliente, expiração e o fechamento com margem e comissões.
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
async function newManualInquiry() {
  const { db } = M; const { inquiries } = M.s;
  const [inq] = await db.insert(inquiries).values({
    protocol: `T-${Date.now()}-${++seq}`, product: "cambio", clientId, createdBy: clientUser.id, requestMode: "manual", requestKey: `k${seq}-${Date.now()}`,
    params: { direction: "saida", currency: "USD", amountForeign: 10000, purpose: "Teste" }, prefsSnapshot: {}, sharedWithClient: true, referenceRate: { symbol: "USD", buy: 5.1, sell: 5.2, refDate: "2026-12-11", source: "teste" },
  }).returning();
  return inq;
}
const proposal = (inquiryId: number, o: Record<string, unknown> = {}) => ({
  inquiryId, institutionId: instId, sourceReference: "REF-INTERNA-123", costRate: 5.2, clientRate: 5.25, iofPct: 1.1, irPct: 0 as const,
  institutionFeesBrl: 80, passedFeesBrl: 50, settlementDays: 1, validUntil: future(120), clientNote: "Observação ao cliente", internalNote: "nota interna secreta",
  nature: { code: "46978", usdEquivalent: 10000 }, ...o,
});

test("propostas iniciais simultâneas criam uma única operação", async () => {
  const inq = await newManualInquiry();
  const rs = await Promise.allSettled([caller(staff).hub.saveProposal(proposal(inq.id)), caller(staff2).hub.saveProposal(proposal(inq.id, { clientRate: 5.26 }))]);
  assert.ok(rs.every((r) => r.status === "fulfilled"), "as duas gravam versões, em sequência");
  const ops = await M.db.select().from(M.s.operations).where((await import("drizzle-orm")).eq(M.s.operations.inquiryId, inq.id));
  assert.equal(ops.length, 1);
  const vs = await M.proposals.versionsFor(inq.id);
  assert.deepEqual(vs.map((v: any) => v.version).sort(), [1, 2]);
  assert.equal(vs.filter((v: any) => v.current).length, 1, "só uma versão vigente");
});

test("índice único segura a segunda operação mesmo fora da transação", async () => {
  const inq = await newManualInquiry();
  await caller(staff).hub.saveProposal(proposal(inq.id));
  const [op] = await M.db.select().from(M.s.operations).where((await import("drizzle-orm")).eq(M.s.operations.inquiryId, inq.id));
  await assert.rejects(M.db.insert(M.s.operations).values({ inquiryId: inq.id, offerId: op.offerId, clientId, product: "cambio", status: "aguardando_confirmacao" }));
});

test("pedido duplicado pela mesma chave não gera dois pedidos", async () => {
  const { db } = M; const { inquiries } = M.s;
  const base = { protocol: "DUP-1", product: "cambio", clientId, createdBy: null, requestMode: "manual", requestKey: "mesma-chave", params: {}, prefsSnapshot: {}, sharedWithClient: true };
  await db.insert(inquiries).values(base);
  await assert.rejects(db.insert(inquiries).values({ ...base, protocol: "DUP-2" }));
});

test("confirmação de versão antiga é recusada depois do reenvio", async () => {
  const inq = await newManualInquiry();
  const v1 = await caller(staff).hub.saveProposal(proposal(inq.id));
  await caller(staff).hub.saveProposal(proposal(inq.id, { clientRate: 5.3 }));
  await assert.rejects(caller(clientUser).hub.confirm({ inquiryId: inq.id, versionId: v1.versionId, accept: true }), /atualizada/);
});

test("confirmar e reenviar ao mesmo tempo: exatamente um vence e o resultado é coerente", async () => {
  for (let i = 0; i < 6; i++) {
    const inq = await newManualInquiry();
    const v1 = await caller(staff).hub.saveProposal(proposal(inq.id));
    const [c, r] = await Promise.allSettled([
      caller(clientUser).hub.confirm({ inquiryId: inq.id, versionId: v1.versionId, accept: true }),
      caller(staff).hub.saveProposal(proposal(inq.id, { clientRate: 5.31 })),
    ]);
    assert.ok((c.status === "fulfilled") !== (r.status === "fulfilled"), `rodada ${i}: só um dos dois pode valer`);
    const [op] = await M.db.select().from(M.s.operations).where((await import("drizzle-orm")).eq(M.s.operations.inquiryId, inq.id));
    if (c.status === "fulfilled") {
      assert.equal(op.status, "confirmada_cliente");
      assert.equal(op.confirmedVersionId, v1.versionId);
      assert.match(String((r as PromiseRejectedResult).reason?.message), /seguiu com a proposta/);
    } else {
      assert.equal(op.status, "aguardando_confirmacao");
      assert.equal(op.confirmedVersionId, null);
      assert.match(String(c.reason?.message), /atualizada/);
    }
  }
});

test("proposta vencida não pode ser confirmada e aparece como expirada", async () => {
  const inq = await newManualInquiry();
  const v = await caller(staff).hub.saveProposal(proposal(inq.id));
  const { eq } = await import("drizzle-orm");
  await M.db.update(M.s.proposalVersions).set({ validUntil: new Date(Date.now() - 1000) }).where(eq(M.s.proposalVersions.id, v.versionId));
  await M.db.update(M.s.offers).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(M.s.offers.inquiryId, inq.id));
  await assert.rejects(caller(clientUser).hub.confirm({ inquiryId: inq.id, versionId: v.versionId, accept: true }), /validade/);
  const changed = await M.proposals.logExpiredProposals();
  assert.ok(changed.includes(inq.id));
  assert.equal((await M.proposals.logExpiredProposals()).includes(inq.id), false, "expiração registrada uma vez só");
  const view = await caller(clientUser).hub.inquiry({ id: inq.id });
  assert.equal(view.display, "proposta_expirada");
  assert.ok(view.events.some((e: any) => /expirou/.test(e.label)));
  // a equipe reenvia e o cliente confirma a nova versão
  const v2 = await caller(staff).hub.saveProposal(proposal(inq.id));
  await caller(clientUser).hub.confirm({ inquiryId: inq.id, versionId: v2.versionId, accept: true });
});

test("resposta ao cliente não leva referência interna, e-mails da equipe, custo, margem nem comissão", async () => {
  const inq = await newManualInquiry();
  await caller(staff).hub.saveProposal(proposal(inq.id));
  const view = await caller(clientUser).hub.inquiry({ id: inq.id });
  const json = JSON.stringify(view);
  for (const bad of ["REF-INTERNA-123", "nota interna secreta", staff.email, "costRate", "economics", "operatingMargin", "institutionFeesBrl", "Instituição Teste", "commission"]) {
    assert.equal(json.includes(bad), false, `não pode conter ${bad}`);
  }
  assert.equal(view.versions, null);
  assert.equal(view.proposal!.clientNote, "Observação ao cliente");
  assert.equal(view.proposal!.quote.finalCost, 52500 + 577.5 + 50);
  // a equipe vê tudo
  const sv = await caller(staff).hub.inquiry({ id: inq.id });
  assert.equal(sv.versions![0].institution, "Instituição Teste");
  assert.equal(sv.versions![0].createdBy, staff.email);
  assert.ok(sv.events.some((e: any) => e.actor === staff.email));
});

test("outro cliente não acessa a consulta nem confirma", async () => {
  const inq = await newManualInquiry();
  const v = await caller(staff).hub.saveProposal(proposal(inq.id));
  await assert.rejects(caller(otherUser).hub.inquiry({ id: inq.id }), /acesso/);
  await assert.rejects(caller(otherUser).hub.confirm({ inquiryId: inq.id, versionId: v.versionId, accept: true }), /acesso/);
  await assert.rejects(caller(staff).hub.confirm({ inquiryId: inq.id, versionId: v.versionId, accept: true }), /próprio cliente/);
  await assert.rejects(caller(clientUser).hub.saveProposal(proposal(inq.id)), /equipe/);
});

test("fechamento confirmado pela instituição gera o fechamento da versão confirmada com margem e comissões", async () => {
  const inq = await newManualInquiry();
  const v = await caller(staff).hub.saveProposal(proposal(inq.id));
  await caller(clientUser).hub.confirm({ inquiryId: inq.id, versionId: v.versionId, accept: true });
  const r = await caller(master).hub.advance({ inquiryId: inq.id, to: "contratada", otherDirectCostsBrl: 20, bankReference: "CT-778899" });
  assert.ok(r.closingId);
  // liquidação depois: mesma linha, sem recriar receita
  const l = await caller(staff).hub.advance({ inquiryId: inq.id, to: "liquidada", note: "Comprovante recebido" });
  assert.equal(l.closingId, r.closingId);
  const { eq } = await import("drizzle-orm");
  const [c] = await M.db.select().from(M.s.closings).where(eq(M.s.closings.id, r.closingId));
  // spread (5,25 − 5,20) × 10.000 = 500; + 50 repassados = 550 de receita
  assert.equal(Number(c.revenue), 550);
  assert.equal(Number(c.grossMargin), 470);       // − 80 da instituição
  assert.equal(Number(c.directCosts), 100);       // 80 + 20 outros
  assert.equal(Number(c.operatingMargin), 450);
  assert.equal(c.partnerId, instId);
  assert.equal(c.bank, "Instituição Teste");
  assert.equal(c.versionId, v.versionId);
  const cs = await M.db.select().from(M.s.commissions).where(eq(M.s.commissions.closingId, c.id));
  const byType = Object.fromEntries(cs.map((x: any) => [x.partyType, Number(x.amount)]));
  assert.equal(byType.parceiro, 45);   // 10% de 450
  assert.equal(byType.indicador, 90);  // 20% de 450, regra do produto Câmbio
  assert.equal(Number(c.commissionsTotal), 135);
  assert.equal(Number(c.resultAfterCommissions), 315);
  // segunda liquidação não duplica
  await assert.rejects(caller(staff).hub.advance({ inquiryId: inq.id, to: "liquidada" }));
  const all = await M.db.select().from(M.s.closings).where(eq(M.s.closings.inquiryId, inq.id));
  assert.equal(all.length, 1);
});

test("fechamento manual de indicador com contrato antigo segue o resultado líquido", async () => {
  const { registerClosing } = await import("../_core/services");
  const { db } = M; const { indicators, users, commissionRules } = M.s;
  const u = (await db.insert(users).values({ email: "antigo@teste.local", name: "antigo", passwordHash: "x", role: "indicador" }).returning())[0];
  const [ind] = await db.insert(indicators).values({ userId: u.id, legalName: "Indicador Antigo", document: "000", code: "IND-A", commissionPct: "50", status: "ativo" } as any).returning();
  await db.insert(commissionRules).values({ partyType: "indicador", indicatorId: ind.id, product: "*", pct: "50", base: "resultado_liquido", createdBy: "migracao:0013" });
  const r = await registerClosing({ product: "Crédito", clientName: "X", gross: "1000", taxes: "100", expenses: "100", indicatorId: ind.id } as any, "teste");
  assert.equal(Number(r.commission!.amount), 400);
});

/* ---------- manual operacional de câmbio v001 (22/12/2026) ---------- */

test("sem enquadramento cambial válido não há proposta firme", async () => {
  const inq = await newManualInquiry();
  await assert.rejects(caller(staff).hub.saveProposal(proposal(inq.id, { nature: { code: "12407", usdEquivalent: 10000 } })), /Anexo III/);
  await assert.rejects(caller(staff).hub.saveProposal(proposal(inq.id, { nature: { code: "46978", usdEquivalent: 9000 } })), /próprio valor/);
  const ok = await caller(staff).hub.saveProposal(proposal(inq.id, { nature: { code: "12407", usdEquivalent: 10000, preferIV: true, bankAgreed: true } }));
  const { eq } = await import("drizzle-orm");
  const [ver] = await M.db.select().from(M.s.proposalVersions).where(eq(M.s.proposalVersions.id, ok.versionId));
  assert.equal(ver.nature.annex, "IV"); assert.equal(ver.nature.code, "12407"); assert.ok(ver.nature.catalogVersion);
  // o cliente vê a natureza, não a subnatureza nem a equivalência interna
  const cv = await caller(clientUser).hub.inquiry({ id: inq.id });
  assert.deepEqual(cv.proposal!.nature, { code: "12407", label: ver.nature.label });
});

test("contratação só depois do aceite; sem número da instituição fica referência provisória, trocada depois sem nova operação", async () => {
  const { eq } = await import("drizzle-orm");
  const inq = await newManualInquiry();
  const v = await caller(staff).hub.saveProposal(proposal(inq.id));
  await assert.rejects(caller(staff).hub.advance({ inquiryId: inq.id, to: "contratada" }), /confirmação explícita/);
  await caller(clientUser).hub.confirm({ inquiryId: inq.id, versionId: v.versionId, accept: true });
  const r = await caller(staff).hub.advance({ inquiryId: inq.id, to: "contratada" });
  assert.match(r.warning ?? "", /provisória/);
  let [op] = await M.db.select().from(M.s.operations).where(eq(M.s.operations.inquiryId, inq.id));
  assert.equal(op.status, "contratada"); assert.equal(op.bankReferenceTemp, true); assert.ok(op.executedAt); assert.equal(op.nature.code, "46978");
  // com a trava ligada, referência provisória não liquida
  const base = { requireBankApproval: false, requireConfirmedInstruction: false };
  await caller(master).hub.saveFxRules({ ...base, requireBankReference: true });
  await assert.rejects(caller(staff).hub.advance({ inquiryId: inq.id, to: "liquidada" }), /provisória/);
  await caller(master).hub.saveFxRules({ ...base, requireBankReference: false });
  await caller(staff).hub.setBankReference({ inquiryId: inq.id, reference: "CT-0001" });
  [op] = await M.db.select().from(M.s.operations).where(eq(M.s.operations.inquiryId, inq.id));
  assert.equal(op.bankReference, "CT-0001"); assert.equal(op.bankReferenceTemp, false);
  // a mesma referência na mesma instituição não vira outra operação
  const inq2 = await newManualInquiry();
  const v2 = await caller(staff).hub.saveProposal(proposal(inq2.id));
  await caller(clientUser).hub.confirm({ inquiryId: inq2.id, versionId: v2.versionId, accept: true });
  await assert.rejects(caller(staff).hub.advance({ inquiryId: inq2.id, to: "contratada", bankReference: "CT-0001" }), /já está em outra operação/);
  const all = await M.db.select().from(M.s.closings).where(eq(M.s.closings.inquiryId, inq2.id));
  assert.equal(all.length, 0);
});

test("instituição não executou: sem fechamento nem receita; nova proposta pede nova confirmação", async () => {
  const { eq } = await import("drizzle-orm");
  const inq = await newManualInquiry();
  const v = await caller(staff).hub.saveProposal(proposal(inq.id));
  await caller(clientUser).hub.confirm({ inquiryId: inq.id, versionId: v.versionId, accept: true });
  await assert.rejects(caller(staff).hub.advance({ inquiryId: inq.id, to: "nao_executada" }), /instituição informou/);
  await caller(staff).hub.advance({ inquiryId: inq.id, to: "nao_executada", note: "Cotação expirou na mesa do banco" });
  let [op] = await M.db.select().from(M.s.operations).where(eq(M.s.operations.inquiryId, inq.id));
  assert.equal(op.status, "nao_executada");
  assert.equal((await M.db.select().from(M.s.closings).where(eq(M.s.closings.inquiryId, inq.id))).length, 0);
  await assert.rejects(caller(staff).hub.advance({ inquiryId: inq.id, to: "contratada" }), /confirmação explícita/);
  const v2 = await caller(staff).hub.saveProposal(proposal(inq.id, { clientRate: 5.27 }));
  [op] = await M.db.select().from(M.s.operations).where(eq(M.s.operations.inquiryId, inq.id));
  assert.equal(op.status, "aguardando_confirmacao"); assert.equal(op.confirmedVersionId, null, "o aceite anterior não vale");
  await caller(clientUser).hub.confirm({ inquiryId: inq.id, versionId: v2.versionId, accept: true });
  const r = await caller(staff).hub.advance({ inquiryId: inq.id, to: "contratada", bankReference: "CT-NOVA-1" });
  const [c] = await M.db.select().from(M.s.closings).where(eq(M.s.closings.id, r.closingId));
  assert.equal(Number(c.closingRate), 5.27);
});

test("o histórico visto pelo cliente não traz a instituição de origem do pedido manual", async () => {
  const inq = await newManualInquiry();
  const v = await caller(staff).hub.saveProposal(proposal(inq.id));
  await caller(clientUser).hub.confirm({ inquiryId: inq.id, versionId: v.versionId, accept: true });
  await caller(staff).hub.advance({ inquiryId: inq.id, to: "contratada", bankReference: "CT-HIST-1" });
  const cv = await caller(clientUser).hub.inquiry({ id: inq.id });
  const text = JSON.stringify(cv);
  assert.ok(!text.includes("Instituição Teste"));
  assert.ok(cv.events.some((e: any) => /Fechamento confirmado pela instituição/.test(e.label) && /CT-HIST-1/.test(e.label)));
});
