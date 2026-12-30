/** Integração de cotação por API. A instituição é simulada (fetch falso); taxas e valores são dados de teste. */
import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "prophub-api-"));
process.env.PGLITE_PATH = path.join(dir, "db");
process.env.JWT_SECRET ??= "test-secret-test-secret-1234567890";
process.env.FX_REF_OVERRIDE = "USD=5.40";
delete process.env.DATABASE_URL; delete process.env.RESEND_API_KEY;

const SECRET = "segredo-de-teste-com-32-caracteres!!";
const URL_OK = "https://api.instituicao-teste.com.br/cotacao";
let M: any, master: any, staff: any, clientUser: any, clientId: number, bank: number;
const caller = (user: any) => M.router.appRouter.createCaller({ req: { ip: "127.0.0.1", headers: {}, cookies: {} } as any, res: {} as any, user });

/** O que a instituição simulada faz na próxima chamada. */
let mode: "ok" | "formato" | "timeout" | "assinatura" | "rede" | "rede-uma-vez" | "margem" | "vencida" = "ok";
let seen: { headers: Record<string, string>; body: any }[] = [];
globalThis.fetch = (async (url: any, init: any) => {
  if (!String(url).startsWith("https://api.instituicao-teste.com.br")) throw new TypeError("sem rede no teste");
  const headers = init.headers as Record<string, string>, body = JSON.parse(init.body);
  seen.push({ headers, body });
  if (mode === "rede") throw new TypeError("fetch failed");
  if (mode === "rede-uma-vez") { mode = "ok"; throw new TypeError("fetch failed"); }
  if (mode === "timeout") return new Promise((_, reject) => { const hold = setTimeout(() => {}, 30_000); init.signal.addEventListener("abort", () => { clearTimeout(hold); reject(init.signal.reason); }); });
  assert.equal(headers["X-Hub-Signature"], M.http.sign(SECRET, headers["X-Hub-Timestamp"], headers["X-Hub-Nonce"], init.body), "pedido assinado");
  const rate = 5.5, iof = 10, fees = 20;
  const data: any = { protocol: body.protocol, currency: body.currency, rate, iof, fees, netAmount: Math.round((body.amount * rate + iof + fees) * 100) / 100, settlementDays: 1, validUntil: new Date(Date.now() + (mode === "vencida" ? -1000 : 600_000)).toISOString() };
  if (mode === "formato") data.extra = "campo fora do contrato";
  if (mode === "margem") data.costRate = 5.9;
  const text = JSON.stringify(data), ts = String(Math.floor(Date.now() / 1000));
  const sig = M.http.sign(mode === "assinatura" ? "outro-segredo-outro-segredo-outro-seg" : SECRET, ts, headers["X-Hub-Nonce"], text);
  return new Response(text, { status: 200, headers: { "x-hub-timestamp": ts, "x-hub-signature": sig } });
}) as any;

const partner = async (id = bank) => (await M.db.select().from(M.s.partners)).find((p: any) => p.id === id);
const callsOf = async (id = bank) => (await M.db.select().from(M.s.partnerApiCalls)).filter((c: any) => c.partnerId === id);
let amount = 1000; // valor diferente a cada consulta, para o pedido à equipe não ser tratado como repetido
const consult = async () => {
  const r: any = await caller(clientUser).hub.createFxInquiry({ profile: "PJ", clientId, direction: "saida", currency: "USD", amountForeign: ++amount, purpose: "Pagamento de importação", consent: true, shareWithClient: true });
  assert.equal(r.noOffers, false, "o cliente não fica travado");
  return (await M.db.select().from(M.s.inquiries)).find((i: any) => i.id === r.id);
};

before(async () => {
  const dbm = await import("../db"); await dbm.initDb();
  const s = await import("../schema");
  M = { db: dbm.db, s, router: await import("../_core/router"), http: await import("../_core/hub/partnerHttp"), admin: await import("../_core/hub/connectorsAdmin") };
  const mk = async (email: string, role: string) => (await M.db.insert(s.users).values({ email, name: email.split("@")[0], passwordHash: "x", role, approved: true, emailVerifiedAt: new Date() }).returning())[0];
  master = await mk("master@api.local", "master"); staff = await mk("ana@api.local", "analista"); clientUser = await mk("cli@api.local", "cliente");
  clientId = (await M.db.insert(s.hubClients).values({ name: "Cliente Sigiloso", email: clientUser.email, userId: clientUser.id }).returning())[0].id;
  await M.db.insert(s.fxTaxRates).values({ purpose: "Pagamento de importação", direction: "saida", iofPct: "3.5", irPct: 0, active: true, updatedBy: "teste" } as any);
});
beforeEach(() => { mode = "ok"; seen = []; M.http.resetBreaker(bank); });

