/** Interruptor das camadas no servidor (valor inicial em FEATURE_CAMADAS, depois o que o Master salvou): desligada recusa e ignora tudo que é novo; ligada aceita. Dados de teste. */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "prophub-camadas-"));
process.env.PGLITE_PATH = path.join(dir, "db"); process.env.JWT_SECRET ??= "test-secret-test-secret-1234567890"; process.env.FX_REF_OVERRIDE = "USD=5.30";
delete process.env.DATABASE_URL; delete process.env.RESEND_API_KEY;
const saved = process.env.FEATURE_CAMADAS; const flag = (v?: string) => { if (v == null) delete process.env.FEATURE_CAMADAS; else process.env.FEATURE_CAMADAS = v; };
let M: any; let cli: any; let staff: any; let eq: any; let clientId: number;
const call = (u: any) => M.appRouter.createCaller({ req: { ip: "127.0.0.1", headers: {} } as any, res: { cookie() {} } as any, user: u });
const demand = (profile: string, services: string[], details = {}) => call(null).public.createDemand({ profile, services, details, document: profile === "PJ" ? "11.222.333/0001-81" : "529.982.247-25", contactName: "Teste Camadas", contactEmail: "teste@gmail.com", contactPhone: "51999990000" });
const wait = () => new Promise((r) => setTimeout(r, 400));

before(async () => {
  const d: any = await import("../db"); await d.initDb(); const s: any = await import("../schema"); const r: any = await import("../_core/router"); eq = (await import("drizzle-orm")).eq;
  M = { db: d.db, s, appRouter: r.appRouter };
  const mk = async (email: string, role: string) => (await M.db.insert(s.users).values({ email, name: email, passwordHash: "x", role, approved: true, emailVerifiedAt: new Date() }).returning())[0];
  cli = await mk("c@camadas.local", "cliente"); staff = await mk("m@camadas.local", "master");
  clientId = (await call(cli).hub.overview()).clients[0].id;
});
after(() => flag(saved));

test("desligada (sem variável, vazia, 0 ou outro valor): configuração e abertura como antes", async () => {
  for (const v of [undefined, "", "0", "true"]) { flag(v); const c = await call(null).public.config(); assert.equal(c.camadas, false); assert.deepEqual(c.consorcioExtras, []); assert.equal(c.services, 8); }
  flag("0");
  for (const k of ["auto_equity", "credito_imobiliario", "credito_pessoal"]) await assert.rejects(demand("PF", [k]), /indisponível/);
  for (const k of ["desconto_duplicatas", "capital_giro", "giro_estoque_imobiliario"]) await assert.rejects(demand("PJ", [k]), /indisponível/);
  assert.ok((await demand("PJ", ["credito", "home_equity"])).protocol);
});

test("desligada: a consulta de câmbio ignora pessoa e dados complementares", async () => {
  flag("0");
  const r = await call(cli).hub.requestManualQuote({ clientId, direction: "saida", currency: "USD", amountForeign: 100, requestKey: "camadas-off-1", profile: "PJ", details: { volume_mensal: "10" } });
  const i = await call(cli).hub.inquiry({ id: r.id });
  assert.equal((i.inquiry.params as any).profile, undefined); assert.equal((i.inquiry.params as any).details, undefined);
});

test("ligada: abre os produtos novos para a pessoa certa e o pedido chega ao Pipeline", async () => {
  flag("1");
  const c = await call(null).public.config(); assert.equal(c.camadas, true); assert.deepEqual(c.consorcioExtras, ["Implementos"]);
  await assert.rejects(demand("PJ", ["auto_equity"]), /indisponível para PJ/); await assert.rejects(demand("PF", ["capital_giro"]), /indisponível para PF/);
  const d = await demand("PJ", ["capital_giro"], { capital_giro: { valor: "150.000,00" } }); await wait();
  const [row] = (await M.db.select().from(M.s.demands)).filter((x: any) => x.protocol === d.protocol);
  assert.equal(Number(row.amount), 150000);
  const pipe = (await M.db.select().from(M.s.crmRecords)).find((x: any) => x.ref === `site:demand:${row.id}`);
  assert.equal(pipe.data.area, "Capital de giro"); assert.match(pipe.data.details, /\(PJ\)/);
  const { pipeItems } = await import("../../shared/layers");
  assert.deepEqual(pipeItems(pipe.data), [{ family: "credito", product: "Capital de giro" }]);
  assert.ok((await demand("PJ", ["home_equity", "credito"])).protocol, "produtos de hoje seguem abertos a PJ");
  // desligar depois não esconde o pedido
  flag("0"); const view = await call(staff).admin.demand({ id: row.id }); assert.ok(view.view.docs.length > 0);
});

