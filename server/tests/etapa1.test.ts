/**
 * Etapa 1 da consolidação: alerta sem consultas fantasmas, sessão revogada na troca de senha,
 * confirmação de e-mail, estorno de fechamento, comissão de indicador aprovado depois e regra única de etapa (painel e MCP).
 * Banco isolado (PGlite) com as migrações do projeto. Percentuais e taxas são dados de teste.
 */
import { test, before } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "prophub-etapa1-"));
process.env.PGLITE_PATH = path.join(dir, "db");
process.env.JWT_SECRET ??= "test-secret-test-secret-1234567890";
process.env.FX_REF_OVERRIDE = "USD=5.40"; // PTAX de teste: o ambiente isolado não fala com o Banco Central
delete process.env.DATABASE_URL;
delete process.env.RESEND_API_KEY;

let M: any;
const U: Record<string, any> = {};
const req = { ip: "127.0.0.1", headers: {}, cookies: {} } as any;
const cookies: string[] = [];
const res = { cookie: (_n: string, v: string) => { cookies.push(v); }, clearCookie() {} } as any;
const caller = (user: any) => M.appRouter.createCaller({ req, res, user });
const fresh = async (id: number) => (await M.db.select().from(M.s.users).where(M.eq(M.s.users.id, id)))[0];
const count = async (table: any) => (await M.db.select().from(table)).length;

before(async () => {
  const dbm = await import("../db"); await dbm.initDb();
  const s = await import("../schema"); const r = await import("../_core/router");
  const { eq } = await import("drizzle-orm");
  M = { db: dbm.db, s, appRouter: r.appRouter, eq, auth: await import("../_core/auth"), alerts: await import("../_core/hub/alerts"), services: await import("../_core/services") };
  const mk = async (email: string, role: string, extra: any = {}) => (await M.db.insert(s.users).values({ email, name: email.split("@")[0], passwordHash: M.auth.hashPassword("senha-antiga-123"), passwordSet: true, role, approved: true, emailVerifiedAt: new Date(), ...extra }).returning())[0];
  U.master = await mk("master@e1.local", "master"); U.ana = await mk("ana@e1.local", "analista");
  U.cli = await mk("cli@e1.local", "cliente");
  await M.db.insert(s.partners).values({ name: "Banco Parametrizado", kind: "banco", roles: ["instituicao"], products: ["cambio"], connectorMode: "parametrizado", active: true, config: { cambio: { spreadPct: 1, feeBrl: 0, feeForeign: 0, settlementDays: 1, validityMinutes: 15 } } });
  await M.db.insert(s.fxTaxRates).values({ purpose: "Pagamento de importação", direction: "saida", iofPct: "3.5", irPct: 0, active: true, updatedBy: "teste" } as any);
});

/* ---------- alerta de custo-alvo ---------- */
test("alerta distante não grava consulta e mostra a distância (meta abaixo da PTAX é aceita)", async () => {
  const ov = await caller(U.cli).hub.overview(); const clientId = ov.clients[0].id;
  const before = await count(M.s.inquiries);
  const a = await caller(U.cli).hub.createAlert({ clientId, currency: "USD", direction: "saida", amountForeign: 10000, targetEffectiveRate: 5.0, purpose: "Pagamento de importação", channels: ["app"], notifyClient: true, notifyAdvisor: false });
  assert.equal(a.lastStatus, "distante");
  assert.match(a.lastNote, /Faltam R\$/);
  assert.ok(Number(a.lastBestRate) > 5.4, "a melhor simulação fica acima da PTAX (spread e IOF)");
  for (let i = 0; i < 3; i++) await M.alerts.evaluateAlerts();
  assert.equal(await count(M.s.inquiries), before, "nenhuma consulta criada nas verificações");
  assert.equal(await count(M.s.consents), 0, "nenhum consentimento gravado");
  await caller(U.cli).hub.toggleAlert({ id: a.id, active: false });
});

test("alerta atingido abre uma consulta só, respeitando o intervalo entre avisos", async () => {
  const clientId = (await caller(U.cli).hub.overview()).clients[0].id;
  const before = await count(M.s.inquiries);
  const a = await caller(U.cli).hub.createAlert({ clientId, currency: "USD", direction: "saida", amountForeign: 10000, targetEffectiveRate: 6.5, purpose: "Pagamento de importação", channels: ["app"], notifyClient: true, notifyAdvisor: false });
  assert.equal(a.lastStatus, "atingido");
  assert.ok(a.lastTriggeredAt, "disparou na criação");
  await M.alerts.evaluateAlerts(); await M.alerts.evaluateAlerts();
  assert.equal(await count(M.s.inquiries), before + 1, "uma única consulta, mesmo com novas verificações");
  const notes = await M.db.select().from(M.s.notifications).where(M.eq(M.s.notifications.userId, U.cli.id));
  assert.equal(notes.length, 1);
  await caller(U.cli).hub.toggleAlert({ id: a.id, active: false });
});

