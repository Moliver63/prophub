/** Disparo para parceiros: permissão, endereço do cadastro, texto escapado, anexo, repetição e histórico. Dados de teste. */
import { test, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "prophub-test-"));
process.env.PGLITE_PATH = path.join(dir, "db");
process.env.JWT_SECRET ??= "test-secret-test-secret-1234567890";
process.env.RESEND_API_KEY = "re_test_fake";
delete process.env.DATABASE_URL;

let M: any;
const calls: any[] = [];
const req = { ip: "127.0.0.1", headers: {} } as any;
const user = async (email: string) => (await M.db.select().from(M.s.users)).find((u: any) => u.email === email);
const as = async (email: string) => M.appRouter.createCaller({ req, res: {} as any, user: await user(email) });
const base = { purpose: "livre" as const, subject: "Assunto para {nome}", body: "Olá, {nome}. <script>x</script> Texto de {remetente}." };

before(async () => {
  const dbm = await import("../db");
  await dbm.initDb();
  M = { db: dbm.db, s: await import("../schema"), appRouter: (await import("../_core/router")).appRouter };
  await M.db.insert(M.s.users).values([{ email: "m@t.local", name: "Mestre", passwordHash: "x", role: "master" }, { email: "a@t.local", name: "A", passwordHash: "x", role: "analista" }]);
  globalThis.fetch = (async (_u: any, o: any) => { calls.push(JSON.parse(o.body)); return { ok: true, json: async () => ({ id: "p1" }) }; }) as any;
});

test("envio individual, só Master, com anexo, sem repetir e com histórico", async () => {
  const mk = async (name: string, email: string | null) => (await M.db.insert(M.s.partners).values({ name, kind: "banco", products: [], email }).returning())[0].id;
  const a = await mk("Banco A", "cambio@a.test"), b = await mk("Banco B", null);
  const master = await as("m@t.local");
  await assert.rejects((await as("a@t.local")).partnerMail.send({ source: "cadastro", ids: [a], ...base }));

  const r = await master.partnerMail.send({ source: "cadastro", ids: [a, b], ...base, attachContract: true });
  assert.deepEqual(r.results.map((x: any) => x.status).sort(), ["enviado", "sem_email"]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].to, "cambio@a.test");
  assert.equal(calls[0].subject, "Assunto para Banco A");
  assert.match(calls[0].html, /&lt;script&gt;/);
  assert.doesNotMatch(calls[0].html, /<script>/);
  assert.equal(calls[0].reply_to, "m@t.local");
  assert.equal(Buffer.from(calls[0].attachments[0].content, "base64").subarray(0, 4).toString(), "%PDF");

  assert.equal((await master.partnerMail.send({ source: "cadastro", ids: [a], ...base })).results[0].status, "repetido");
  assert.equal((await master.partnerMail.send({ source: "cadastro", ids: [a], ...base, repeat: true })).results[0].status, "enviado");
  assert.equal((await master.partnerMail.history({ source: "cadastro", id: a })).length, 2);

  const prev = await master.partnerMail.preview({ source: "cadastro", id: a, ...base });
  assert.match(prev.html, /Mestre/);
  assert.equal(calls.length, 2);
});

test("base CRM usa o e-mail e o contato do registro, e ignora outros tipos", async () => {
  const [p] = await M.db.insert(M.s.crmRecords).values({ kind: "partner", ref: "t1", name: "Empresa X", data: { name: "Empresa X", contact: "Joana", email: "Joana <joana@x.test>; outro@x.test" } }).returning();
  const [c] = await M.db.insert(M.s.crmRecords).values({ kind: "client", ref: "t2", name: "Cliente", data: { name: "Cliente", email: "c@x.test" } }).returning();
  const master = await as("m@t.local");
  const rec = await master.partnerMail.recipients({ source: "base", ids: [p.id, c.id] });
  assert.deepEqual(rec.map((x: any) => [x.contact, x.email]), [["Joana", "joana@x.test"]]);
});

test("Cc e Cco vão no envio e ficam no histórico; e-mail que falta é salvo sem substituir outro", async () => {
  const master = await as("m@t.local");
  const [p] = await M.db.insert(M.s.partners).values({ name: "Banco C", kind: "banco", products: [] }).returning();
  await assert.rejects((await as("a@t.local")).partnerMail.saveEmail({ source: "cadastro", id: p.id, email: "c@c.test" }));
  await assert.rejects(master.partnerMail.saveEmail({ source: "cadastro", id: p.id, email: "sem-arroba" }));
  await master.partnerMail.saveEmail({ source: "cadastro", id: p.id, email: "Cambio@C.test" });
  await assert.rejects(master.partnerMail.saveEmail({ source: "cadastro", id: p.id, email: "outro@c.test" }));

  await assert.rejects(master.partnerMail.send({ source: "cadastro", ids: [p.id], ...base, cc: "x@y.test, errado" }));
  await master.partnerMail.send({ source: "cadastro", ids: [p.id], ...base, cc: "gestor@t.test; cambio@c.test", bcc: "arquivo@t.test, gestor@t.test" });
  const sent = calls.at(-1);
  assert.equal(sent.to, "cambio@c.test");
  assert.deepEqual(sent.cc, ["gestor@t.test"]);
  assert.deepEqual(sent.bcc, ["arquivo@t.test"]);
  const [h] = await master.partnerMail.history({ source: "cadastro", id: p.id });
  assert.deepEqual([h.cc, h.bcc], ["gestor@t.test", "arquivo@t.test"]);

  await master.partnerMail.test({ source: "cadastro", id: p.id, ...base });
  assert.equal(calls.at(-1).cc, undefined);

  const [r] = await M.db.insert(M.s.crmRecords).values({ kind: "partner", ref: "t3", name: "Sem E-mail", data: { name: "Sem E-mail" } }).returning();
  await master.partnerMail.saveEmail({ source: "base", id: r.id, email: "novo@s.test" });
  const saved = (await M.db.select().from(M.s.crmRecords)).find((x: any) => x.id === r.id);
  assert.equal(saved.data.email, "novo@s.test");
  assert.ok(saved.manualKeys.includes("email"));
});

test("anexos: conteúdo conferido, só de quem anexou, e vão junto com o contrato", async () => {
  const att = await import("../_core/mailAttachments");
  const master = await as("m@t.local"), me = await user("m@t.local");
  const pdf = Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.alloc(64), Buffer.from("%%EOF")]);
  assert.equal(att.keepAttachment(me.id, "virus.exe", pdf).ok, false);
  assert.equal(att.keepAttachment(me.id, "falso.pdf", Buffer.from("MZ" + "0".repeat(64))).ok, false);
  const f = att.keepAttachment(me.id, "../../Proposta.pdf", pdf); assert.ok(f.ok);
  const outro = att.keepAttachment(me.id + 99, "alheio.pdf", pdf); assert.ok(outro.ok);
  const [p] = await M.db.insert(M.s.partners).values({ name: "Banco D", kind: "banco", products: [], email: "d@d.test" }).returning();
  await assert.rejects(master.partnerMail.send({ source: "cadastro", ids: [p.id], ...base, fileIds: [(outro as any).id] }));
  await master.partnerMail.send({ source: "cadastro", ids: [p.id], ...base, attachContract: true, fileIds: [(f as any).id] });
  assert.deepEqual(calls.at(-1).attachments.map((a: any) => a.filename), ["Contrato de Cotacao Proposito Hub v1.pdf", "Proposta.pdf"]);
  assert.equal((await master.partnerMail.history({ source: "cadastro", id: p.id }))[0].files, "Proposta.pdf");
});
