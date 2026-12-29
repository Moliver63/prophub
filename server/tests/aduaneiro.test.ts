/**
 * Controle manual de DI, DUIMP e DU-E (manual de câmbio v001, item 10). Dados de teste, fictícios.
 */
import { test, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "prophub-aduaneiro-"));
process.env.PGLITE_PATH = path.join(dir, "db"); process.env.JWT_SECRET ??= "test-secret-test-secret-1234567890";
delete process.env.DATABASE_URL; delete process.env.RESEND_API_KEY;

let M: any; let master: any, socio: any, staff: any, clientUser: any; let instId: number, clientId: number;
const req = { ip: "127.0.0.1", headers: {} } as any;
const caller = (u: any) => M.appRouter.createCaller({ req, res: {} as any, user: u });
const future = (min: number) => new Date(Date.now() + min * 60_000).toISOString();

before(async () => {
  const dbm = await import("../db"); await dbm.initDb();
  // estes cenários usam alíquota digitada; a trava do IOF/IR (ligada por padrão) tem teste próprio em banco.test.ts
  await dbm.db.insert((await import("../schema")).appSettings).values({ key: "fx_rules", value: { requireTaxRule: false, restrictManualFx: false, requireBankReference: false }, updatedBy: "teste" });
  const s = await import("../schema"); const r = await import("../_core/router");
  M = { db: dbm.db, s, appRouter: r.appRouter };
  const mk = async (email: string, role: string) => (await M.db.insert(s.users).values({ email, name: email.split("@")[0], passwordHash: "x", role }).returning())[0];
  master = await mk("m@adu.local", "master"); socio = await mk("socio@adu.local", "socio");
  staff = await mk("ana@adu.local", "analista"); clientUser = await mk("cli@adu.local", "cliente");
  instId = (await M.db.insert(s.partners).values({ name: "Banco Fictício", kind: "banco", roles: ["instituicao"], products: ["cambio"], connectorMode: "manual", active: false, config: {} }).returning())[0].id;
  clientId = (await M.db.insert(s.hubClients).values({ name: "Importadora Teste", email: clientUser.email, userId: clientUser.id }).returning())[0].id;
});

let seq = 0;
async function closed(code = "12995", close = true) {
  const [inq] = await M.db.insert(M.s.inquiries).values({ protocol: `AD-${++seq}`, product: "cambio", clientId, createdBy: clientUser.id, requestMode: "manual", requestKey: `ad${seq}`, params: { direction: "saida", currency: "USD", amountForeign: 10000, purpose: "Importação de teste" }, prefsSnapshot: {}, sharedWithClient: true }).returning();
  const v = await caller(staff).hub.saveProposal({ inquiryId: inq.id, institutionId: instId, costRate: 5.2, clientRate: 5.25, iofPct: 1.1, irPct: 0, institutionFeesBrl: 0, passedFeesBrl: 0, settlementDays: 1, validUntil: future(120), nature: { code, usdEquivalent: 10000 } });
  await caller(clientUser).hub.confirm({ inquiryId: inq.id, versionId: v.versionId, accept: true });
  if (close) await caller(staff).hub.advance({ inquiryId: inq.id, to: "contratada", bankReference: `AD-REF-${seq}` });
  return inq;
}
const doc = (over: any = {}) => ({ clientId, type: "DUIMP" as const, number: "26BR0000001-0", currency: "USD", eligibleAmount: 15000, ...over });

test("fechamento de importação abre a pendência de DI ou DUIMP sozinho", async () => {
  const inq = await closed("12995");
  const p = await caller(staff).hub.customsPanel({ inquiryId: inq.id });
  assert.equal(p.pendencies.length, 1);
  assert.equal(p.pendencies[0].expected, "DI_DUIMP");
  assert.equal(p.pendencies[0].status, "a_receber");
  await assert.rejects(caller(clientUser).hub.customsPanel({ inquiryId: inq.id }));
});

test("documento com saldo: vínculo parcial, sem passar do saldo e sem repetir a parcela", async () => {
  const a = await closed("12995"); const b = await closed("12995");
  const d = await caller(staff).hub.saveCustomsDocument(doc());
  await assert.rejects(caller(staff).hub.saveCustomsDocument(doc()), /já|cadastrad|existe/i);
  await assert.rejects(caller(staff).hub.allocateCustoms({ inquiryId: (await closed("12995", false)).id, documentId: d.id, amount: 100, currency: "USD", installment: 1 }), /fechada com a instituição/);
  const r1 = await caller(staff).hub.allocateCustoms({ inquiryId: a.id, documentId: d.id, amount: 10000, currency: "USD", installment: 1 });
  assert.equal(r1.balance, 5000);
  await assert.rejects(caller(staff).hub.allocateCustoms({ inquiryId: a.id, documentId: d.id, amount: 100, currency: "USD", installment: 1 }), /já está vinculada/);
  await assert.rejects(caller(staff).hub.allocateCustoms({ inquiryId: b.id, documentId: d.id, amount: 6000, currency: "USD", installment: 1 }), /saldo/);
  await assert.rejects(caller(staff).hub.allocateCustoms({ inquiryId: b.id, documentId: d.id, amount: 100, currency: "EUR", installment: 1 }), /moeda do documento/);
  const r2 = await caller(staff).hub.allocateCustoms({ inquiryId: b.id, documentId: d.id, amount: 5000, currency: "USD", installment: 1 });
  assert.equal(r2.balance, 0);
  // com vínculo ativo não cancela nem muda moeda
  await assert.rejects(caller(staff).hub.saveCustomsDocument({ ...doc(), id: d.id, status: "cancelado" }), /Estorne/);
  await assert.rejects(caller(staff).hub.saveCustomsDocument({ ...doc(), id: d.id, currency: "EUR" }), /moeda não pode mudar/);
});

