/**
 * Cadastro do cliente na instituição (Gate 1) e instruções bancárias (manual de câmbio v001, itens 3.5 e 4).
 * Dados de teste, fictícios.
 */
import { test, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "prophub-banco-"));
process.env.PGLITE_PATH = path.join(dir, "db"); process.env.JWT_SECRET ??= "test-secret-test-secret-1234567890";
delete process.env.DATABASE_URL; delete process.env.RESEND_API_KEY;

let M: any; let master: any, master2: any, staff: any, clientUser: any; let instId: number, otherInst: number, clientId: number;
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
  master = await mk("m1@banco.local", "master"); master2 = await mk("m2@banco.local", "master");
  staff = await mk("ana@banco.local", "analista"); clientUser = await mk("cli@banco.local", "cliente");
  instId = (await M.db.insert(s.partners).values({ name: "Banco Fictício A", kind: "banco", roles: ["instituicao"], products: ["cambio"], connectorMode: "manual", active: false, config: {} }).returning())[0].id;
  otherInst = (await M.db.insert(s.partners).values({ name: "Banco Fictício B", kind: "banco", roles: ["instituicao"], products: ["cambio"], connectorMode: "manual", active: false, config: {} }).returning())[0].id;
  clientId = (await M.db.insert(s.hubClients).values({ name: "Cliente Banco", email: clientUser.email, userId: clientUser.id }).returning())[0].id;
});

let seq = 0;
async function confirmed(partnerId = instId) {
  const [inq] = await M.db.insert(M.s.inquiries).values({ protocol: `BK-${++seq}`, product: "cambio", clientId, createdBy: clientUser.id, requestMode: "manual", requestKey: `bk${seq}`, params: { direction: "saida", currency: "USD", amountForeign: 10000, purpose: "Teste" }, prefsSnapshot: {}, sharedWithClient: true }).returning();
  const v = await caller(staff).hub.saveProposal({ inquiryId: inq.id, institutionId: partnerId, costRate: 5.2, clientRate: 5.25, iofPct: 1.1, irPct: 0, institutionFeesBrl: 0, passedFeesBrl: 0, settlementDays: 1, validUntil: future(120), nature: { code: "46978", usdEquivalent: 10000 } });
  await caller(clientUser).hub.confirm({ inquiryId: inq.id, versionId: v.versionId, accept: true });
  return inq;
}
const outInstr = { clientId: 0, partnerId: 0, direction: "saida" as const, counterpartyName: "Supplier Ltd", country: "China", bankName: "Bank X", account: "CN1234567890", swift: "ABCDCNSH", charges: "SHA" as const };

test("só o Master grava o cadastro na instituição; aprovar exige representante", async () => {
  const base = { clientId, partnerId: instId, status: "aprovado" as const, validUntil: "2099-12-31", limitAmount: 50000, limitCurrency: "USD" };
  await assert.rejects(caller(staff).hub.saveBankApproval({ ...base, representative: "Ana" }), /Master/);
  await assert.rejects(caller(master).hub.saveBankApproval(base), /representante/);
  assert.ok((await caller(master).hub.saveBankApproval({ ...base, representative: "Ana Representante" })).ok);
  await assert.rejects(caller(clientUser).hub.bankPanel({ clientId }));
});

test("travas desligadas por padrão; ligadas, o fechamento exige cadastro aprovado na mesma instituição e instrução confirmada", async () => {
  const free = await confirmed(otherInst);
  assert.ok((await caller(staff).hub.advance({ inquiryId: free.id, to: "contratada" })).closingId, "sem trava, fecha como antes");
  await caller(master).hub.saveFxRules({ requireBankApproval: true, requireConfirmedInstruction: true });
  await assert.rejects(caller(staff).hub.saveFxRules({ requireBankApproval: false, requireConfirmedInstruction: false }), /Master/);
  const noApproval = await confirmed(otherInst);
  await assert.rejects(caller(staff).hub.advance({ inquiryId: noApproval.id, to: "contratada" }), /não tem cadastro aprovado/);
  const inq = await confirmed(instId);
  await assert.rejects(caller(staff).hub.advance({ inquiryId: inq.id, to: "contratada" }), /instrução de remessa/);
  // analista registra, o mesmo Master não confirma o que registrou, outro Master confirma por canal independente
  const a = await caller(staff).hub.addBankInstruction({ ...outInstr, clientId, partnerId: instId });
  await assert.rejects(caller(staff).hub.confirmBankInstruction({ id: a.id, channel: "Ligação ao telefone cadastrado" }), /Master/);
  const b = await caller(master).hub.addBankInstruction({ ...outInstr, clientId, partnerId: instId, account: "CN9999999999" });
  await assert.rejects(caller(master).hub.confirmBankInstruction({ id: b.id, channel: "Ligação ao telefone cadastrado" }), /outro Master/);
  await caller(master).hub.confirmBankInstruction({ id: a.id, channel: "Ligação ao telefone cadastrado" });
  assert.ok((await caller(staff).hub.advance({ inquiryId: inq.id, to: "contratada", bankReference: "BK-REF-1" })).closingId);
  // troca de conta: a nova confirmada substitui a anterior
  const r = await caller(master2).hub.confirmBankInstruction({ id: b.id, channel: "Ligação ao telefone cadastrado" });
  assert.equal(r.replaced, 1);
  await caller(master).hub.saveFxRules({ requireBankApproval: false, requireConfirmedInstruction: false });
});

