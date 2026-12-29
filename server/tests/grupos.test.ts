/** Grupo de WhatsApp do fechamento de câmbio. Dados de teste; a API da Meta é simulada. */
import { test, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "prophub-grupos-"));
process.env.PGLITE_PATH = path.join(dir, "db");
process.env.JWT_SECRET ??= "test-secret-test-secret-1234567890";
delete process.env.DATABASE_URL; delete process.env.RESEND_API_KEY;

let M: any, master: any, staff: any, advisor: any, clientUser: any, clientId: number, offerPartner: number;
const req = { ip: "127.0.0.1", headers: {} } as any;
const caller = (user: any) => M.router.appRouter.createCaller({ req, res: {} as any, user });
const LINK = "https://chat.whatsapp.com/AbCdEf1234567890";

before(async () => {
  const dbm = await import("../db"); await dbm.initDb();
  // estes cenários usam alíquota digitada; a trava do IOF/IR (ligada por padrão) tem teste próprio em banco.test.ts
  await dbm.db.insert((await import("../schema")).appSettings).values({ key: "fx_rules", value: { requireTaxRule: false, restrictManualFx: false, requireBankReference: false }, updatedBy: "teste" });
  const s = await import("../schema");
  M = { db: dbm.db, s, router: await import("../_core/router"), groups: await import("../_core/hub/groups"), env: (await import("../env")).env };
  const mk = async (email: string, role: string, phone?: string) => (await M.db.insert(s.users).values({ email, name: email.split("@")[0], passwordHash: "x", role, phone }).returning())[0];
  master = await mk("master@grupo.local", "master");
  staff = await mk("ana@grupo.local", "analista");
  advisor = await mk("assessor@grupo.local", "assessor", "(47) 99911-2233");
  clientUser = await mk("cliente@grupo.local", "cliente");
  clientId = (await M.db.insert(s.hubClients).values({ name: "Carla Souza", email: clientUser.email, userId: clientUser.id, advisorId: advisor.id, phone: "+55 47 99888-7766" }).returning())[0].id;
  offerPartner = (await M.db.insert(s.partners).values({ name: "Instituição Sigilosa", kind: "banco", roles: ["instituicao"], products: ["cambio"], connectorMode: "manual", active: false, config: {} }).returning())[0].id;
});

let seq = 0;
async function liquidated() {
  const [inq] = await M.db.insert(M.s.inquiries).values({ protocol: `CB-${++seq}`, product: "cambio", clientId, createdBy: clientUser.id, requestMode: "manual", requestKey: `g${seq}`, params: { direction: "saida", currency: "USD", amountForeign: 1000, purpose: "Teste" }, prefsSnapshot: {}, sharedWithClient: true }).returning();
  await caller(staff).hub.saveProposal({ inquiryId: inq.id, institutionId: offerPartner, costRate: 5, clientRate: 5.2, iofPct: 1, irPct: 0, institutionFeesBrl: 10, passedFeesBrl: 20, settlementDays: 1, validUntil: new Date(Date.now() + 3600_000).toISOString(), nature: { code: "46978", usdEquivalent: 1000 } });
  const [v] = (await M.db.select().from(M.s.proposalVersions)).filter((x: any) => x.inquiryId === inq.id);
  await caller(clientUser).hub.confirm({ inquiryId: inq.id, offerId: v.offerId, versionId: v.id, accept: true });
  await caller(staff).hub.advance({ inquiryId: inq.id, to: "contratada" });
  const r = await caller(master).hub.advance({ inquiryId: inq.id, to: "liquidada" });
  return { inq, closingId: r.closingId as number };
}
const groupsOf = async (closingId: number) => (await M.db.select().from(M.s.closingGroups)).filter((g: any) => g.closingId === closingId);

test("liquidar cria um registro, com cliente e assessor, uma vez só", async () => {
  const { inq, closingId } = await liquidated();
  await M.groups.ensureClosingGroup(closingId, "de novo");
  await Promise.all([M.groups.ensureClosingGroup(closingId, "a"), M.groups.ensureClosingGroup(closingId, "b")]);
  const [g, ...rest] = await groupsOf(closingId);
  assert.equal(rest.length, 0);
  assert.equal(g.status, "manual");
  assert.equal(g.reference, inq.protocol);
  assert.deepEqual(g.participants.map((p: any) => [p.role, p.phone]), [["cliente", "47998887766"], ["assessor", "47999112233"]]);
});

test("link colado marca como criado e a mensagem não expõe dado interno", async () => {
  const { closingId } = await liquidated();
  const [g] = await groupsOf(closingId);
  await assert.rejects(caller(staff).groups.setLink({ id: g.id, inviteLink: "https://golpe.example/x" }));
  await caller(staff).groups.setLink({ id: g.id, inviteLink: LINK });
  await caller(staff).groups.setLink({ id: g.id, inviteLink: LINK });
  const row = (await caller(staff).groups.list()).rows.find((x: any) => x.id === g.id);
  assert.equal(row.status, "criado");
  assert.ok(row.participants.every((p: any) => p.emailedAt));
  const mails = (await M.db.select().from(M.s.mailLog)).filter((m: any) => m.subject.includes(g.reference) && m.subject.startsWith("Grupo"));
  assert.equal(mails.length, 2, "um e-mail por pessoa, mesmo colando o link duas vezes");
  assert.doesNotMatch(JSON.stringify([row.messages, row.subject]), /margem|comiss|custo|taxa|R\$|Sigilosa/i);
});

