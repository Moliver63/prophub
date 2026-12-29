/** Conexão de cada instituição, configurada pela tela (Master). Teste, ativação, liberação de margem e saúde das chamadas. */
import crypto from "node:crypto";
import { and, desc, eq, gte, sql } from "drizzle-orm";
import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { db } from "../../db";
import { partners, partnerApiCalls } from "../../schema";
import { router, masterProcedure, staffProcedure, audit } from "../trpc";
import { getQuote, getPtaxD2, ptaxSide } from "../integrations/ptax";
import { priceFx, type PartnerPricing } from "../../../shared/fx";
import { pricingWith } from "./connectors";
import { defaultSpreadPct } from "./calcbase";
import { listTaxRates } from "./taxes";
import { isHouse } from "./manual";
import { seal } from "./secrets";
import { callPartner, publicHttp, urlError, breakerState, resetBreaker, SECRET_CTX, DEFAULT_TIMEOUT_MS, type HttpCfg } from "./partnerHttp";

const fail = (message: string): never => { throw new TRPCError({ code: "BAD_REQUEST", message }); };
type Partner = typeof partners.$inferSelect;
const httpOf = (p: Partner) => ((p.config as any).http ?? {}) as HttpCfg;

async function institution(id: number) {
  const [p] = await db.select().from(partners).where(eq(partners.id, id)).limit(1);
  if (!p || isHouse(p) || !(p.roles ?? []).includes("instituicao")) return fail("Instituição não encontrada.");
  return p;
}
const saveHttp = (p: Partner, http: HttpCfg | undefined, extra: Partial<Partner> = {}) =>
  db.update(partners).set({ ...extra, config: { ...(p.config as any), http } }).where(eq(partners.id, p.id));

/** Por que a instituição ainda não pode ser ativada. null = pode. */
export function activationBlock(p: Pick<Partner, "connectorMode" | "config">): string | null {
  const cfg = (p.config as any) ?? {};
  if (p.connectorMode === "parametrizado" && cfg.cambio?.spreadPct == null) return "Salve as condições (spread) antes de ativar.";
  if (p.connectorMode !== "http") return null;
  const h = (cfg.http ?? {}) as HttpCfg;
  if (!h.url || !h.secretEnc) return "Salve o endereço e o segredo antes de ativar.";
  if (h.environment !== "producao") return "Só o ambiente de produção pode ser ativado para clientes.";
  if (!h.lastTest?.ok) return "Faça um teste de conexão com sucesso antes de ativar.";
  return null;
}

/** Cifra segredos gravados em texto puro por versões anteriores. Idempotente, roda na inicialização. */
export async function sealLegacySecrets() {
  const rows = await db.select().from(partners).where(sql`${partners.config}->'http'->>'secret' is not null`);
  for (const p of rows) {
    const { secret, ...rest } = httpOf(p) as HttpCfg & { secret?: string };
    await saveHttp(p, { ...rest, environment: rest.environment ?? "homologacao", secretEnc: seal(secret!, SECRET_CTX), secretEnd: secret!.slice(-4), lastTest: null }, { active: false });
    await audit("sistema", "partner.api.seal", "partner", p.id);
  }
  return rows.length;
}

