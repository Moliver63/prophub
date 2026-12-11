import crypto from "node:crypto";
import { z } from "zod";
import { priceFx, type FxQuote, type FxRequest, type PartnerPricing } from "../../../shared/fx";
import { fxCalc, iofPctFromAmount, round2, type TaxRate } from "../../../shared/fxengine";
import type { partners } from "../../schema";

type Partner = typeof partners.$inferSelect;
/** tax: alíquotas da finalidade na tabela da equipe; null quando a finalidade ainda não tem alíquota cadastrada */
export interface QuoteContext { request: FxRequest; ref: { buy: number; sell: number; source: string }; protocol: string; purpose?: string; tax: TaxRate | null }
export type ConnectorResult =
  | { type: "offer"; kind: "simulacao" | "proposta"; quote: FxQuote; expiresAt: Date; source: string; reference?: string; pendencies: string[]; sent?: string[] }
  | { type: "pending"; source: string; reason: string; pendencies: string[] }
  | { type: "skip"; reason: string };

/** Condições comerciais padrão de um parceiro novo. Sem alíquota: IOF e IR vêm da tabela por finalidade. */
export const DEFAULT_PRICING: PartnerPricing = { spreadPct: 1, feeBrl: 0, feeForeign: 0, settlementDays: 1, validityMinutes: 15 };
const pricingOf = (p: Partner): PartnerPricing => ({ ...DEFAULT_PRICING, ...(p.config.cambio ?? {}) });

/**
 * Contrato de conector de parceiro. Três modos, mesma saída:
 * - parametrizado: calcula com as condições cadastradas. Sempre "simulação". Nenhum dado sai do hub.
 * - manual: registra a etapa no fluxo. A equipe pede a proposta ao parceiro e lança o resultado.
 * - http: POST assinado ao parceiro. Resposta validada vira "proposta formal" com validade.
 */
export async function runConnector(p: Partner, ctx: QuoteContext): Promise<ConnectorResult> {
  const pricing = pricingOf(p);
  if (p.connectorMode === "parametrizado") {
    if (!ctx.tax) return { type: "skip", reason: "Alíquota de IOF não cadastrada para esta finalidade." };
    try {
      const quote = priceFx(ctx.request, ctx.ref, pricing, ctx.tax);
      return { type: "offer", kind: "simulacao", quote, expiresAt: new Date(Date.now() + pricing.validityMinutes * 60000), source: `Condições cadastradas + ${ctx.ref.source}`, pendencies: pricing.cutoff ? [`Liquidação no prazo depende de fechar antes de ${pricing.cutoff}.`] : [] };
    } catch (e: any) { return { type: "skip", reason: e.message }; }
  }
  if (p.connectorMode === "manual") {
    return { type: "pending", source: "Etapa manual da equipe", reason: "Aguardando a equipe obter a proposta com o parceiro.", pendencies: ["Proposta ainda não recebida do parceiro."] };
  }
  if (p.connectorMode === "http") {
    const cfg = p.config.http as { url?: string; secret?: string } | undefined;
    if (!cfg?.url || !cfg.secret) return { type: "pending", source: "API do parceiro", reason: "Conector HTTP sem URL ou segredo. Tratado como etapa manual.", pendencies: ["Conector da API não configurado."] };
    const sent = ["produto", "direção", "moeda", "valor", "finalidade"];
    const body = JSON.stringify({ protocol: ctx.protocol, product: "cambio", direction: ctx.request.direction, currency: ctx.request.currency, amount: ctx.request.amountForeign, purpose: ctx.purpose ?? null });
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = crypto.createHmac("sha256", cfg.secret).update(`${ts}.${body}`).digest("hex");
    try {
      const r = await fetch(cfg.url, { method: "POST", headers: { "Content-Type": "application/json", "X-Hub-Timestamp": ts, "X-Hub-Signature": `sha256=${sig}` }, body, signal: AbortSignal.timeout(8000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const parsed = HttpResponse.parse(await r.json());
      // A resposta do parceiro passa pelo motor único: IOF informado em reais vira percentual; IR segue a tabela da finalidade.
      const out = ctx.request.direction === "saida";
      const quote: FxQuote = fxCalc({ direction: ctx.request.direction, amountForeign: ctx.request.amountForeign, rate: parsed.rate, iofPct: Math.round(iofPctFromAmount(parsed.iof, round2(ctx.request.amountForeign * parsed.rate)) * 1000) / 1000, irPct: ctx.tax?.irPct ?? 0, feesBrl: parsed.fees, referenceRate: out ? ctx.ref.sell : ctx.ref.buy, settlementDays: parsed.settlementDays });
      if (parsed.recipientReceives) quote.recipientReceives = parsed.recipientReceives;
      return { type: "offer", kind: "proposta", quote, expiresAt: new Date(parsed.validUntil), source: "API do parceiro", reference: parsed.reference, pendencies: parsed.pendencies ?? [], sent };
    } catch (e: any) {
      return { type: "pending", source: "API do parceiro", reason: `API indisponível (${String(e.message).slice(0, 60)}). Etapa passou para manual.`, pendencies: ["Resposta automática do parceiro indisponível."] };
    }
  }
  return { type: "skip", reason: "Modo de conector desconhecido." };
}

/** Formato que o parceiro deve devolver no modo http. */
export const HttpResponse = z.object({
  rate: z.number().positive(), fees: z.number().min(0).default(0), iof: z.number().min(0).default(0), ir: z.number().min(0).default(0),
  finalCost: z.number().positive().optional(), recipientReceives: z.number().positive().optional(), settlementDays: z.number().int().min(0),
  validUntil: z.string().datetime(), reference: z.string().max(80).optional(), pendencies: z.array(z.string().max(200)).max(10).optional(),
});
export const pricingFromPartner = pricingOf;