test("ligada: câmbio exige a pessoa, guarda só os campos dela e não os expõe nas listas", async () => {
  flag("1");
  const base = { clientId, direction: "saida" as const, currency: "USD" as const, amountForeign: 200 };
  await assert.rejects(call(cli).hub.requestManualQuote({ ...base, requestKey: "camadas-on-0" }), /pessoa física ou jurídica/);
  await assert.rejects(call(cli).hub.createFxInquiry({ ...base, consent: true }), /pessoa física ou jurídica/);
  const r = await call(cli).hub.requestManualQuote({ ...base, requestKey: "camadas-on-1", profile: "PF", details: { residencia_fiscal: "Brasil", volume_mensal: "x", banco: "001" } }); await wait();
  const i = await call(cli).hub.inquiry({ id: r.id });
  assert.equal((i.inquiry.params as any).profile, "PF"); assert.deepEqual((i.inquiry.params as any).details, { residencia_fiscal: "Brasil" });
  for (const l of [(await call(cli).hub.overview()).inquiries, await call(staff).hub.adminInquiries()]) assert.ok(l.every((x: any) => !("details" in x.params)));
  const pipe = (await M.db.select().from(M.s.crmRecords)).find((x: any) => x.ref === `site:inquiry:${r.id}`);
  assert.match(pipe.data.details, /^Pedido de cotação \S+ \(PF\) enviado/);
});

test("pessoa no Pipeline: CPF ou CNPJ do pedido ou do cadastro, sem devolver o documento", async () => {
  flag("1");
  const rec = async (kind: string, name: string, data = {}) => (await M.db.insert(M.s.crmRecords).values({ kind, ref: `t:${kind}:${name}`, name, data: { name, ...data } }).returning())[0].id;
  await rec("client", "Cliente Um", { doc: "00.000.000/0000-00" }); await rec("client", "Cliente Dois", { doc: "000.000.000-00" });
  const a = await rec("pipe", "CLIENTE UM"), b = await rec("pipe", "Cliente Dois"), c = await rec("pipe", "Outro Comércio Ltda");
  const d = await call(null).public.createDemand({ profile: "PJ", services: ["credito"], document: "11222333000181", kyc: { razao_social: "Empresa Nova" }, contactName: "Contato", contactEmail: "teste@gmail.com", contactPhone: "51999990000", companyOrPerson: "Empresa Nova" }); await wait();
  const site = (await M.db.select().from(M.s.crmRecords)).find((x: any) => x.ref === `site:demand:${d.id}`);
  const pf = await demand("PF", ["cambio"]); await wait();
  const semDoc = (await M.db.select().from(M.s.crmRecords)).find((x: any) => x.ref === `site:demand:${pf.id}`);
  const q = await call(cli).hub.requestManualQuote({ clientId, direction: "entrada", currency: "USD", amountForeign: 333, requestKey: "camadas-pessoa-1", profile: "PJ" }); await wait();
  const consulta = (await M.db.select().from(M.s.crmRecords)).find((x: any) => x.ref === `site:inquiry:${q.id}`);
  const r = await call(staff).crm.pipePeople();
  assert.equal(r[semDoc.id], "PF"); assert.equal(r[consulta.id], "PJ", "sem documento, vale o marcado na consulta");
  assert.equal(r[a], "PJ"); assert.equal(r[b], "PF"); assert.equal(r[c], undefined, "Ltda no nome não classifica"); assert.equal(r[site.id], "PJ");
  assert.ok(Object.values(r).every((v) => v === "PF" || v === "PJ"));
  flag("0"); assert.deepEqual(await call(staff).crm.pipePeople(), {});
});

