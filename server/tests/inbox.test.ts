/** Caixa de entrada: assinatura do webhook do Resend, recebimento idempotente, permissões e resposta. Dados de teste. */
import { test, before } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "prophub-test-"));
process.env.PGLITE_PATH = path.join(dir, "db");
process.env.JWT_SECRET ??= "test-secret-test-secret-1234567890";
process.env.RESEND_API_KEY = "re_test_fake";
delete process.env.DATABASE_URL;

let M: any;
const req = { ip: "127.0.0.1", headers: {} } as any;
const caller = (user: any) => M.appRouter.createCaller({ req, res: {} as any, user });
const SECRET = "whsec_" + Buffer.from("segredo-de-teste-1234567890").toString("base64");
const sign = (id: string, ts: string, body: string, secret = SECRET) =>
  "v1," + crypto.createHmac("sha256", Buffer.from(secret.replace(/^whsec_/, ""), "base64")).update(`${id}.${ts}.${body}`).digest("base64");
const fakeFetch = (payload: any, ok = true) => (async () => ({ ok, json: async () => payload })) as any;

before(async () => {
  const dbm = await import("../db");
  await dbm.initDb();
  const schema = await import("../schema");
  const router = await import("../_core/router");
  const inbox = await import("../_core/integrations/inbox");
  M = { db: dbm.db, s: schema, appRouter: router.appRouter, inbox };
  await M.db.insert(schema.users).values([{ email: "m@t.local", name: "M", passwordHash: "x", role: "master" }, { email: "a@t.local", name: "A", passwordHash: "x", role: "analista" }]);
});

const user = async (email: string) => (await M.db.select().from(M.s.users)).find((u: any) => u.email === email);

test("assinatura Svix: aceita a válida, recusa adulterada, vencida e sem segredo", () => {
  const body = JSON.stringify({ type: "email.received", data: { email_id: "e1" } });
  const now = Date.now(), ts = String(Math.floor(now / 1000));
  const ok = { id: "msg_1", timestamp: ts, signature: sign("msg_1", ts, body) };
  assert.equal(M.inbox.verifySvix(SECRET, ok, Buffer.from(body), now), true);
  assert.equal(M.inbox.verifySvix(SECRET, ok, Buffer.from(body + " "), now), false);
  assert.equal(M.inbox.verifySvix(SECRET, { ...ok, signature: sign("msg_1", ts, body, "whsec_" + Buffer.from("outro").toString("base64")) }, Buffer.from(body), now), false);
  assert.equal(M.inbox.verifySvix(SECRET, ok, Buffer.from(body), now + 10 * 60_000), false);
  assert.equal(M.inbox.verifySvix("", ok, Buffer.from(body), now), false);
});

test("e-mail recebido entra uma vez só, vira texto puro e conta como não lido", async () => {
  const ev = { type: "email.received", data: { email_id: "em_1" } };
  const mail = { from: "Cliente <cli@ex.com>", to: ["contato@propositohub.com.br"], subject: "Dúvida", html: "<p>Olá <script>x()</script><b>mundo</b></p>", attachments: [{ id: "att1", filename: "a.pdf", size: 10, content_type: "application/pdf" }] };
  assert.equal(await M.inbox.handleResendEvent(ev, fakeFetch(mail)), "ok");
  assert.equal(await M.inbox.handleResendEvent(ev, fakeFetch(mail)), "ok");
  const m = caller(await user("m@t.local"));
  const rows = await m.admin.emailsList({ folder: "inbox" });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].bodyText, "Olá mundo");
  assert.ok(!/script|<b>/.test(rows[0].bodyText));
  assert.equal(await m.admin.emailsCountUnread(), 1);
  assert.equal(await M.inbox.handleResendEvent({ type: "email.delivered", data: { email_id: "x" } }, fakeFetch({})), "ignorado");
  assert.equal(await M.inbox.handleResendEvent({ type: "email.received", data: { email_id: "em_falha" } }, fakeFetch({ error: "x" }, false)), "falhou");
});

test("só o Master acessa a caixa; ler, arquivar, lixeira e exclusão definitiva", async () => {
  const ana = caller(await user("a@t.local"));
  await assert.rejects(() => ana.admin.emailsList({ folder: "inbox" }), /restrito ao Master/);
  await assert.rejects(() => ana.admin.emailsReply({ id: 1, body: "x" }), /restrito ao Master/);
  const m = caller(await user("m@t.local"));
  const [row] = await m.admin.emailsList({ folder: "inbox" });
  await m.admin.emailsFlag({ id: row.id, flag: "isRead", value: true });
  assert.equal(await m.admin.emailsCountUnread(), 0);
  await assert.rejects(() => m.admin.emailsDeletePermanent({ id: row.id }), /lixeira/);
  await m.admin.emailsFlag({ id: row.id, flag: "isArchived", value: true });
  assert.equal((await m.admin.emailsList({ folder: "archived" })).length, 1);
  await m.admin.emailsFlag({ id: row.id, flag: "isArchived", value: false });
  await m.admin.emailsFlag({ id: row.id, flag: "isDeleted", value: true });
  assert.equal((await m.admin.emailsList({ folder: "trash" })).length, 1);
  await m.admin.emailsDeletePermanent({ id: row.id });
  assert.equal((await m.admin.emailsList({ folder: "trash" })).length, 0);
});

test("resposta e e-mail novo ficam em Enviados e no registro do sistema (envio simulado)", async () => {
  delete process.env.RESEND_API_KEY; // o env já foi lido; sendMail usa env.resendKey carregado
  const m = caller(await user("m@t.local"));
  const origKey = (await import("../env")).env as any;
  const saved = origKey.resendKey; origKey.resendKey = "";
  try {
    await M.db.insert(M.s.inboxMessages).values({ resendEmailId: "em_2", fromAddress: "Fulano <fulano@ex.com>", subject: "Orçamento", bodyText: "Quero cotar" });
    const [row] = await m.admin.emailsList({ folder: "inbox" });
    await m.admin.emailsReply({ id: row.id, body: "Claro, <b>segue</b>" });
    await m.admin.emailsSendNew({ to: "novo@ex.com", subject: "Olá\nX", body: "Oi" });
    const sent = await m.admin.emailsListSent();
    assert.equal(sent.length, 2);
    assert.ok(sent.some((s: any) => s.toAddress === "fulano@ex.com" && s.subject === "Re: Orçamento"));
    assert.ok(sent.every((s: any) => !/[\r\n]/.test(s.subject)));
    assert.equal((await m.admin.emailsList({ folder: "inbox" }))[0].isReplied, true);
    const log = await m.admin.mailLog({ q: "fulano@ex.com" });
    assert.equal(log.rows[0].subject, "Re: Orçamento");
  } finally { origKey.resendKey = saved; }
});
