/**
 * Etapa 2 (consolidação): cadastro único de clientes e parceiros, sincronização com fila e sem vínculo por nome ou e-mail.
 * Banco isolado (PGlite) com as migrações do projeto. Documentos são números de teste válidos.
 */
import { test, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "prophub-etapa2-"));
process.env.PGLITE_PATH = path.join(dir, "db");
process.env.JWT_SECRET ??= "test-secret-test-secret-1234567890";
delete process.env.DATABASE_URL;
delete process.env.RESEND_API_KEY;

// CPFs e CNPJs válidos de teste (dígitos verificadores corretos)
const CPF_A = "529.982.247-25", CPF_B = "111.444.777-35", CPF_C = "390.533.447-05";
const CNPJ_A = "11.222.333/0001-81", CNPJ_X = "12.ABC.345/01DE-35";

let M: any; const U: Record<string, any> = {};
const req = { ip: "127.0.0.1", headers: {} } as any;
const res = { cookie() {}, clearCookie() {} } as any;
const caller = (user: any) => M.appRouter.createCaller({ req, res, user });
const rows = async (t: any, w?: any) => w ? M.db.select().from(t).where(w) : M.db.select().from(t);

before(async () => {
  const dbm = await import("../db"); await dbm.initDb();
  const s = await import("../schema"); const r = await import("../_core/router");
  const d = await import("drizzle-orm");
  M = { db: dbm.db, s, appRouter: r.appRouter, ...d, clientes: await import("../_core/clientes"), parceiros: await import("../_core/parceiros"), sync: await import("../_core/crm/sync"), imp: await import("../_core/crm/import") };
  const mk = async (email: string, role: string) => (await M.db.insert(s.users).values({ email, name: email.split("@")[0], passwordHash: "x", role, approved: true, emailVerifiedAt: new Date() }).returning())[0];
  U.master = await mk("master@e2.local", "master"); U.ana = await mk("ana@e2.local", "analista"); U.ass = await mk("ass@e2.local", "assessor");
});

/* ---------- cadastro sem duplicidade ---------- */
test("createClient: mesmo CPF não cria segundo cliente; inválido é recusado; sem documento fica provisório", async () => {
  const a = await caller(U.ana).hub.createClient({ type: "PF", name: "Ana Souza", email: "ana.souza@x.com", document: CPF_A });
  assert.equal(a.status, "ativo"); assert.equal(a.documentKey, "52998224725"); assert.equal(a.document, CPF_A);
  await assert.rejects(caller(U.ass).hub.createClient({ type: "PF", name: "Ana S.", email: "outra@x.com", document: "52998224725" }), (e: any) => e.code === "CONFLICT" && /Ana Souza/.test(e.message));
  await assert.rejects(caller(U.ana).hub.createClient({ type: "PF", name: "Errado", email: "e@x.com", document: "529.982.247-24" }), /CPF inválido/);
  const prov = await caller(U.ana).hub.createClient({ type: "PF", name: "Sem Documento", email: "sem@x.com" });
  assert.equal(prov.status, "provisorio"); assert.equal(prov.documentKey, null);
  // PF e PJ com o mesmo e-mail convivem
  const pj = await caller(U.ana).hub.createClient({ type: "PJ", name: "Ana Souza ME", email: "ana.souza@x.com", document: CNPJ_A });
  assert.equal(pj.type, "PJ");
  // todo cliente novo aparece na Base de Clientes, ligado ao cadastro
  const recs = await rows(M.s.crmRecords, M.eq(M.s.crmRecords.kind, "client"));
  for (const id of [a.id, prov.id, pj.id]) assert.ok(recs.some((r: any) => r.clientId === id), `cliente ${id} na Base`);
});

test("CNPJ alfanumérico é aceito e normalizado", async () => {
  const c = await caller(U.ana).hub.createClient({ type: "PJ", name: "Empresa Nova", email: "nova@x.com", document: "12abc34501de35" });
  assert.equal(c.documentKey, "12ABC34501DE35"); assert.equal(c.document, CNPJ_X);
});

test("nada é unido por e-mail ou nome: vira sugestão para o Master", async () => {
  const x = await caller(U.ana).hub.createClient({ type: "PF", name: "João Lima", email: "joao@x.com" });
  const y = await caller(U.ana).hub.createClient({ type: "PF", name: "João Lima", email: "joao@x.com" });
  assert.notEqual(x.id, y.id, "dois cadastros: ninguém foi unido sozinho");
  const sug = await caller(U.master).crm.suggestions();
  const mine = sug.filter((s: any) => s.kind === "client" && s.source.id === y.id && s.target.id === x.id);
  assert.equal(mine.length, 1, "um pedido de decisão por par");
  assert.equal(mine[0].reason, "email, nome");
});