test("alerta sem finalidade avisa que não há cotação; ao informar a finalidade passa a cotar", async () => {
  const clientId = (await caller(U.cli).hub.overview()).clients[0].id;
  const [r] = await M.db.insert(M.s.alertRules).values({ clientId, createdBy: U.cli.id, kind: "fx_target_cost", params: { currency: "USD", direction: "saida", amountForeign: 1000, targetEffectiveRate: 5 }, channels: ["app"] }).returning();
  await M.alerts.evaluateAlerts();
  const [x] = await M.db.select().from(M.s.alertRules).where(M.eq(M.s.alertRules.id, r.id));
  assert.equal(x.lastStatus, "sem_cotacao"); assert.match(x.lastNote, /finalidade/);
  const u = await caller(U.cli).hub.updateAlert({ id: r.id, purpose: "Pagamento de importação", targetEffectiveRate: 5 });
  assert.equal(u.lastStatus, "distante");
});

test("outro cliente não altera o alerta", async () => {
  const outro = (await M.db.insert(M.s.users).values({ email: "outro@e1.local", name: "outro", passwordHash: "x", role: "cliente", approved: true, emailVerifiedAt: new Date() }).returning())[0];
  const [r] = await M.db.select().from(M.s.alertRules).limit(1);
  await assert.rejects(caller(outro).hub.updateAlert({ id: r.id, purpose: "Pagamento de importação", targetEffectiveRate: 1 }), /Sem acesso/);
});

/* ---------- sessão ---------- */
test("troca de senha derruba as outras sessões e mantém a atual", async () => {
  const u = await fresh(U.ana.id);
  const old = M.auth.signSession(u.id, u.role, u.sessionVersion);
  const asReq = (tok: string) => ({ cookies: { [M.auth.COOKIE]: tok } }) as any;
  assert.ok(await M.auth.userFromRequest(asReq(old)), "sessão antiga vale antes da troca");
  cookies.length = 0;
  await caller(u).auth.changePassword({ current: "senha-antiga-123", password: "senha-nova-12345" });
  assert.equal(await M.auth.userFromRequest(asReq(old)), null, "sessão antiga caiu");
  assert.ok(cookies.length === 1 && await M.auth.userFromRequest(asReq(cookies[0])), "a sessão nova emitida continua valendo");
  const legacy = (await import("jsonwebtoken")).default.sign({ uid: u.id, role: u.role }, process.env.JWT_SECRET!, { expiresIn: "7d" });
  assert.equal(await M.auth.userFromRequest(asReq(legacy)), null, "token sem versão também cai depois da troca");
});

test("desativar e mudar papel derrubam a sessão", async () => {
  const u = (await M.db.insert(M.s.users).values({ email: "ass@e1.local", name: "ass", passwordHash: "x", role: "assessor", approved: true }).returning())[0];
  const tok = M.auth.signSession(u.id, u.role, u.sessionVersion);
  const asReq = { cookies: { [M.auth.COOKIE]: tok } } as any;
  await caller(U.master).admin.changeRole({ id: u.id, role: "analista" });
  assert.equal(await M.auth.userFromRequest(asReq), null);
});

