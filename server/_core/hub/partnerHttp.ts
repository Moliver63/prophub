/**
 * Chamada de cotação à API de uma instituição (contrato v1, docs/CONTRATO_API_COTACAO.md).
 * Só HTTPS, pedido e resposta assinados com HMAC, timestamp e nonce contra repetição,
 * resposta validada em formato estrito, retentativa apenas em falha de rede e disjuntor por instituição.
 * Nenhum segredo, corpo de mensagem ou dado do cliente vai para o log.
 */
import { bankSharePct } from "./calcbase";
import crypto from "node:crypto";
import { z } from "zod";
import { db } from "../../db";
import { partnerApiCalls } from "../../schema";
import { fxEconomics } from "../../../shared/fxengine";
import { unseal } from "./secrets";

export const SECRET_CTX = "partner-api";
export const CONTRACT_VERSION = "1";
export const DEFAULT_TIMEOUT_MS = 5000;
const CLOCK_SKEW_S = 300;
const MAX_BYTES = 64 * 1024;
const BREAKER_FAILURES = 3;
const BREAKER_OPEN_MS = 2 * 60_000;

export type Environment = "homologacao" | "producao";
export interface HttpCfg {
  url?: string;
  environment?: Environment;
  secretEnc?: string; secretEnd?: string;
  apiKeyEnc?: string; apiKeyEnd?: string;
  timeoutMs?: number;
  lastTest?: { at: string; ok: boolean; detail: string } | null;
  /** liberação do Master para aceitar cotação com margem negativa, com motivo e prazo */
  marginRelease?: { until: string; reason: string; by: string; at: string } | null;
}

/** O que a tela pode ver: nunca o segredo nem a chave. */
export function publicHttp(c: HttpCfg | undefined) {
  return {
    url: c?.url ?? "", environment: c?.environment ?? ("homologacao" as Environment), timeoutMs: c?.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    hasSecret: !!c?.secretEnc, secretEnd: c?.secretEnd ?? null, hasApiKey: !!c?.apiKeyEnc, apiKeyEnd: c?.apiKeyEnd ?? null,
    lastTest: c?.lastTest ?? null, marginRelease: c?.marginRelease ?? null,
  };
}