/* ---------- Base de Clientes lê e grava o cadastro único ---------- */
test("editar na Base grava no cadastro único; documento de outro cliente é recusado", async () => {
  const list = await caller(U.ana).crm.list({ kind: "client", q: "Sem Documento" });
  const rec = list.rows[0]; assert.ok(rec.clientId);
  await caller(U.ana).crm.save({ kind: "client", id: rec.id, data: { phone: "11 98888-7777", doc: CPF_B, activity: "Importação" } });
  const [c] = await rows(M.s.hubClients, M.eq(M.s.hubClients.id, rec.clientId));
  assert.equal(c.phone, "11 98888-7777"); assert.equal(c.documentKey, "11144477735"); assert.equal(c.status, "ativo");
  const again = await caller(U.ana).crm.list({ kind: "client", q: "Sem Documento" });
  assert.equal(again.rows[0].data.doc, CPF_B, "a Base mostra o dado do cadastro");
  assert.equal(again.rows[0].data.activity, "Importação", "campo comercial fica na Base");
  await assert.rejects(caller(U.ana).crm.save({ kind: "client", id: rec.id, data: { doc: CPF_A } }), /já pertence ao cliente Ana Souza/);
  // cliente novo pela Base com CPF existente não duplica
  await assert.rejects(caller(U.ana).crm.save({ kind: "client", data: { name: "Ana de novo", doc: CPF_A } }), (e: any) => e.code === "CONFLICT");
  const novo = await caller(U.ana).crm.save({ kind: "client", data: { name: "Cliente Base", doc: CPF_C, email: "base@x.com", status: "Prospecção" } });
  const [nr] = await rows(M.s.crmRecords, M.eq(M.s.crmRecords.id, novo.id));
  const [nc] = await rows(M.s.hubClients, M.eq(M.s.hubClients.id, nr.clientId));
  assert.equal(nc.documentKey, "39053344705"); assert.equal(nc.origin, "equipe");
});

/* ---------- consolidação dos cadastros existentes ---------- */
test("consolidação: prévia não altera nada; execução liga por documento; repetir não duplica", async () => {
  const { crmRecords, hubClients } = M.s;
  // registros antigos da planilha, ainda sem vínculo
  const ins = async (ref: string, data: any) => (await M.db.insert(crmRecords).values({ kind: "client", ref, line: 1, name: data.name, data, source: "planilha" }).returning())[0];
  const p1 = await ins("p1", { name: "ANA SOUZA (planilha)", doc: "529.982.247-25", email: "ana.planilha@x.com" });      // mesmo CPF da Ana
  const p2 = await ins("p2", { name: "Empresa Planilha", doc: "45.997.418/0001-53", email: "contato@planilha.com" }); // CNPJ novo
  const p3 = await ins("p3", { name: "João Lima", email: "joao@x.com" });                                             // sem documento
  const p4 = await ins("p4", { name: "Doc Errado", doc: "123.456.789-00" });                                         // documento inválido
  const before = (await rows(hubClients)).length;
  const prev = await caller(U.master).crm.consolidate({ dryRun: true });
  assert.equal(prev.clientes.dryRun, true);
  assert.equal(prev.clientes.baseCrm.vinculadosPorDocumento, 1);
  assert.equal(prev.clientes.baseCrm.novosClientes, 3);
  assert.equal((await rows(hubClients)).length, before, "prévia não cria cadastros");
  assert.equal((await rows(crmRecords, M.eq(crmRecords.id, p1.id)))[0].clientId, null, "prévia não liga");
  const run = await caller(U.master).crm.consolidate({ dryRun: false });
  const get = async (id: number) => (await rows(crmRecords, M.eq(crmRecords.id, id)))[0];
  const ana = (await rows(hubClients, M.eq(hubClients.documentKey, "52998224725")))[0];
  assert.equal((await get(p1.id)).clientId, ana.id, "planilha com o mesmo CPF aponta para a Ana");
  const c2 = (await rows(hubClients, M.eq(hubClients.id, (await get(p2.id)).clientId)))[0];
  assert.equal(c2.documentKey, "45997418000153"); assert.equal(c2.origin, "base_crm"); assert.equal(c2.batch, run.clientes.batch);
  const c3 = (await rows(hubClients, M.eq(hubClients.id, (await get(p3.id)).clientId)))[0];
  assert.equal(c3.status, "provisorio", "sem documento: provisório, não unido ao João que já existia");
  const c4 = (await rows(hubClients, M.eq(hubClients.id, (await get(p4.id)).clientId)))[0];
  assert.equal(c4.documentKey, null); assert.equal(c4.document, "123.456.789-00", "documento inválido fica guardado como texto");
  // a Base mostra um registro por cliente: a Ana aparece uma vez, com o dado do cadastro
  const anaRows = (await caller(U.ana).crm.list({ kind: "client", q: "Souza", limit: 50 })).rows.filter((r: any) => r.clientId === ana.id);
  assert.equal(anaRows.length, 1); assert.equal(anaRows[0].name, "Ana Souza");
  const total = (await rows(hubClients)).length;
  const again = await caller(U.master).crm.consolidate({ dryRun: false });
  assert.equal(again.clientes.baseCrm.novosClientes, 0); assert.equal((await rows(hubClients)).length, total, "rodar de novo não duplica");
  // todo cliente do cadastro tem registro na Base
  const linked = new Set((await rows(crmRecords, M.eq(crmRecords.kind, "client"))).map((r: any) => r.clientId));
  for (const c of await rows(hubClients, M.isNull(hubClients.mergedInto))) assert.ok(linked.has(c.id), `cliente ${c.name} sem registro na Base`);
});

