/** Isolamento entre clientes e entre perfis: tentativas cruzadas precisam ser recusadas pelo servidor. Banco isolado. */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "prophub-iso-"));
process.env.PGLITE_PATH = path.join(dir, "db"); process.env.JWT_SECRET ??= "test-secret-test-secret-1234567890";
delete process.env.DATABASE_URL; delete process.env.RESEND_API_KEY;

test("cliente não alcança dados de outro cliente; assessor e cliente não alcançam o painel", async () => {
  const dbm: any = await import("../db"); await dbm.initDb(); const db = dbm.db;
  const s: any = await import("../schema"); const r: any = await import("../_core/router");
  const mk = async (e: string, role = "cliente") => (await db.insert(s.users).values({ email: e, name: e, passwordHash: "x", role, approved: true, emailVerifiedAt: new Date() }).returning())[0];
  const A = await mk("a@iso.local"), B = await mk("b@iso.local"), AS = await mk("as@iso.local", "assessor");
  const req = { ip: "1.1.1.1", headers: {} } as any; const c = (u: any) => r.appRouter.createCaller({ req, res: { cookie() {} } as any, user: u });
  await db.insert(s.demands).values({ protocol: "PP-ISO-1", userId: A.id, profile: "PF", services: ["cambio"], payload: {}, contactName: "A", contactEmail: "a@iso.local" });
  const ca = (await c(A).hub.overview()).clients[0];
  const [alert] = await db.insert(s.alertRules).values({ clientId: ca.id, createdBy: A.id, kind: "fx_target_cost", params: { currency: "USD", direction: "saida", amountForeign: 1, targetEffectiveRate: 1 }, channels: ["app"] }).returning();
  const denied = async (label: string, f: () => Promise<any>) => {
    await assert.rejects(f(), (e: any) => ["NOT_FOUND", "FORBIDDEN"].includes(e.code), label);
  };
  assert.ok(await c(A).portal.demand({ protocol: "PP-ISO-1" }), "A vê a própria demanda");
  assert.equal((await c(B).portal.myDemands()).length, 0, "B não lista a demanda de A");
  await denied("B lê demanda de A", () => c(B).portal.demand({ protocol: "PP-ISO-1" }));
  await denied("B cria consulta no cliente de A", () => c(B).hub.createFxInquiry({ clientId: ca.id, direction: "saida", currency: "USD", amountForeign: 100, consent: true, shareWithClient: true }));
  await denied("B lê alertas do cliente de A", () => c(B).hub.alerts({ clientId: ca.id }));
  await denied("B cria alerta no cliente de A", () => c(B).hub.createAlert({ clientId: ca.id, currency: "USD", direction: "saida", amountForeign: 100, targetEffectiveRate: 1, purpose: "Pagamento de importação", channels: ["app"], notifyClient: true, notifyAdvisor: false }));
  await denied("B altera alerta de A", () => c(B).hub.updateAlert({ id: alert.id, purpose: "Pagamento de importação", targetEffectiveRate: 1 }));
  await denied("B apaga alerta de A", () => c(B).hub.deleteAlert({ id: alert.id }));
  await denied("assessor sem vínculo altera cliente de A", () => c(AS).hub.setPreferences({ clientId: ca.id, prefs: {} }));
  await denied("cliente cria cliente", () => c(A).hub.createClient({ type: "PF", name: "Zé", email: "ze@x.com" }));
  await denied("cliente abre o painel", () => c(A).admin.dashboard());
  await denied("assessor lista usuários", () => c(AS).admin.users());
  await denied("cliente estorna fechamento", () => c(A).admin.reverseClosing({ id: 1, reason: "tentativa" }));
});