test("interruptor: só o Master, vale mais que a variável, registra quem e quando", async () => {
  flag("0");
  await assert.rejects(call(cli).admin.layers(), (e: any) => e.code === "FORBIDDEN"); await assert.rejects(call(cli).admin.setLayers({ field: "on", value: true }), (e: any) => e.code === "FORBIDDEN");
  assert.deepEqual(await call(staff).admin.layers(), { settings: { on: false, implementos: true }, history: { on: [], implementos: [] } });
  await call(staff).admin.setLayers({ field: "on", value: true }); await call(staff).admin.setLayers({ field: "on", value: true });
  let c = await call(null).public.config(); assert.equal(c.camadas, true); assert.deepEqual(c.consorcioExtras, ["Implementos"]);
  assert.ok((await demand("PF", ["auto_equity"])).protocol);
  await call(staff).admin.setLayers({ field: "implementos", value: false });
  c = await call(null).public.config(); assert.equal(c.camadas, true); assert.deepEqual(c.consorcioExtras, []);
  let p = await call(staff).admin.layers();
  assert.equal(p.history.on.length, 1, "clique repetido não duplica o registro"); assert.equal(p.history.on[0].by, "m@camadas.local"); assert.ok(Math.abs(Date.now() - Date.parse(p.history.on[0].at)) < 60_000);
  assert.deepEqual(p.history.implementos.map((x: any) => x.on), [false]);
  flag("1"); await call(staff).admin.setLayers({ field: "on", value: false });
  assert.equal((await call(null).public.config()).camadas, false, "o que o Master salvou vale mais que FEATURE_CAMADAS=1");
  await assert.rejects(demand("PF", ["auto_equity"]), /indisponível/);
  p = await call(staff).admin.layers(); assert.deepEqual(p.history.on.map((x: any) => x.on), [false, true]);
  const logs = await M.db.select().from(M.s.auditLog).where(eq(M.s.auditLog.entity, "layers")); assert.equal(logs.length, 3); assert.deepEqual(logs[0].meta, { de: "desligado", para: "ligado" });
});

test("pedido começa pelo CPF ou CNPJ: obrigatório e coerente só com as camadas ligadas", async () => {
  await call(staff).admin.setLayers({ field: "on", value: true });
  const base = { services: ["cambio"], contactName: "Teste Doc", contactEmail: "teste@gmail.com", contactPhone: "51999990000" };
  const send = (x: any) => call(null).public.createDemand({ ...base, ...x }); const row = async (id: number) => (await M.db.select().from(M.s.demands).where(eq(M.s.demands.id, id)))[0];
  await assert.rejects(send({ profile: "PF" }), /Informe o CPF ou o CNPJ/); await assert.rejects(send({ profile: "PF", document: "52998224724" }), /não confere/);
  await assert.rejects(send({ profile: "PJ", document: "52998224725" }), /é um CPF/); await assert.rejects(send({ profile: "PF", document: "11222333000181" }), /é um CNPJ/);
  const pf = await row((await send({ profile: "PF", document: "52998224725" })).id); assert.equal(pf.payload.document, "529.982.247-25");
  const pj = await row((await send({ profile: "PJ", document: "12ABC34501DE35", services: ["credito"], kyc: { razao_social: "X" } })).id); assert.equal(pj.payload.kyc.cnpj, "12.ABC.345/01DE-35");
  await wait(); const cards = await M.db.select().from(M.s.crmRecords); const people = await call(staff).crm.pipePeople();
  for (const [d, p] of [[pf, "PF"], [pj, "PJ"]] as const) assert.equal(people[cards.find((x: any) => x.ref === `site:demand:${d.id}`).id], p);
  const pub = await call(null).public.track({ protocol: pf.protocol, email: "teste@gmail.com" }); assert.ok(!JSON.stringify(pub).includes("529.982"), "o acompanhamento público não mostra o documento");
  await call(staff).admin.setLayers({ field: "on", value: false });
  const off = await row((await send({ profile: "PF" })).id); assert.ok(!("document" in off.payload)); assert.ok(!("document" in (await row((await send({ profile: "PF", document: "52998224725" })).id)).payload), "desligada, o campo é ignorado");
});
