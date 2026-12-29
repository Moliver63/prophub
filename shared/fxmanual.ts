/** Cotação manual de câmbio: pedido do cliente à equipe quando a consulta automática não traz ofertas, e a proposta que a equipe envia. */
import { calcError, fxCalc, fxEconomics, type Direction, type Economics, type FxQuote } from "./fxengine";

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

/** Limites da proposta da equipe. Validade máxima de 30 dias. */
export const PROPOSAL_LIMITS = { maxSettlementDays: 10, maxValidityDays: 30, minValidityMinutes: 5, maxIofPct: 10 } as const;

/** O que a equipe preenche numa versão de proposta. */
export interface ProposalInput {
  direction: Direction;
  amountForeign: number;
  /** taxa ao cliente */
  clientRate: number;
  /** taxa de custo da instituição de origem; opcional quando a proposta é do próprio parceiro */
  costRate?: number | null;
  iofPct: number;
  irPct: number;
  /** % do spread que o banco repassa à Propósito */
  bankSharePct?: number | null;
  /** PTAX de venda de D-2 para a base do IR; o servidor sempre usa a dele */
  irPtaxD2?: number | null;
  /** tarifas que a instituição cobra da Propósito (internas) */
  institutionFeesBrl: number;
  /** tarifas cobradas do cliente */
  passedFeesBrl: number;
  settlementDays: number;
  referenceRate?: number | null;
}

/** Erro de validação legível, ou null. Não compara com a PTAX nem com a meta do cliente. */
export function proposalError(p: Partial<ProposalInput>): string | null {
  const e = calcError({ direction: p.direction, amountForeign: p.amountForeign, rate: p.clientRate, iofPct: p.iofPct, irPct: p.irPct, feesBrl: p.passedFeesBrl, settlementDays: p.settlementDays });
  if (e) return e === "Informe a taxa de câmbio." ? "Informe a taxa ao cliente." : e;
  if (p.iofPct != null && p.iofPct > PROPOSAL_LIMITS.maxIofPct) return `IOF acima de ${PROPOSAL_LIMITS.maxIofPct}% não é aceito. Confira o percentual digitado.`;
  if (p.costRate != null && !(p.costRate > 0)) return "A taxa de custo precisa ser maior que zero.";
  if (p.institutionFeesBrl == null || !Number.isFinite(p.institutionFeesBrl) || p.institutionFeesBrl < 0) return "Informe as tarifas da instituição em reais (0 se não houver).";
  return null;
}

export function validityError(until: Date | string | null | undefined, now = Date.now()): string | null {
  const t = until ? new Date(until).getTime() : NaN;
  if (!Number.isFinite(t)) return "Informe até quando a proposta vale.";
  if (t < now + PROPOSAL_LIMITS.minValidityMinutes * 60_000) return `A validade precisa ser pelo menos ${PROPOSAL_LIMITS.minValidityMinutes} minutos à frente.`;
  if (t > now + PROPOSAL_LIMITS.maxValidityDays * 86_400_000) return `A validade pode ser de no máximo ${PROPOSAL_LIMITS.maxValidityDays} dias.`;
  return null;
}

/** Cotação vista pelo cliente, pelo motor único. */
export function proposalQuote(p: ProposalInput): FxQuote {
  return fxCalc({ direction: p.direction, amountForeign: p.amountForeign, rate: p.clientRate, iofPct: p.iofPct, irPct: p.irPct, irPtaxD2: p.irPtaxD2, feesBrl: p.passedFeesBrl, referenceRate: p.referenceRate, settlementDays: p.settlementDays });
}

/** Resultado previsto da Propósito (interno). Sem taxa de custo, não há margem a calcular. */
export function proposalEconomics(p: ProposalInput, otherDirectCostsBrl = 0): Economics | null {
  if (p.costRate == null) return null;
  return fxEconomics({ direction: p.direction, amountForeign: p.amountForeign, clientRate: p.clientRate, costRate: p.costRate, institutionFeesBrl: p.institutionFeesBrl, passedFeesBrl: p.passedFeesBrl, otherDirectCostsBrl, bankSharePct: p.bankSharePct });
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