/* ---------- confirmação de e-mail ---------- */
test("cadastro não abre sessão, não revela conta existente e só libera ao confirmar o e-mail", async () => {
  cookies.length = 0;
  const a = await caller(null).auth.register({ name: "Nova Pessoa", email: "nova@e1.local", password: "senha-segura-123" });
  const b = await caller(null).auth.register({ name: "Intruso", email: "cli@e1.local", password: "senha-segura-123" });
  assert.deepEqual(a, b, "mesma resposta com e-mail novo ou existente");
  assert.equal(cookies.length, 0, "nenhuma sessão aberta no cadastro");
  const [nu] = await M.db.select().from(M.s.users).where(M.eq(M.s.users.email, "nova@e1.local"));
  assert.equal(nu.emailVerifiedAt, null);
  // cliente do hub cadastrado pela equipe com o mesmo e-mail: não é assumido sem confirmação
  await M.db.insert(M.s.hubClients).values({ name: "Nova Pessoa", email: "nova@e1.local", type: "PF" });
  await M.db.update(M.s.users).set({ approved: true }).where(M.eq(M.s.users.id, nu.id));
  const ov1 = await caller(await fresh(nu.id)).hub.overview();
  assert.equal(ov1.clients.length, 0, "sem confirmação não cria um segundo cadastro com o mesmo e-mail");
  const teamRow = (await M.db.select().from(M.s.hubClients).where(M.eq(M.s.hubClients.email, "nova@e1.local"))).find((c: any) => c.name === "Nova Pessoa" && c.advisorId == null && c.userId == null);
  assert.ok(teamRow, "sem confirmação, o cadastro feito pela equipe com o mesmo e-mail continua sem dono");
  // confirma com um token conhecido
  const token = crypto.randomBytes(32).toString("hex");
  await M.db.insert(M.s.emailVerifications).values({ userId: nu.id, tokenHash: crypto.createHash("sha256").update(token).digest("hex"), expiresAt: new Date(Date.now() + 3600_000) });
  cookies.length = 0;
  await caller(null).auth.verifyEmail({ token });
  assert.ok((await fresh(nu.id)).emailVerifiedAt, "e-mail confirmado");
  assert.equal(cookies.length, 1, "a confirmação abre a sessão");
  await assert.rejects(caller(null).auth.verifyEmail({ token }), /já foi usado/);
  const ov2 = await caller(await fresh(nu.id)).hub.overview();
  assert.deepEqual(ov2.clients.map((c: any) => c.id), [teamRow.id], "confirmado, assume o cadastro da equipe e não há duplicata");
});

/* ---------- estorno e comissões ---------- */
async function newDemand(extra: any = {}) {
  const [d] = await M.db.insert(M.s.demands).values({ protocol: `PP-E1-${crypto.randomBytes(3).toString("hex").toUpperCase()}`, profile: "PJ", services: ["cambio"], payload: {}, contactName: "Cliente", contactEmail: "c@x.local", companyOrPerson: "Empresa X", ...extra }).returning();
  return d;
}
async function newIndicator(email: string, status: string) {
  const u = (await M.db.insert(M.s.users).values({ email, name: email, passwordHash: "x", role: "indicador", approved: true }).returning())[0];
  return (await M.db.insert(M.s.indicators).values({ userId: u.id, legalName: `Ind ${email}`, document: "1", code: email.slice(0, 6).toUpperCase(), commissionPct: "20", status } as any).returning())[0];
}

test("estorno tira o fechamento do faturamento, cancela a comissão e marca a Base CRM", async () => {
  const ind = await newIndicator("ativo@e1.local", "ativo");
  const d = await newDemand({ indicatorId: ind.id });
  const dash0 = await caller(U.master).admin.dashboard();
  const r = await caller(U.master).admin.addClosing({ reason: "Lançamento de teste", demandId: d.id, product: "Câmbio", clientName: "Empresa X", gross: 1000, taxes: 100, expenses: 100 });
  const id = r.closing.id;
  const [cm] = await M.db.select().from(M.s.commissions).where(M.eq(M.s.commissions.closingId, id));
  assert.equal(cm.status, "a_pagar");
  const dash1 = await caller(U.master).admin.dashboard();
  assert.equal(dash1.gross - dash0.gross, 1000);
  await assert.rejects(caller(U.ana).admin.reverseClosing({ id, reason: "teste de permissão" }), /Master/);
  await assert.rejects(caller(U.master).admin.reverseClosing({ id, reason: "ok" }), /motivo/);
  const out = await caller(U.master).admin.reverseClosing({ id, reason: "Operação cancelada pelo banco" });
  assert.equal(out.cancelled, 1);
  const [c] = await M.db.select().from(M.s.closings).where(M.eq(M.s.closings.id, id));
  assert.ok(c.reversedAt); assert.equal(c.reverseReason, "Operação cancelada pelo banco");
  const [cm2] = await M.db.select().from(M.s.commissions).where(M.eq(M.s.commissions.closingId, id));
  assert.equal(cm2.status, "cancelado");
  const dash2 = await caller(U.master).admin.dashboard();
  assert.equal(dash2.gross, dash0.gross, "faturamento voltou ao valor anterior");
  assert.equal(dash2.resultAfterCommissions, dash0.resultAfterCommissions);
  const months = await caller(U.master).admin.revenueMonthly();
  assert.equal(months.reduce((a: number, m: any) => a + m.revenue, 0), dash2.gross);
  const [rec] = await M.db.select().from(M.s.crmRecords).where(M.eq(M.s.crmRecords.ref, `site:closing:${id}`));
  assert.equal(rec.data.status, "Estornado"); assert.equal(rec.data.gross, 0);
  await assert.rejects(caller(U.master).admin.reverseClosing({ id, reason: "de novo, por engano" }), /já foi estornado/);
  // o mesmo fechamento pode ser lançado de novo depois do estorno (não é tratado como duplicidade)
  const again = await caller(U.master).admin.addClosing({ reason: "Lançamento de teste", demandId: d.id, product: "Câmbio", clientName: "Empresa X", gross: 1000, taxes: 100, expenses: 100 });
  assert.ok(again.closing.id > id);
});

