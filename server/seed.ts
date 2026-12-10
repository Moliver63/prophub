import { db } from "./db";
import { demands, indicators, users, closings, partners, hubClients } from "./schema";
import { hashPassword } from "./_core/auth";
import { ensureChecklistRows, newProtocol, registerClosing } from "./_core/services";

/** Dados 100% fictícios para demonstração. Nunca importe dados reais de clientes aqui. */
export async function seedDemo() {
  const [has] = await db.select({ id: demands.id }).from(demands).limit(1);
  if (has) return;
  const [u] = await db.insert(users).values({ email: "indicador@demo.local", name: "Indicador Demo", role: "indicador", passwordHash: hashPassword("demo-demo-123"), emailVerifiedAt: new Date() }).returning();
  const [ind] = await db.insert(indicators).values({ userId: u.id, legalName: "Consultoria Exemplo Ltda", document: "00.000.000/0001-00", pixKey: "pix@exemplo.local", code: "DEMO0001", commissionPct: "30", status: "ativo" }).returning();
  const sample = [
    { n: "Metalúrgica Alfa Ltda", p: "PJ", s: ["credito", "fidc"], st: "analise", v: "4500000", i: ind.id },
    { n: "Agro Beta S.A.", p: "PJ", s: ["cambio"], st: "negociacao", v: "1200000", i: null },
    { n: "Comercial Gama Ltda", p: "PJ", s: ["home_equity"], st: "documentos", v: "3000000", i: ind.id },
    { n: "Maria Exemplo", p: "PF", s: ["consorcio"], st: "novo", v: "450000", i: null },
    { n: "Delta Importadora Ltda", p: "PJ", s: ["cambio", "seguros"], st: "encaminhado", v: "800000", i: null },
    { n: "João Exemplo", p: "PF", s: ["credito"], st: "fechado", v: "200000", i: ind.id },
  ];
  for (const x of sample) {
    const [d] = await db.insert(demands).values({ protocol: newProtocol(), profile: x.p, services: x.s, payload: { details: {}, kyc: {}, fidc: {}, notes: "" }, stage: x.st, contactName: x.n, contactEmail: `contato@${x.n.split(" ")[0].toLowerCase()}.demo`, companyOrPerson: x.n, amount: x.v, indicatorId: x.i }).returning();
    await ensureChecklistRows(d.id, x.p as any, x.s as any);
  }
  const [fechada] = await db.select().from(demands).where((await import("drizzle-orm")).eq(demands.stage, "fechado")).limit(1);
  await registerClosing({ demandId: fechada.id, product: "Corban", bank: "Banco Exemplo", originator: "Equipe", clientName: "João Exemplo", gross: "12000", taxes: "1200", expenses: "300" });
  await registerClosing({ product: "Câmbio", bank: "TRAVELEX", originator: "Equipe", clientName: "Agro Beta S.A.", currency: "USD", quantity: "250000", closingRate: "5.1", coverRate: "5.08", totalBrl: "1275000", gross: "4800", taxes: "480", expenses: "0" });
  void closings;
}

/** Parceiros e clientes FICTÍCIOS para demonstração do fluxo de câmbio. Condições não correspondem a nenhuma instituição real. */
export async function seedHubDemo() {
  const [has] = await db.select({ id: partners.id }).from(partners).limit(1);
  if (has) return;
  const base = { products: ["cambio"] as string[], demo: true };
  await db.insert(partners).values([
    { ...base, name: "Corretora Alfa (demo)", kind: "corretora_cambio", connectorMode: "parametrizado", config: { cambio: { spreadPct: 0.55, feeBrl: 0, feeForeign: 15, iofPct: 0.38, irPct: 0, settlementDays: 1, validityMinutes: 20, cutoff: "15:30" } } },
    { ...base, name: "Banco Beta (demo)", kind: "banco", connectorMode: "parametrizado", config: { cambio: { spreadPct: 1.2, feeBrl: 0, feeForeign: 0, iofPct: 0.38, irPct: 0, settlementDays: 0, validityMinutes: 10 } } },
    { ...base, name: "Corretora Gama (demo, proposta manual)", kind: "corretora_cambio", connectorMode: "manual", config: { cambio: { spreadPct: 0.4, settlementDays: 1, validityMinutes: 60 } } },
  ]);
  await db.insert(users).values([
    { email: "assessor@demo.local", name: "Assessora Demo", role: "assessor", passwordHash: hashPassword("demo-demo-123"), emailVerifiedAt: new Date() },
    { email: "cliente@demo.local", name: "Cliente Demo", role: "cliente", passwordHash: hashPassword("demo-demo-123"), emailVerifiedAt: new Date() },
  ]).onConflictDoNothing();
  const [adv] = await db.select().from(users).where((await import("drizzle-orm")).eq(users.email, "assessor@demo.local")).limit(1);
  const [cli] = await db.select().from(users).where((await import("drizzle-orm")).eq(users.email, "cliente@demo.local")).limit(1);
  await db.insert(hubClients).values({ userId: cli.id, advisorId: adv.id, type: "PJ", name: "Importadora Exemplo Ltda", email: "cliente@demo.local", phone: "47999990000", preferences: { priority: "custo" } });
}