/** HTTPS obrigatório e sem endereços internos (evita usar o servidor para alcançar a própria rede). */
export function urlError(raw: string): string | null {
  let u: URL;
  try { u = new URL(raw); } catch { return "Endereço inválido. Use o formato https://api.instituicao.com.br/cotacao."; }
  if (u.protocol !== "https:") return "O endereço precisa começar com https://.";
  if (u.username || u.password) return "Não coloque usuário ou senha no endereço. Use o campo de chave de acesso.";
  const h = u.hostname.toLowerCase();
  if (h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal") || h.startsWith("[") || /^\d+(\.\d+){3}$/.test(h) || !h.includes("."))
    return "Use o domínio público da instituição, não um IP ou endereço interno.";
  return null;
}

export const sign = (secret: string, ts: string, nonce: string, body: string) =>
  "sha256=" + crypto.createHmac("sha256", secret).update(`${ts}.${nonce}.${body}`).digest("hex");
const sameSignature = (a: string, b: string) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

export interface QuoteRequest {
  protocol: string; direction: "saida" | "entrada"; currency: string; amount: number;
  purpose: string | null; maxSettlementDays: number | null; test: boolean;
}

/** Resposta aceita. Campo a mais ou a menos é recusado. */
export const QuoteResponse = z.strictObject({
  protocol: z.string().max(60),
  currency: z.string().length(3),
  rate: z.number().positive().max(1e5),
  iof: z.number().min(0),
  fees: z.number().min(0),
  netAmount: z.number().positive(),
  settlementDays: z.number().int().min(0).max(10),
  validUntil: z.string().datetime({ offset: true }),
  reference: z.string().max(80).optional(),
  recipientReceives: z.number().positive().optional(),
  pendencies: z.array(z.string().max(200)).max(10).optional(),
  costRate: z.number().positive().max(1e5).optional(),
  institutionFees: z.number().min(0).optional(),
});
export type QuoteResponseData = z.infer<typeof QuoteResponse>;

export type Outcome = "ok" | "rede" | "timeout" | "http" | "assinatura" | "formato" | "vencida" | "margem" | "circuito" | "config";
export type CallResult =
  | { ok: true; data: QuoteResponseData; marginReleased: boolean }
  | { ok: false; outcome: Outcome; error: string };

/* ---------- disjuntor (em memória: o serviço roda em uma instância) ---------- */
const breakers = new Map<number, { failures: number; openUntil: number }>();
export function breakerState(partnerId: number, now = Date.now()) {
  const b = breakers.get(partnerId);
  return b && b.failures >= BREAKER_FAILURES ? { open: b.openUntil > now, until: new Date(b.openUntil).toISOString() } : { open: false, until: null };
}
export function resetBreaker(partnerId: number) { breakers.delete(partnerId); }
/** true quando a chamada pode sair. Passado o prazo, libera uma tentativa por vez. */
function allow(partnerId: number, now = Date.now()) {
  const b = breakers.get(partnerId);
  if (!b || b.failures < BREAKER_FAILURES) return true;
  if (b.openUntil > now) return false;
  b.openUntil = now + BREAKER_OPEN_MS;
  return true;
}
function record(partnerId: number, ok: boolean) {
  if (ok) return void breakers.delete(partnerId);
  const b = breakers.get(partnerId) ?? { failures: 0, openUntil: 0 };
  b.failures++; b.openUntil = Date.now() + BREAKER_OPEN_MS;
  breakers.set(partnerId, b);
}

class Fail extends Error { constructor(public outcome: Outcome, message: string) { super(message); } }

async function readLimited(r: Response) {
  const text = await r.text();
  if (Buffer.byteLength(text) > MAX_BYTES) throw new Fail("formato", "Resposta grande demais.");
  return text;
}

function check(data: QuoteResponseData, q: QuoteRequest, cfg: HttpCfg, sharePct: number | null) {
  if (data.protocol !== q.protocol) throw new Fail("formato", "O protocolo da resposta não é o do pedido.");
  if (data.currency !== q.currency) throw new Fail("formato", "A moeda da resposta não é a do pedido.");
  if (new Date(data.validUntil).getTime() <= Date.now() + 30_000) throw new Fail("vencida", "A cotação chegou vencida ou com menos de 30 segundos de validade.");
  const gross = q.amount * data.rate;
  const expected = q.direction === "saida" ? gross + data.iof + data.fees : gross - data.iof - data.fees;
  if (Math.abs(expected - data.netAmount) > 0.05) throw new Fail("formato", "O valor líquido não fecha com taxa, IOF e tarifas.");
  if (data.costRate == null) return false;
  const eco = fxEconomics({ direction: q.direction, amountForeign: q.amount, clientRate: data.rate, costRate: data.costRate, institutionFeesBrl: data.institutionFees ?? 0, passedFeesBrl: data.fees, bankSharePct: sharePct });
  if (eco.operatingMargin >= 0) return false;
  const rel = cfg.marginRelease;
  if (rel && new Date(rel.until).getTime() > Date.now()) return true;
  throw new Fail("margem", "Cotação com margem negativa, sem liberação do Master.");
}

/** Uma cotação na API da instituição. Sempre registra a chamada e nunca lança por falha da instituição. */
export async function callPartner(partnerId: number, cfg: HttpCfg, q: QuoteRequest, kind: "cotacao" | "teste" = "cotacao"): Promise<CallResult> {
  const started = Date.now();
  let attempts = 0, httpStatus: number | null = null, result: CallResult;
  try {
    const secret = cfg.secretEnc ? unseal(cfg.secretEnc, SECRET_CTX) : null;
    const apiKey = cfg.apiKeyEnc ? unseal(cfg.apiKeyEnc, SECRET_CTX) : null;
    if (!cfg.url || !cfg.secretEnc) throw new Fail("config", "Falta o endereço ou o segredo de assinatura.");
    if (!secret || (cfg.apiKeyEnc && !apiKey)) throw new Fail("config", "A credencial salva não pode mais ser lida (a chave do servidor mudou). Cole de novo.");
    const bad = urlError(cfg.url); if (bad) throw new Fail("config", bad);
    if (kind === "cotacao" && !allow(partnerId)) throw new Fail("circuito", "Chamadas pausadas por falhas seguidas.");

    const body = JSON.stringify({ version: CONTRACT_VERSION, product: "cambio", ...q });
    let res: Response, nonce = "";
    for (;;) {
      attempts++;
      const ts = String(Math.floor(Date.now() / 1000));
      nonce = crypto.randomBytes(16).toString("hex");
      try {
        res = await fetch(cfg.url, {
          method: "POST", redirect: "manual", body, signal: AbortSignal.timeout(cfg.timeoutMs ?? DEFAULT_TIMEOUT_MS),
          headers: { "Content-Type": "application/json", "X-Hub-Timestamp": ts, "X-Hub-Nonce": nonce, "X-Hub-Signature": sign(secret, ts, nonce, body), ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) },
        });
        break;
      } catch (e: any) {
        if (e?.name === "TimeoutError" || e?.name === "AbortError") throw new Fail("timeout", `Sem resposta em ${cfg.timeoutMs ?? DEFAULT_TIMEOUT_MS} ms.`);
        if (attempts >= 2) throw new Fail("rede", "Não foi possível conectar ao endereço.");
      }
    }
    httpStatus = res.status;
    if (res.status === 401 || res.status === 403) throw new Fail("assinatura", `A instituição recusou a assinatura ou a chave (HTTP ${res.status}).`);
    if (res.status < 200 || res.status > 299) throw new Fail("http", `A instituição respondeu HTTP ${res.status}.`);
    let text: string;
    try { text = await readLimited(res); }
    catch (e: any) { if (e instanceof Fail) throw e; throw new Fail(e?.name === "TimeoutError" ? "timeout" : "rede", "A resposta foi interrompida."); }
    const rts = res.headers.get("x-hub-timestamp") ?? "";
    if (!sameSignature(sign(secret, rts, nonce, text), res.headers.get("x-hub-signature") ?? "")) throw new Fail("assinatura", "A assinatura da resposta não confere.");
    if (!/^\d+$/.test(rts) || Math.abs(Date.now() / 1000 - Number(rts)) > CLOCK_SKEW_S) throw new Fail("assinatura", "Horário da resposta fora da janela de 5 minutos.");
    let json: unknown;
    try { json = JSON.parse(text); } catch { throw new Fail("formato", "A resposta não é um JSON."); }
    const parsed = QuoteResponse.safeParse(json);
    if (!parsed.success) {
      const fields = [...new Set(parsed.error.issues.flatMap((i: any) => (i.keys ?? [i.path.join(".") || "corpo"])))];
      throw new Fail("formato", `Campos fora do contrato: ${fields.join(", ").slice(0, 160)}.`);
    }
    result = { ok: true, data: parsed.data, marginReleased: check(parsed.data, q, cfg, await bankSharePct(partnerId)) };
  } catch (e: any) {
    result = { ok: false, outcome: e instanceof Fail ? e.outcome : "formato", error: e instanceof Fail ? e.message : "Falha ao tratar a resposta." };
  }
  // margem negativa é decisão comercial e não indica API fora do ar
  if (kind === "cotacao" && (result.ok || !["circuito", "config", "margem"].includes(result.outcome))) record(partnerId, result.ok);
  try {
    await db.insert(partnerApiCalls).values({
      partnerId, kind, environment: cfg.environment ?? "homologacao", protocol: q.protocol, outcome: result.ok ? "ok" : result.outcome, httpStatus,
      durationMs: Date.now() - started, attempts: Math.max(attempts, 1), error: result.ok ? (result.marginReleased ? "Margem negativa aceita por liberação do Master." : null) : result.error,
    });
  } catch (e: any) { console.error("[partner-api] log", e?.message ?? e); }
  return result;
}