/* ---------- mescla e desfazer ---------- */
test("mescla move consultas, alertas e registros; desfazer volta tudo", async () => {
  const { hubClients, inquiries, alertRules, crmRecords } = M.s;
  const [a, b] = await M.db.insert(hubClients).values([{ name: "Maria A", email: "maria@x.com", type: "PF" }, { name: "Maria B", email: "maria2@x.com", type: "PF", document: CPF_C.replace("390", "390") }]).returning();
  const [inq] = await M.db.insert(inquiries).values({ protocol: "CB-M-1", product: "cambio", clientId: b.id, params: {} }).returning();
  const [al] = await M.db.insert(alertRules).values({ clientId: b.id, kind: "fx_target_cost", params: {}, channels: ["app"] }).returning();
  await M.clientes.ensureCrmClientRecord(b, "site");
  const out = await caller(U.master).crm.mergeClients({ kind: "client", sourceId: b.id, targetId: a.id });
  assert.equal(out.moved.inquiries, 1); assert.equal(out.moved.alertRules, 1); assert.equal(out.moved.crmRecords, 1);
  assert.equal((await rows(inquiries, M.eq(inquiries.id, inq.id)))[0].clientId, a.id);
  const [bAfter] = await rows(hubClients, M.eq(hubClients.id, b.id)); assert.equal(bAfter.mergedInto, a.id);
  await assert.rejects(caller(U.ana).crm.mergeClients({ kind: "client", sourceId: a.id, targetId: b.id }), /Master/);
  await caller(U.master).crm.undoMerge({ auditId: out.auditId });
  assert.equal((await rows(inquiries, M.eq(inquiries.id, inq.id)))[0].clientId, b.id);
  assert.equal((await rows(alertRules, M.eq(alertRules.id, al.id)))[0].clientId, b.id);
  assert.equal((await rows(hubClients, M.eq(hubClients.id, b.id)))[0].mergedInto, null);
  await assert.rejects(caller(U.master).crm.undoMerge({ auditId: out.auditId }), /já foi desfeita/);
  void crmRecords;
});

test("mescla recusa documentos diferentes", async () => {
  const x = (await M.db.select().from(M.s.hubClients).where(M.eq(M.s.hubClients.documentKey, "52998224725")))[0];
  const y = (await M.db.select().from(M.s.hubClients).where(M.eq(M.s.hubClients.documentKey, "11144477735")))[0];
  await assert.rejects(caller(U.master).crm.mergeClients({ kind: "client", sourceId: y.id, targetId: x.id }), /documentos diferentes|CPF\/CNPJ diferentes/);
});

