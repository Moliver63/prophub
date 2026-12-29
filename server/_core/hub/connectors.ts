import { priceFx, type FxQuote, type FxRequest, type PartnerPricing } from "../../../shared/fx";
import { fxCalc, iofPctFromAmount, round2, type TaxRate } from "../../../shared/fxengine";
import type { partners } from "../../schema";
import { callPartner, type HttpCfg } from "./partnerHttp";
import { defaultSpreadPct } from "./calcbase";
import { CURRENT_DEFAULTS } from "../../../shared/calcbase";

type Partner = typeof partners.$inferSelect;
/** tax: alíquotas da finalidade na tabela da equipe; null quando a finalidade ainda não tem alíquota cadastrada */
export interface QuoteContext { maxSettlementDays?: number | null; request: FxRequest; ref: { buy: number; sell: number; source: string }; protocol: string; purpose?: string; tax: TaxRate | null }
export type ConnectorResult =
  | { type: "offer"; kind: "simulacao" | "proposta"; quote: FxQuote; expiresAt: Date; source: string; reference?: string; pendencies: string[]; sent?: string[]; internal?: { costRate: number; institutionFeesBrl: number } }
  | { type: "pending"; source: string; reason: string; pendencies: string[]; apiFailed?: boolean; sent?: string[] }
  | { type: "skip"; reason: string };

/**
 * Condições comerciais padrão de um parceiro novo. Sem alíquota: IOF e IR vêm da tabela por finalidade.
 * O spread padrão (1% hoje) fica editável na Base de cálculo e só vale para instituição sem spread próprio.
 */
export const DEFAULT_PRICING: Omit<PartnerPricing, "spreadPct"> = { feeBrl: 0, feeForeign: 0, settlementDays: 1, validityMinutes: 15 };
export const pricingWith = (p: Partner, defaultSpread: number): PartnerPricing => ({ ...DEFAULT_PRICING, spreadPct: defaultSpread, ...(p.config.cambio ?? {}) } as PartnerPricing);
const pricingOf = (p: Partner): PartnerPricing => pricingWith(p, CURRENT_DEFAULTS.defaultSpreadPct);

/**
 * Contrato de conector de parceiro. Três modos, mesma saída:
 * - parametrizado: calcula com as condições cadastradas. Sempre "simulação". Nenhum dado sai do hub.
 * - manual: registra a etapa no fluxo. A equipe pede a proposta ao parceiro e lança o resultado.
 * - http: POST assinado à instituição (partnerHttp.ts). Resposta validada vira "proposta formal"; falha vira etapa manual.
 */
export async function runConnector(p: Partner, ctx: QuoteContext): Promise<ConnectorResult> {
  const pricing = pricingWith(p, await defaultSpreadPct());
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
    const cfg = (p.config.http ?? {}) as HttpCfg;
    // homologação serve só ao teste da tela: nunca vira preço para cliente
    if (cfg.environment !== "producao") return { type: "skip", reason: "Instituição em homologação." };
    const sent = ["produto", "direção", "moeda", "valor", "finalidade", "prazo desejado"];
    const out = ctx.request.direction === "saida";
    const res = await callPartner(p.id, cfg, { protocol: ctx.protocol, direction: ctx.request.direction, currency: ctx.request.currency, amount: ctx.request.amountForeign, purpose: ctx.purpose ?? null, maxSettlementDays: ctx.maxSettlementDays ?? null, test: false });
    if (!res.ok) return { type: "pending", source: "API do parceiro", reason: "Cotação automática indisponível. A etapa passou para a equipe.", pendencies: ["Resposta automática do parceiro indisponível."], apiFailed: true, sent: res.outcome === "circuito" || res.outcome === "config" ? undefined : sent };
    const d = res.data;
    // A resposta passa pelo motor único: IOF em reais vira percentual; IR segue a tabela da finalidade.
    const quote: FxQuote = fxCalc({ direction: ctx.request.direction, amountForeign: ctx.request.amountForeign, rate: d.rate, iofPct: iofPctFromAmount(d.iof, round2(ctx.request.amountForeign * d.rate)), irPct: ctx.tax?.irPct ?? 0, irPtaxD2: ctx.tax?.irPtaxD2, feesBrl: d.fees, referenceRate: out ? ctx.ref.sell : ctx.ref.buy, settlementDays: d.settlementDays });
    quote.iofPct = Math.round(quote.iofPct * 1e4) / 1e4; // só exibição: o valor em reais já saiu exato
    if (d.recipientReceives) quote.recipientReceives = d.recipientReceives;
    return { type: "offer", kind: "proposta", quote, expiresAt: new Date(d.validUntil), source: "API do parceiro", reference: d.reference, pendencies: d.pendencies ?? [], sent, internal: d.costRate != null ? { costRate: d.costRate, institutionFeesBrl: d.institutionFees ?? 0 } : undefined };
  }
  return { type: "skip", reason: "Modo de conector desconhecido." };
}

export const pricingFromPartner = pricingOf;