test("nova instituição: nasce inativa e só ativa depois de salvar, testar e estar em produção", async () => {
  bank = (await caller(master).hub.savePartner({ name: "Banco API", kind: "banco", roles: ["instituicao"], connectorMode: "manual", active: false, cambio: { spreadPct: 0, feeBrl: 0, feeForeign: 0, settlementDays: 1, validityMinutes: 15 } })).id;
  await caller(master).connectors.setMode({ id: bank, mode: "http" });
  await assert.rejects(caller(master).connectors.setActive({ id: bank, active: true }), /endereço e o segredo/);
  await caller(master).connectors.saveApi({ id: bank, url: URL_OK, environment: "homologacao", timeoutMs: 1000, secret: SECRET });
  await caller(master).connectors.test({ id: bank });
  await assert.rejects(caller(master).connectors.setActive({ id: bank, active: true }), /produção/);
  await caller(master).connectors.saveApi({ id: bank, url: URL_OK, environment: "producao", timeoutMs: 1000 });
  await assert.rejects(caller(master).connectors.setActive({ id: bank, active: true }), /teste de conexão/);
  const t = await caller(master).connectors.test({ id: bank });
  assert.equal(t.ok, true, t.detail);
  assert.equal(seen.at(-1)!.body.test, true);
  await caller(master).connectors.setActive({ id: bank, active: true });
  assert.equal((await partner()).active, true);
});

test("credenciais ficam cifradas, não voltam para a tela e só o Master mexe", async () => {
  assert.ok(!JSON.stringify((await partner()).config).includes(SECRET));
  const d = await caller(master).connectors.detail({ id: bank });
  assert.ok(!JSON.stringify(d).includes(SECRET)); assert.equal(d.http.secretEnd, SECRET.slice(-4));
  assert.ok(!JSON.stringify(await caller(staff).hub.partnersList()).includes("secretEnc"));
  await assert.rejects(caller(staff).connectors.detail({ id: bank }), /Master/);
  await assert.rejects(caller(staff).connectors.saveApi({ id: bank, url: URL_OK, environment: "producao", timeoutMs: 1000, secret: SECRET }), /Master/);
  await assert.rejects(caller(staff).hub.savePartner({ id: bank, name: "Banco API", kind: "banco", roles: ["instituicao"], connectorMode: "manual", active: false, cambio: { spreadPct: 1, feeBrl: 0, feeForeign: 0, settlementDays: 1, validityMinutes: 15 } }), /Master/);
});

test("endereço sem HTTPS ou interno é recusado", async () => {
  for (const url of ["http://api.instituicao-teste.com.br/c", "https://localhost/c", "https://127.0.0.1/c", "https://[::1]/c", "https://servico.internal/c", "https://u:p@api.instituicao-teste.com.br/c"])
    await assert.rejects(caller(master).connectors.saveApi({ id: bank, url, environment: "producao", timeoutMs: 1000 }), url);
});

test("resposta válida vira proposta, com pedido assinado, nonce novo e sem dado do cliente", async () => {
  const inq = await consult(); await consult();
  const [a, b] = seen;
  assert.notEqual(a.headers["X-Hub-Nonce"], b.headers["X-Hub-Nonce"]);
  assert.ok(!JSON.stringify(a.body).includes("Sigiloso"));
  const offers = (await M.db.select().from(M.s.offers)).filter((o: any) => o.inquiryId === inq.id);
  assert.equal(offers[0].kind, "proposta");
  const log = JSON.stringify(await callsOf());
  assert.ok(!log.includes(SECRET) && !log.includes("Sigiloso"));
});