/* ---------- sincronização ---------- */
test("fechamento liga ao cliente pelo CPF da demanda, nunca pelo nome", async () => {
  const { demands, closings, hubClients } = M.s;
  const [d] = await M.db.insert(demands).values({ protocol: "PP-E2-1", profile: "PF", services: ["cambio"], payload: { kyc: { cpf: CPF_A } }, contactName: "Ana", contactEmail: "ana.form@x.com", companyOrPerson: "Ana Souza" }).returning();
  const r = await caller(U.ana).admin.addClosing({ demandId: d.id, product: "Câmbio", clientName: "Ana Souza", gross: 100 });
  const [c] = await rows(closings, M.eq(closings.id, r.closing.id));
  const ana = (await rows(hubClients, M.eq(hubClients.documentKey, "52998224725")))[0];
  assert.equal(c.clientId, ana.id, "achou pelo CPF");
  assert.equal((await rows(demands, M.eq(demands.id, d.id)))[0].clientId, ana.id);
  // mesmo nome de um cliente existente, sem documento: não liga a ele; cria provisório e sugere
  const r2 = await caller(U.ana).admin.addClosing({ product: "Seguro", clientName: "Cliente Base", gross: 50 });
  const [c2] = await rows(closings, M.eq(closings.id, r2.closing.id));
  const base = (await rows(hubClients, M.eq(hubClients.documentKey, "39053344705")))[0];
  assert.notEqual(c2.clientId, base.id);
  const sug = await caller(U.master).crm.suggestions();
  assert.ok(sug.some((s: any) => s.kind === "client" && /nome/.test(s.reason) && s.target.id === base.id && s.source.id === c2.clientId));
});

test("falha na sincronização vai para a fila, com retentativa e reprocesso", async () => {
  const { crmSyncQueue } = M.s;
  let n = 0;
  await M.sync.run("demand", 99999, async () => { n++; throw new Error("banco ocupado"); });
  let [t] = await rows(crmSyncQueue, M.eq(crmSyncQueue.entityId, 99999));
  assert.equal(t.status, "pendente"); assert.equal(t.attempts, 1); assert.match(t.lastError, /banco ocupado/);
  assert.ok(new Date(t.nextAt).getTime() > Date.now(), "próxima tentativa agendada");
  await M.sync.run("demand", 99999, async () => { throw new Error("de novo"); });
  [t] = await rows(crmSyncQueue, M.eq(crmSyncQueue.entityId, 99999));
  assert.equal(t.attempts, 2);
  const q = await caller(U.master).crm.syncQueue();
  assert.ok(q.pending.some((x: any) => x.id === t.id), "aparece em Manutenção");
  // a demanda não existe: o reprocesso roda a sincronização real, que termina sem erro e fecha a pendência
  const after = await caller(U.master).crm.retrySync({ id: t.id });
  assert.equal(after.status, "feito");
  // esgotadas as tentativas, fica como "falhou" para decisão humana
  for (let i = 0; i < 8; i++) await M.sync.run("closing", 88888, async () => { throw new Error("x"); });
  const [f] = await rows(crmSyncQueue, M.eq(crmSyncQueue.entityId, 88888));
  assert.equal(f.status, "falhou");
  assert.equal(n, 1);
});

test("fila: tarefa vencida é processada pelo ciclo automático", async () => {
  const { crmSyncQueue, demands } = M.s;
  const [d] = await M.db.insert(demands).values({ protocol: "PP-E2-Q", profile: "PJ", services: ["cambio"], payload: {}, contactName: "Q", contactEmail: "q@x.com" }).returning();
  await M.db.insert(crmSyncQueue).values({ task: "demand", entityId: d.id, status: "pendente", attempts: 1, nextAt: new Date(Date.now() - 1000) });
  const r = await M.sync.processQueue();
  assert.ok(r.processed >= 1);
  const [t] = await rows(crmSyncQueue, M.and(M.eq(crmSyncQueue.task, "demand"), M.eq(crmSyncQueue.entityId, d.id)));
  assert.equal(t.status, "feito");
  const card = await rows(M.s.crmRecords, M.eq(M.s.crmRecords.ref, `site:demand:${d.id}`));
  assert.equal(card.length, 1);
});

