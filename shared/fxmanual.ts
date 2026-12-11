/** Cotação manual de câmbio: pedido do cliente à equipe quando a consulta automática não traz ofertas, e a proposta que a equipe envia. */
import type { FxQuote } from "./fx";

export const MANUAL_UNAVAILABLE = "A cotação online está indisponível no momento. Envie sua solicitação para receber uma proposta da nossa equipe.";
/** Nome real da área onde o cliente acompanha as consultas (seção do Hub financeiro). */
export const TRACKING_AREA = "Consultas e operações, no Hub financeiro";
export const MANUAL_REGISTERED = `Solicitação registrada. Você poderá acompanhar a resposta da equipe em ${TRACKING_AREA}.`;

export type ManualStatus = "aguardando_cotacao" | "proposta_enviada" | "proposta_expirada";
export const MANUAL_STATUS_LABEL: Record<ManualStatus, string> = {
  aguardando_cotacao: "Aguardando cotação",
  proposta_enviada: "Proposta enviada",
  proposta_expirada: "Proposta expirada",
};

/** Limites da proposta da equipe. Validade máxima de 30 dias; IOF em % sobre o valor convertido. */
export const PROPOSAL_LIMITS = { maxIofPct: 25, maxSettlementDays: 10, maxValidityDays: 30, minValidityMinutes: 5 } as const;

export interface ManualProposalInput {
  direction: "saida" | "entrada";
  amountForeign: number;
  rate: number;          // taxa de câmbio oferecida, em R$ por unidade
  iofPct: number;        // IOF aplicável, em %
  feesBrl: number;       // tarifas em R$
  settlementDays: number;
  referenceRate?: number | null; // PTAX do momento do pedido, quando houver
}

export interface ManualBreakdown {
  converted: number;   // valor convertido em reais (quantia × taxa)
  iof: number;         // IOF em R$
  fees: number;        // tarifas em R$
  total: number;       // saída: total que o cliente paga; entrada: líquido que o cliente recebe
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Erro de validação legível, ou null. Não compara com a PTAX: a taxa vem da equipe e a meta do cliente é só referência. */
export function proposalError(p: Partial<ManualProposalInput>): string | null {
  if (!(Number(p.amountForeign) > 0)) return "O pedido não tem valor válido.";
  if (!(Number(p.rate) > 0)) return "Informe a taxa de câmbio oferecida.";
  if (p.iofPct == null || !Number.isFinite(p.iofPct) || p.iofPct < 0 || p.iofPct > PROPOSAL_LIMITS.maxIofPct) return `Informe o IOF aplicável entre 0% e ${PROPOSAL_LIMITS.maxIofPct}%.`;
  if (p.feesBrl == null || !Number.isFinite(p.feesBrl) || p.feesBrl < 0) return "Informe as tarifas em reais (0 se não houver).";
  if (p.settlementDays == null || !Number.isInteger(p.settlementDays) || p.settlementDays < 0 || p.settlementDays > PROPOSAL_LIMITS.maxSettlementDays) return `Informe o prazo de liquidação entre D+0 e D+${PROPOSAL_LIMITS.maxSettlementDays}.`;
  return null;
}

export function validityError(until: Date | string | null | undefined, now = Date.now()): string | null {
  const t = until ? new Date(until).getTime() : NaN;
  if (!Number.isFinite(t)) return "Informe até quando a proposta vale.";
  if (t < now + PROPOSAL_LIMITS.minValidityMinutes * 60_000) return `A validade precisa ser pelo menos ${PROPOSAL_LIMITS.minValidityMinutes} minutos à frente.`;
  if (t > now + PROPOSAL_LIMITS.maxValidityDays * 86_400_000) return `A validade pode ser de no máximo ${PROPOSAL_LIMITS.maxValidityDays} dias.`;
  return null;
}

/** Valores discriminados da proposta. Para pagamento ao exterior: convertido + IOF + tarifas = total a pagar. */
export function manualBreakdown(p: ManualProposalInput): ManualBreakdown {
  const converted = round2(p.amountForeign * p.rate);
  const iof = round2(converted * (p.iofPct / 100));
  const fees = round2(p.feesBrl);
  const total = round2(p.direction === "saida" ? converted + iof + fees : converted - iof - fees);
  return { converted, iof, fees, total };
}

/** Mesma forma de cotação usada nas ofertas automáticas, para reaproveitar telas, resumo e confirmação. */
export function manualQuote(p: ManualProposalInput): FxQuote {
  const b = manualBreakdown(p);
  const out = p.direction === "saida";
  const ref = p.referenceRate && p.referenceRate > 0 ? p.referenceRate : p.rate;
  const effectiveRate = b.total / p.amountForeign;
  return {
    referenceRate: ref, rate: p.rate,
    spreadPct: ((p.rate - ref) / ref) * 100 * (out ? 1 : -1),
    gross: b.converted, iof: b.iof, ir: 0, fees: b.fees, finalCost: b.total, effectiveRate,
    vsReferencePct: ((effectiveRate - ref) / ref) * 100 * (out ? 1 : -1),
    recipientReceives: p.amountForeign, settlementDays: p.settlementDays,
  };
}

/** Situação de um pedido manual: sem proposta, proposta válida ou vencida. */
export function manualStatus(offer: { expiresAt: Date | string | null } | null | undefined, now = Date.now()): ManualStatus {
  if (!offer) return "aguardando_cotacao";
  return offer.expiresAt && new Date(offer.expiresAt).getTime() > now ? "proposta_enviada" : "proposta_expirada";
}

/** Diferença entre o custo da proposta e a meta do cliente, por unidade (positivo = acima da meta). Meta é só referência. */
export function vsTarget(effectiveRate: number, target: number | null | undefined, direction: "saida" | "entrada"): number | null {
  if (!target || !(target > 0)) return null;
  return direction === "saida" ? effectiveRate - target : target - effectiveRate;
}