for (const [name, m, outcome] of [
  ["resposta inválida", "formato", "formato"], ["assinatura errada", "assinatura", "assinatura"], ["cotação vencida", "vencida", "vencida"],
  ["timeout", "timeout", "timeout"], ["falha de rede", "rede", "rede"], ["margem negativa", "margem", "margem"],
] as const) {
  test(`${name}: recusa, registra e passa para a equipe sem travar o cliente`, async () => {
    mode = m;
    const inq = await consult();
    assert.equal(inq.requestMode, "manual");
    const last = (await callsOf()).at(-1);
    assert.equal(last.outcome, outcome);
    assert.equal(last.protocol, inq.protocol);
    assert.equal(last.attempts, m === "rede" ? 2 : 1, "retentativa só em falha de rede");
  });
}

test("uma falha de rede isolada é repetida e dá certo", async () => {
  mode = "rede-uma-vez";
  const inq = await consult();
  assert.equal(inq.requestMode, "auto");
  assert.equal((await callsOf()).at(-1).attempts, 2);
});

test("três falhas seguidas pausam as chamadas e o cliente continua atendido", async () => {
  mode = "formato";
  for (let i = 0; i < 3; i++) await consult();
  const n = seen.length;
  const inq = await consult();
  assert.equal(seen.length, n, "disjuntor aberto não chama a instituição");
  assert.equal(inq.requestMode, "manual");
  assert.equal((await callsOf()).at(-1).outcome, "circuito");
  const h = (await caller(staff).connectors.health()).find((x: any) => x.id === bank)!;
  assert.equal(h.breaker.open, true); assert.ok(h.lastOkAt && h.lastError && h.successPct != null);
});

test("margem negativa só passa com liberação do Master, e o custo não vai ao cliente", async () => {
  await assert.rejects(caller(staff).connectors.releaseMargin({ id: bank, days: 1, reason: "campanha de teste" }), /Master/);
  await caller(master).connectors.releaseMargin({ id: bank, days: 1, reason: "campanha de teste" });
  mode = "margem";
  const inq = await consult();
  assert.equal(inq.requestMode, "auto");
  const [offer] = (await M.db.select().from(M.s.offers)).filter((o: any) => o.inquiryId === inq.id);
  await caller(clientUser).hub.requestFormal({ inquiryId: inq.id, offerId: offer.id });
  const view = await caller(clientUser).hub.inquiry({ id: inq.id });
  assert.ok(!JSON.stringify(view).includes("costRate"));
  const [v] = (await M.db.select().from(M.s.proposalVersions)).filter((x: any) => x.inquiryId === inq.id);
  assert.equal(Number(v.costRate), 5.9);
  assert.ok((await M.db.select().from(M.s.auditLog)).some((a: any) => a.action === "partner.margin.release"));
});

test("trocar a credencial desativa até testar de novo", async () => {
  await caller(master).connectors.saveApi({ id: bank, url: URL_OK, environment: "producao", timeoutMs: 1000, secret: SECRET + "x" });
  const p = await partner();
  assert.equal(p.active, false); assert.equal(p.config.http.lastTest, null);
});

test("segredo antigo em texto puro é cifrado na inicialização", async () => {
  const [old] = await M.db.insert(M.s.partners).values({ name: "Antigo", kind: "banco", roles: ["instituicao"], products: ["cambio"], connectorMode: "http", active: true, config: { http: { url: URL_OK, secret: SECRET } } }).returning();
  assert.equal(await M.admin.sealLegacySecrets(), 1);
  assert.equal(await M.admin.sealLegacySecrets(), 0);
  const p = await partner(old.id);
  assert.ok(!JSON.stringify(p.config).includes(SECRET)); assert.equal(p.active, false);
});

test("IOF informado em reais é preservado em operação grande", async () => {
  const p = (await M.db.insert(M.s.partners).values({ name: "Banco Grande", kind: "banco", roles: ["instituicao"], products: ["cambio"], connectorMode: "manual", active: false, config: {} }).returning())[0];
  const { runConnector } = await import("../_core/hub/connectors");
  const { seal } = await import("../_core/hub/secrets");
  const res: any = await runConnector({ ...p, connectorMode: "http", config: { http: { url: URL_OK, environment: "producao", secretEnc: seal(SECRET, M.http.SECRET_CTX), timeoutMs: 1000 } } } as any, { request: { direction: "saida", currency: "USD", amountForeign: 3_000_000 }, ref: { buy: 5.4, sell: 5.4, source: "teste" }, protocol: "CB-GRANDE", tax: null });
  assert.equal(res.quote.iof, 10); assert.equal(res.quote.finalCost, 3_000_000 * 5.5 + 10 + 20);
});