test("aprovação vencida ou limite estourado seguram o fechamento", async () => {
  await caller(master).hub.saveFxRules({ requireBankApproval: true, requireConfirmedInstruction: false });
  await caller(master).hub.saveBankApproval({ clientId, partnerId: instId, status: "aprovado", representative: "Ana", validUntil: "2020-01-31" });
  const inq = await confirmed(instId);
  await assert.rejects(caller(staff).hub.advance({ inquiryId: inq.id, to: "contratada" }), /venceu/);
  await caller(master).hub.saveBankApproval({ clientId, partnerId: instId, status: "aprovado", representative: "Ana", validUntil: "2099-12-31", limitAmount: 5000, limitCurrency: "USD" });
  await assert.rejects(caller(staff).hub.advance({ inquiryId: inq.id, to: "contratada" }), /limite/);
  await caller(master).hub.saveFxRules({ requireBankApproval: false, requireConfirmedInstruction: false });
});

test("instrução inválida é recusada; analista vê a conta mascarada, o Master vê inteira", async () => {
  await assert.rejects(caller(staff).hub.addBankInstruction({ ...outInstr, clientId, partnerId: instId, swift: "XX" }), /SWIFT/);
  const s = await caller(staff).hub.bankPanel({ clientId });
  const m = await caller(master).hub.bankPanel({ clientId });
  assert.ok(s.instructions.length > 0);
  assert.ok(s.instructions.every((i: any) => !i.account || i.account.startsWith("••••")));
  assert.ok(m.instructions.some((i: any) => i.account === "CN1234567890"));
  // auditoria sem dado bancário
  const logs = await M.db.select().from(M.s.auditLog);
  assert.ok(!JSON.stringify(logs).includes("CN1234567890"));
});

test("trava do IOF/IR: sem regra ativa ou com alíquota diferente da tabela, proposta e fechamento param", async () => {
  const semTrava = await confirmed(otherInst); // aceita antes da trava, com IOF digitado
  const rules = { requireBankApproval: false, requireConfirmedInstruction: false };
  await assert.rejects(caller(staff).hub.saveFxRules({ ...rules, requireTaxRule: true }), /Master/);
  await caller(master).hub.saveFxRules({ ...rules, requireTaxRule: true });
  await assert.rejects(caller(staff).hub.advance({ inquiryId: semTrava.id, to: "contratada" }), /Não há IOF\/IR cadastrado/);
  await assert.rejects(confirmed(otherInst), /Não há IOF\/IR cadastrado/);
  const rate = { purpose: "Teste", direction: "saida" as const, irPct: 0 as const };
  await caller(master).hub.saveTaxRate({ ...rate, direction: "entrada", iofPct: 1.1 });
  await assert.rejects(confirmed(otherInst), /Não há IOF\/IR cadastrado/, "regra do outro sentido não serve");
  await caller(master).hub.saveTaxRate({ ...rate, iofPct: 1.1, active: false });
  await assert.rejects(confirmed(otherInst), /Não há IOF\/IR cadastrado/, "regra inativa não serve");
  await caller(master).hub.saveTaxRate({ ...rate, iofPct: 2 });
  await assert.rejects(confirmed(otherInst), /tabela da finalidade/);
  await caller(master).hub.saveTaxRate({ ...rate, iofPct: 1.1 });
  const ok = await confirmed(otherInst);
  await caller(master).hub.saveTaxRate({ ...rate, iofPct: 2 }); // tabela mudou entre o aceite e o fechamento
  await assert.rejects(caller(staff).hub.advance({ inquiryId: ok.id, to: "contratada" }), /nova proposta/);
  await caller(master).hub.saveTaxRate({ ...rate, iofPct: 1.1 });
  assert.ok((await caller(staff).hub.advance({ inquiryId: ok.id, to: "contratada" })).closingId);
  await caller(master).hub.saveFxRules(rules); // tela antiga, sem o campo novo, não desliga a trava
  assert.equal((await caller(master).hub.bankPanel({ clientId })).rules.requireTaxRule, true);
  await caller(master).hub.saveFxRules({ ...rules, requireTaxRule: false });
  assert.ok((await caller(staff).hub.advance({ inquiryId: semTrava.id, to: "contratada" })).closingId, "desligada, fecha como hoje");
});

test("Falta fazer: só o Master vê; e-mail só aos Masters, uma vez, e some quando resolve", async () => {
  await assert.rejects(caller(staff).hub.pending(), /Master/);
  await caller(master).hub.saveFxRules({ requireBankApproval: false, requireConfirmedInstruction: false, requireTaxRule: true });
  const keys = async () => (await caller(master).hub.pending()).map((i: any) => i.key);
  const k = await keys(); assert.ok(k.includes("aliquotas") && k.includes("instituicoes"), k.join());
  const { sendPendingReminder } = await import("../_core/hub/pending");
  const now = new Date();
  assert.equal(await sendPendingReminder(now), 2, "dois Masters ativos");
  assert.equal(await sendPendingReminder(now), 0, "não repete");
  assert.equal(await sendPendingReminder(new Date(now.getTime() + 8 * 86_400_000)), 2, "lembrete semanal");
  const { FX_PURPOSES } = await import("../../shared/products");
  for (const purpose of FX_PURPOSES) for (const direction of ["saida", "entrada"] as const) await caller(master).hub.saveTaxRate({ purpose, direction, iofPct: 1, irPct: 0 });
  assert.ok(!(await keys()).includes("aliquotas"));
});