test("estorno de vínculo é só do Master, com motivo; o Sócio fica de fora", async () => {
  const inq = await closed("12995");
  const d = await caller(staff).hub.saveCustomsDocument(doc({ number: "26BR0000002-0", eligibleAmount: 10000 }));
  await caller(staff).hub.allocateCustoms({ inquiryId: inq.id, documentId: d.id, amount: 10000, currency: "USD", installment: 1 });
  const p = await caller(staff).hub.customsPanel({ inquiryId: inq.id });
  const allocId = p.allocations.find((x: any) => x.documentId === d.id && x.status === "ativa").id;
  await assert.rejects(caller(staff).hub.reverseCustomsAllocation({ id: allocId, reason: "Lançado errado" }), /Master/);
  await assert.rejects(caller(socio).hub.reverseCustomsAllocation({ id: allocId, reason: "Lançado errado" }), /Master/);
  await assert.rejects(caller(master).hub.reverseCustomsAllocation({ id: allocId, reason: "x" }));
  await caller(master).hub.reverseCustomsAllocation({ id: allocId, reason: "Lançado no documento errado" });
  const after = await caller(staff).hub.customsPanel({ inquiryId: inq.id });
  assert.equal(after.documents.find((x: any) => x.id === d.id).balance, 10000, "o saldo volta");
  assert.ok(after.events.some((e: any) => e.action === "vinculo.estornado"));
});

test("pendência só baixa com evidência; entrega ao banco pede protocolo; alterações ficam no histórico", async () => {
  const inq = await closed("12995");
  const p = (await caller(staff).hub.customsPanel({ inquiryId: inq.id })).pendencies[0];
  const base = { id: p.id, inquiryId: inq.id, expected: "DI_DUIMP" as const, dueDate: "2027-01-15", owner: "Despachante Teste" };
  await assert.rejects(caller(staff).hub.saveCustomsPendency({ ...base, status: "aceito_pelo_banco" }), /evidência/);
  await caller(staff).hub.saveCustomsPendency({ ...base, status: "enviado_aguardando_retorno" });
  await caller(staff).hub.customsFollowup({ id: p.id, note: "Liguei para o despachante" });
  await caller(staff).hub.saveCustomsPendency({ ...base, status: "aceito_pelo_banco", evidence: "Protocolo 123 aceito pelo banco" });
  const d = await caller(staff).hub.saveCustomsDocument(doc({ number: "26BR0000003-0", eligibleAmount: 10000 }));
  await caller(staff).hub.allocateCustoms({ inquiryId: inq.id, documentId: d.id, amount: 10000, currency: "USD", installment: 1 });
  const panel = await caller(staff).hub.customsPanel({ inquiryId: inq.id });
  const a = panel.allocations.find((x: any) => x.documentId === d.id);
  await assert.rejects(caller(staff).hub.deliverCustomsAllocation({ id: a.id, protocol: "" }));
  await caller(staff).hub.deliverCustomsAllocation({ id: a.id, protocol: "PROT-TESTE-1", bankReturn: "Recebido" });
  await caller(staff).hub.saveCustomsDocument({ ...doc({ number: "26BR0000003-0", eligibleAmount: 10000 }), id: d.id, invoiceRef: "INV-9" });
  const fin = await caller(staff).hub.customsPanel({ inquiryId: inq.id });
  const acts = fin.events.map((e: any) => e.action);
  for (const x of ["pendencia.criada", "pendencia.estado", "pendencia.contato", "documento.criado", "documento.alterado", "vinculo.criado", "vinculo.entregue_ao_banco"]) assert.ok(acts.includes(x), x);
  assert.equal(fin.documents.find((x: any) => x.id === d.id).version, 2);
  const rep = await caller(staff).hub.customsReport();
  assert.ok(!rep.some((r: any) => r.id === p.id), "pendência baixada sai do relatório");
  await assert.rejects(caller(clientUser).hub.customsReport());
});