test("cliente e assessor não acessam a tela de grupos", async () => {
  for (const u of [clientUser, advisor]) await assert.rejects(caller(u).groups.list(), /restrito/);
});

test("outro produto não gera grupo e estorno cancela o pendente", async () => {
  const seguro = await caller(staff).admin.addClosing({ product: "Seguro", clientName: "Outro", gross: 100 });
  assert.equal((await groupsOf(seguro.closing.id)).length, 0);
  const fx = await caller(staff).admin.addClosing({ product: "Câmbio", clientName: "Manual Sem Telefone", gross: 100 });
  assert.equal((await groupsOf(fx.closing.id))[0].participants[0].phone, null);
  await caller(master).admin.reverseClosing({ id: fx.closing.id, reason: "teste de estorno" });
  assert.equal((await groupsOf(fx.closing.id))[0].status, "cancelado");
});

test("API oficial: cria, busca o link depois e cai para manual quando recusa", async () => {
  const real = globalThis.fetch;
  Object.assign(M.env, { whatsappGroups: true, whatsappToken: "t", whatsappPhoneId: "1" });
  const made: string[] = []; let refuse = false;
  globalThis.fetch = (async (url: any, init?: any) => {
    const u = String(url);
    if (refuse) return new Response(JSON.stringify({ error: { message: "conta sem OBA" } }), { status: 403 });
    if (init?.method === "POST") { made.push(JSON.parse(init.body).subject); return new Response("{}"); }
    if (u.endsWith("/invite_link")) return new Response(JSON.stringify({ invite_link: LINK }));
    return new Response(JSON.stringify({ data: { groups: made.map((subject, i) => ({ id: `g${i}`, subject })) } }));
  }) as any;
  try {
    await M.db.insert(M.s.appSettings).values({ key: "whatsapp_groups", value: { enabled: true, auto: true } });
    const a = await liquidated();
    assert.equal((await groupsOf(a.closingId))[0].status, "criando");
    await M.groups.pollGroups();
    const [done] = await groupsOf(a.closingId);
    assert.equal(done.status, "criado"); assert.equal(done.inviteLink, LINK); assert.equal(made.length, 1);
    refuse = true;
    const b = await liquidated();
    const [g] = await groupsOf(b.closingId);
    assert.equal(g.status, "manual"); assert.match(g.note, /OBA/);
  } finally { globalThis.fetch = real; M.env.whatsappGroups = false; }
});

test("configuração: só o Master, token cifrado e nunca devolvido, só liga depois do teste", async () => {
  const token = "EAAtoken-de-teste-ficticio-1234567890";
  await assert.rejects(caller(staff).groups.config(), /Master/);
  await assert.rejects(caller(master).groups.saveCredentials({ phoneId: "../me", token }));
  await caller(master).groups.saveCredentials({ phoneId: "123456789", token });
  const cfg = await caller(master).groups.config();
  assert.ok(!JSON.stringify(cfg).includes(token));
  assert.equal(cfg.tokenEnd, "7890"); assert.equal(cfg.ready, false);
  assert.ok(!JSON.stringify(await M.db.select().from(M.s.appSettings)).includes(token), "gravado cifrado");
  await assert.rejects(caller(master).groups.activate({ enabled: true, auto: false }), /Teste/);

  const real = globalThis.fetch; const made: string[] = []; let oba = false;
  globalThis.fetch = (async (url: any, init?: any) => {
    const u = String(url);
    if (init?.method === "POST") { made.push(JSON.parse(init.body).subject); return new Response("{}"); }
    if (u.includes("/groups")) return oba ? new Response(JSON.stringify({ data: { groups: [] } })) : new Response(JSON.stringify({ error: { code: 131215, message: "not eligible" } }), { status: 400 });
    return new Response(JSON.stringify({ display_phone_number: "+55 47 90000-0000", verified_name: "Teste", official_business_account: { oba_status: "NOT_STARTED" } }));
  }) as any;
  try {
    const bad = await caller(master).groups.testConnection();
    assert.equal(bad.ok, false); assert.match(bad.steps.at(-1).detail, /Oficial.*NOT_STARTED/);
    oba = true;
    assert.equal((await caller(master).groups.testConnection()).ok, true);
    await caller(master).groups.activate({ enabled: true, auto: false });
    const a = await liquidated();
    const [g] = await groupsOf(a.closingId);
    assert.equal(g.status, "manual"); assert.equal(made.length, 0, "sem o clique nada é pedido à Meta");
    await Promise.all([caller(staff).groups.confirm({ id: g.id }), caller(staff).groups.confirm({ id: g.id })]);
    assert.equal(made.length, 1, "dois cliques, um pedido");
    assert.equal((await groupsOf(a.closingId))[0].status, "criando");
    await caller(master).groups.activate({ enabled: true, auto: true });
    await liquidated();
    assert.equal(made.length, 2, "automático cria sem clique");
  } finally { globalThis.fetch = real; await caller(master).groups.removeCredentials(); }
});