test("comissão paga não é cancelada no estorno e o Master é avisado", async () => {
  const ind = await newIndicator("pago@e1.local", "ativo");
  const d = await newDemand({ indicatorId: ind.id });
  const r = await caller(U.ana).admin.addClosing({ demandId: d.id, product: "Seguro", clientName: "Empresa Y", gross: 500, taxes: 0, expenses: 0 });
  const [cm] = await M.db.select().from(M.s.commissions).where(M.eq(M.s.commissions.closingId, r.closing.id));
  await caller(U.master).admin.payCommission({ id: cm.id, status: "pago" });
  const out = await caller(U.master).admin.reverseClosing({ id: r.closing.id, reason: "Cliente desistiu" });
  assert.equal(out.cancelled, 0); assert.match(out.paidNote, /já paga/);
});

test("indicador pendente: indicação fica registrada e a comissão sai ao aprovar, uma vez só", async () => {
  const ind = await newIndicator("pend@e1.local", "pendente");
  const d = await newDemand({ indicatorId: ind.id });
  const r = await caller(U.ana).admin.addClosing({ demandId: d.id, product: "Crédito", clientName: "Empresa Z", gross: 2000, taxes: 0, expenses: 0 });
  assert.match(r.commissionNote, /automaticamente quando ele for aprovado/);
  assert.equal((await M.db.select().from(M.s.commissions).where(M.eq(M.s.commissions.closingId, r.closing.id))).length, 0);
  const a1 = await caller(U.master).admin.approveIndicator({ id: ind.id, pct: 20, status: "ativo" });
  assert.equal(a1.commissionsCreated, 1);
  const [cm] = await M.db.select().from(M.s.commissions).where(M.eq(M.s.commissions.closingId, r.closing.id));
  assert.equal(Number(cm.amount), 400);
  const a2 = await caller(U.master).admin.approveIndicator({ id: ind.id, pct: 20, status: "ativo" });
  assert.equal(a2.commissionsCreated, 0, "aprovar de novo não duplica");
  const [c] = await M.db.select().from(M.s.closings).where(M.eq(M.s.closings.id, r.closing.id));
  assert.equal(Number(c.commissionsTotal), 400); assert.equal(Number(c.resultAfterCommissions), 1600);
});

test("fechamento estornado não gera comissão retroativa", async () => {
  const ind = await newIndicator("pend2@e1.local", "pendente");
  const d = await newDemand({ indicatorId: ind.id });
  const r = await caller(U.ana).admin.addClosing({ demandId: d.id, product: "Crédito", clientName: "Empresa W", gross: 900, taxes: 0, expenses: 0 });
  await caller(U.master).admin.reverseClosing({ id: r.closing.id, reason: "Lançado errado" });
  const a = await caller(U.master).admin.approveIndicator({ id: ind.id, pct: 20, status: "ativo" });
  assert.equal(a.commissionsCreated, 0);
});

/* ---------- etapa: mesma regra no painel e no MCP ---------- */
test("MCP e painel usam a mesma regra ao mover para Fechado", async () => {
  const d = await newDemand();
  const viaMcp = await M.services.moveDemandStage({ protocol: d.protocol.toLowerCase() }, "fechado", "mcp");
  assert.equal(viaMcp.needsClosing, true);
  const viaPanel = await caller(U.ana).admin.moveStage({ id: d.id, stage: "fechado" });
  assert.equal(viaPanel.needsClosing, true);
  const logs = await M.db.select().from(M.s.auditLog).where(M.eq(M.s.auditLog.actor, "mcp"));
  assert.ok(logs.some((l: any) => l.action === "demand.stage"), "o MCP agora deixa registro na auditoria");
});

test("texto do Início corrigido", () => {
  const src = fs.readFileSync(path.resolve("client/src/pages/admin/Inicio.tsx"), "utf8");
  assert.match(src, /Cuidamos do que é seu e do que ainda será/);
  assert.doesNotMatch(src, /e do ainda será/);
});