export const connectorsRouter = router({
  detail: masterProcedure.input(z.object({ id: z.number() })).query(async ({ input }) => {
    const p = await institution(input.id);
    return { id: p.id, name: p.name, mode: p.connectorMode, active: p.active, http: publicHttp(httpOf(p)), block: activationBlock(p), breaker: breakerState(p.id) };
  }),

  setMode: masterProcedure.input(z.object({ id: z.number(), mode: z.enum(["manual", "parametrizado", "http"]) })).mutation(async ({ input, ctx }) => {
    const p = await institution(input.id);
    if (p.connectorMode === input.mode) return { ok: true };
    // trocar de modo sempre desativa: a nova forma de cotar precisa ser conferida antes
    await db.update(partners).set({ connectorMode: input.mode, active: false }).where(eq(partners.id, p.id));
    await audit(ctx.user.email, "partner.mode", "partner", p.id, { before: p.connectorMode, after: input.mode });
    return { ok: true };
  }),

  saveApi: masterProcedure.input(z.object({
    id: z.number(), url: z.string().trim().max(300), environment: z.enum(["homologacao", "producao"]), timeoutMs: z.number().int().min(1000).max(10000).default(DEFAULT_TIMEOUT_MS),
    secret: z.string().trim().min(32, "O segredo precisa ter ao menos 32 caracteres.").max(200).optional(), apiKey: z.string().trim().min(8).max(500).optional(), clearApiKey: z.boolean().optional(),
  })).mutation(async ({ input, ctx }) => {
    const p = await institution(input.id);
    const bad = urlError(input.url); if (bad) return fail(bad);
    const old = httpOf(p);
    if (!old.secretEnc && !input.secret) return fail("Informe o segredo de assinatura.");
    const next: HttpCfg = {
      ...old, url: input.url, environment: input.environment, timeoutMs: input.timeoutMs,
      ...(input.secret ? { secretEnc: seal(input.secret, SECRET_CTX), secretEnd: input.secret.slice(-4) } : {}),
      ...(input.apiKey ? { apiKeyEnc: seal(input.apiKey, SECRET_CTX), apiKeyEnd: input.apiKey.slice(-4) } : input.clearApiKey ? { apiKeyEnc: undefined, apiKeyEnd: undefined } : {}),
    };
    const changed = next.url !== old.url || next.environment !== old.environment || !!input.secret || !!input.apiKey || !!input.clearApiKey;
    if (changed) { next.lastTest = null; next.marginRelease = null; resetBreaker(p.id); }
    await saveHttp(p, next, changed && p.connectorMode === "http" ? { active: false } : {});
    await audit(ctx.user.email, "partner.api.save", "partner", p.id, { url: next.url, environment: next.environment, timeoutMs: next.timeoutMs, secretChanged: !!input.secret, apiKeyChanged: !!input.apiKey || !!input.clearApiKey });
    return { ok: true, deactivated: changed && p.active };
  }),

  removeApi: masterProcedure.input(z.object({ id: z.number() })).mutation(async ({ input, ctx }) => {
    const p = await institution(input.id);
    await saveHttp(p, undefined, p.connectorMode === "http" ? { active: false } : {});
    resetBreaker(p.id);
    await audit(ctx.user.email, "partner.api.remove", "partner", p.id);
    return { ok: true };
  }),

  /** Envia um pedido marcado como teste. Valem as mesmas regras de uma cotação real. */
  test: masterProcedure.input(z.object({ id: z.number() })).mutation(async ({ input, ctx }) => {
    const p = await institution(input.id);
    const cfg = httpOf(p);
    const protocol = `TESTE-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
    const r = await callPartner(p.id, cfg, { protocol, direction: "saida", currency: "USD", amount: 1000, purpose: "Teste de conexão", maxSettlementDays: 2, test: true }, "teste");
    const lastTest = { at: new Date().toISOString(), ok: r.ok, detail: r.ok ? `Conexão aprovada. Taxa de teste ${r.data.rate.toFixed(4)}, liquidação D+${r.data.settlementDays}.` : r.error };
    if (r.ok) resetBreaker(p.id);
    await saveHttp(p, { ...cfg, lastTest }, !r.ok && p.connectorMode === "http" ? { active: false } : {});
    await audit(ctx.user.email, "partner.api.test", "partner", p.id, { ok: r.ok, protocol });
    return lastTest;
  }),

  /** Simulação com as condições salvas, para conferir o modo parametrizado antes de ativar. */
  preview: masterProcedure.input(z.object({ id: z.number() })).mutation(async ({ input }) => {
    const p = await institution(input.id);
    const ref = await getQuote("USD").catch(() => null);
    if (!ref || ref.buy == null || ref.sell == null) return { ok: false, detail: "Cotação de referência indisponível agora. Tente mais tarde." };
    const tax = (await listTaxRates()).find((t) => t.active && t.direction === "saida");
    if (!tax) return { ok: false, detail: "Cadastre ao menos uma alíquota em Alíquotas e comissões." };
    try {
      const q = priceFx({ direction: "saida", currency: "USD", amountForeign: 1000 }, { buy: ref.buy, sell: ref.sell }, pricingWith(p as any, await defaultSpreadPct()), { iofPct: Number(tax.iofPct), irPct: tax.irPct as 0 | 15 | 25, irPtaxD2: tax.irPct > 0 ? ptaxSide(await getPtaxD2("USD"), "saida") : null });
      return { ok: true, detail: `Envio de USD 1.000 (${tax.purpose}): taxa ${q.rate.toFixed(4)}, custo total R$ ${q.finalCost.toFixed(2).replace(".", ",")}, D+${q.settlementDays}.` };
    } catch (e: any) { return { ok: false, detail: String(e.message) }; }
  }),

  setActive: masterProcedure.input(z.object({ id: z.number(), active: z.boolean() })).mutation(async ({ input, ctx }) => {
    const p = await institution(input.id);
    const block = input.active ? activationBlock(p) : null;
    if (block) return fail(block);
    await db.update(partners).set({ active: input.active }).where(eq(partners.id, p.id));
    await audit(ctx.user.email, input.active ? "partner.activate" : "partner.deactivate", "partner", p.id, { mode: p.connectorMode });
    return { ok: true };
  }),

  releaseMargin: masterProcedure.input(z.object({ id: z.number(), days: z.number().int().min(1).max(30), reason: z.string().trim().min(10, "Descreva o motivo (10 caracteres ou mais).").max(300) })).mutation(async ({ input, ctx }) => {
    const p = await institution(input.id);
    const at = new Date();
    const marginRelease = { until: new Date(at.getTime() + input.days * 86_400_000).toISOString(), reason: input.reason, by: ctx.user.email, at: at.toISOString() };
    await saveHttp(p, { ...httpOf(p), marginRelease });
    await audit(ctx.user.email, "partner.margin.release", "partner", p.id, marginRelease);
    return { ok: true };
  }),
  revokeMargin: masterProcedure.input(z.object({ id: z.number() })).mutation(async ({ input, ctx }) => {
    const p = await institution(input.id);
    await saveHttp(p, { ...httpOf(p), marginRelease: null });
    await audit(ctx.user.email, "partner.margin.revoke", "partner", p.id);
    return { ok: true };
  }),

  /** Últimos 30 dias por instituição com API. Testes não entram na taxa de sucesso. */
  health: staffProcedure.query(async () => {
    const list = (await db.select().from(partners).orderBy(partners.name)).filter((p) => !isHouse(p) && (p.roles ?? []).includes("instituicao") && p.connectorMode === "http");
    const since = new Date(Date.now() - 30 * 86_400_000);
    return Promise.all(list.map(async (p) => {
      const of = (...w: any[]) => db.select().from(partnerApiCalls).where(and(eq(partnerApiCalls.partnerId, p.id), ...w)).orderBy(desc(partnerApiCalls.id)).limit(1);
      const [[lastOk], [lastError]] = await Promise.all([of(eq(partnerApiCalls.outcome, "ok")), of(sql`${partnerApiCalls.outcome} <> 'ok'`)]);
      const [n] = await db.select({ total: sql<number>`count(*)::int`, ok: sql<number>`count(*) filter (where ${partnerApiCalls.outcome} = 'ok')::int`, ms: sql<number>`coalesce(avg(${partnerApiCalls.durationMs}) filter (where ${partnerApiCalls.outcome} <> 'circuito'), 0)::int` })
        .from(partnerApiCalls).where(and(eq(partnerApiCalls.partnerId, p.id), eq(partnerApiCalls.kind, "cotacao"), gte(partnerApiCalls.createdAt, since)));
      return {
        id: p.id, name: p.name, active: p.active, environment: httpOf(p).environment ?? "homologacao", breaker: breakerState(p.id),
        lastOkAt: lastOk?.createdAt ?? null, lastError: lastError ? { at: lastError.createdAt, outcome: lastError.outcome, error: lastError.error } : null,
        total: n.total, successPct: n.total ? Math.round((n.ok / n.total) * 100) : null, avgMs: n.ms,
      };
    }));
  }),
  calls: staffProcedure.input(z.object({ id: z.number() })).query(({ input }) => db.select().from(partnerApiCalls).where(eq(partnerApiCalls.partnerId, input.id)).orderBy(desc(partnerApiCalls.id)).limit(50)),
});