/* ---------- parceiros ---------- */
test("parceiro único: Base liga por CNPJ, cria cadastro sem condições para o resto e sugere por nome", async () => {
  const { partners, crmRecords } = M.s;
  const ok = await caller(U.ana).hub.savePartner({ name: "Banco Alfa", kind: "banco", roles: ["instituicao"], document: CNPJ_A, connectorMode: "manual", active: true, cambio: { spreadPct: 1, feeBrl: 0, feeForeign: 0, settlementDays: 1, validityMinutes: 15 } } as any);
  await assert.rejects(caller(U.ana).hub.savePartner({ name: "Banco Alfa Duplicado", kind: "banco", roles: ["instituicao"], document: "11222333000181", connectorMode: "manual", active: true, cambio: { spreadPct: 1, feeBrl: 0, feeForeign: 0, settlementDays: 1, validityMinutes: 15 } } as any), (e: any) => e.code === "CONFLICT");
  const ins = async (kind: string, ref: string, data: any) => (await M.db.insert(crmRecords).values({ kind, ref, line: 1, name: data.name, data, source: "planilha" }).returning())[0];
  const i1 = await ins("institution", "i1", { name: "Banco Alfa S.A.", cnpj: CNPJ_A });
  const i2 = await ins("institution", "i2", { name: "banco alfa" });
  const b1 = await ins("partner", "b1", { name: "Parceiro Beta", doc: "45.997.418/0001-53", commission: 0.3 });
  const out = await caller(U.master).crm.consolidate({ dryRun: false });
  assert.ok(out.parceiros.baseCrm.vinculadosPorDocumento >= 1);
  const get = async (id: number) => (await rows(crmRecords, M.eq(crmRecords.id, id)))[0];
  assert.equal((await get(i1.id)).partnerId, ok.id, "mesmo CNPJ: mesmo cadastro");
  const p2 = (await rows(partners, M.eq(partners.id, (await get(i2.id)).partnerId)))[0];
  assert.notEqual(p2.id, ok.id, "sem documento não une pelo nome");
  assert.equal(p2.active, false, "cadastro novo entra inativo, sem condições operacionais");
  const sug = await caller(U.master).crm.suggestions();
  assert.ok(sug.some((s: any) => s.kind === "partner" && s.reason === "nome" && s.target.id === ok.id && s.source.id === p2.id));
  const pb = (await rows(partners, M.eq(partners.id, (await get(b1.id)).partnerId)))[0];
  assert.deepEqual(pb.roles, ["parceiro"]);
  // a aba Parceiros mostra o vínculo
  const list = await caller(U.ana).crm.list({ kind: "institution", limit: 50 });
  assert.equal(list.rows.find((r: any) => r.id === i1.id).partner.name, "Banco Alfa");
  // mescla dos parceiros e desfazer
  const m = await caller(U.master).crm.mergeClients({ kind: "partner", sourceId: p2.id, targetId: ok.id });
  assert.equal(m.moved.crmRecords, 1);
  assert.equal((await get(i2.id)).partnerId, ok.id);
  assert.ok(!(await caller(U.ana).hub.partnersList()).some((p: any) => p.id === p2.id), "mesclado some das listas");
  await caller(U.master).crm.undoMerge({ auditId: m.auditId });
  assert.equal((await get(i2.id)).partnerId, p2.id);
});

/* ---------- importação não desfaz vínculos ---------- */
test("importar em modo substituir mantém registros ligados ao cadastro único", async () => {
  const { crmRecords } = M.s;
  const linkedBefore = (await rows(crmRecords, M.eq(crmRecords.kind, "client"))).filter((r: any) => r.clientId != null).length;
  const sheet = [["Cliente", "CPF / CNPJ", "E-mail"], ["Ana Souza", CPF_A, "ana@x.com"], ["Nova Linha", "", "nova@linha.com"]];
  await M.imp.importSheet(sheet, "client", { name: 0, doc: 1, email: 2 }, "replace", false, "teste", "planilha.xlsx");
  const after = await rows(crmRecords, M.eq(crmRecords.kind, "client"));
  assert.equal(after.filter((r: any) => r.clientId != null).length, linkedBefore, "nenhum vínculo perdido");
});

test("cadastro antigo com documento só em texto é reconhecido pelo CPF/CNPJ (não duplica antes da consolidação)", async () => {
  const { hubClients, closings, demands } = M.s;
  const [old] = await M.db.insert(hubClients).values({ name: "Legado Ltda", email: "legado@x.com", type: "PJ", document: "33.000.167/0001-01" }).returning();
  assert.equal(old.documentKey, null);
  const [d] = await M.db.insert(demands).values({ protocol: "PP-E2-LEG", profile: "PJ", services: ["cambio"], payload: { kyc: { cnpj: "33000167000101" } }, contactName: "L", contactEmail: "l@x.com", companyOrPerson: "Legado Ltda" }).returning();
  const r = await caller(U.ana).admin.addClosing({ demandId: d.id, product: "Câmbio", clientName: "Legado Ltda", gross: 10 });
  const [c] = await rows(closings, M.eq(closings.id, r.closing.id));
  assert.equal(c.clientId, old.id, "o fechamento achou o cadastro antigo pelo CNPJ");
  const [after] = await rows(hubClients, M.eq(hubClients.id, old.id));
  assert.equal(after.documentKey, "33000167000101"); assert.equal(after.status, "ativo");
  assert.equal((await rows(hubClients, M.eq(hubClients.documentKey, "33000167000101"))).length, 1);
});
