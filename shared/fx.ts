/**
 * Precificação e comparação de ofertas de câmbio. Funções puras.
 * A conta é feita pelo motor único (fxengine.ts). IOF e IR vêm da tabela de alíquotas por finalidade.
 */
import { fxCalc, rateWithSpread, type Direction, type FxQuote, type TaxRate } from "./fxengine";
import { brand } from "./brand";
export type { Direction } from "./fxengine"; // saída: cliente paga em BRL e envia moeda; entrada: cliente recebe moeda e converte em BRL

export interface PartnerPricing {
  /** spread sobre a PTAX, em % */
  spreadPct: number;
  feeBrl: number;
  /** tarifa em moeda estrangeira (ex.: swift), convertida pela taxa aplicada */
  feeForeign: number;
  /** legado: ignorado. IOF e IR vêm da tabela de alíquotas por finalidade. */
  iofPct?: number;
  irPct?: 0 | 15 | 25;
  /** D+N */
  settlementDays: number;
  /** horário-limite para liquidar no prazo, formato HH:MM */
  cutoff?: string;
  minAmount?: number;
  maxAmount?: number;
  currencies?: string[];
  /** quem arca com a tarifa do banco intermediário no destino */
  chargeMode?: "OUR" | "SHA";
  intermediaryFeeForeign?: number;
  validityMinutes: number;
}

export interface FxRequest { direction: Direction; currency: string; amountForeign: number }
export type { FxQuote, TaxRate } from "./fxengine";

/**
 * Simulação pelas condições cadastradas do parceiro (spread, tarifas, prazo, limites).
 * IOF e IR vêm da tabela de alíquotas por finalidade (tax), nunca do cadastro do parceiro.
 */
export function priceFx(req: FxRequest, ref: { buy: number; sell: number }, p: PartnerPricing, tax: TaxRate): FxQuote {
  if (!(req.amountForeign > 0)) throw new Error("Informe um valor maior que zero.");
  if (p.spreadPct == null || !Number.isFinite(Number(p.spreadPct)) || Number(p.spreadPct) < 0) throw new Error("Spread da instituição não cadastrado. Preencha em Instituições e parceiros.");
  if (p.minAmount && req.amountForeign < p.minAmount) throw new Error("Valor abaixo do mínimo do parceiro.");
  if (p.maxAmount && req.amountForeign > p.maxAmount) throw new Error("Valor acima do máximo do parceiro.");
  if (p.currencies?.length && !p.currencies.includes(req.currency)) throw new Error("Moeda não atendida pelo parceiro.");
  const referenceRate = req.direction === "saida" ? ref.sell : ref.buy;
  return fxCalc({
    direction: req.direction, amountForeign: req.amountForeign, rate: rateWithSpread(req.direction, referenceRate, p.spreadPct),
    iofPct: tax.iofPct, irPct: tax.irPct, irPtaxD2: tax.irPtaxD2, feesBrl: p.feeBrl, feesForeign: p.feeForeign, referenceRate, settlementDays: p.settlementDays,
    intermediaryFeeForeign: p.chargeMode === "SHA" ? p.intermediaryFeeForeign ?? 0 : 0,
  });
}

export interface RankInput { id: number; kind: "simulacao" | "proposta"; partnerName: string; finalCost: number; effectiveRate: number; settlementDays: number; expiresAt: number | null; partnerId: number }
export interface Preferences { priority?: "custo" | "prazo" | "equilibrado"; maxSettlementDays?: number; preferredPartnerIds?: number[]; targetEffectiveRate?: number | null }
export interface Ranked extends RankInput { score: number; reasons: string[]; rank: number }

/**
 * Ordena ofertas aplicando as preferências do cliente e explica o destaque.
 * Menor score é melhor. Sem preferência, custo manda.
 */
export function rankOffers(offers: RankInput[], direction: Direction, prefs: Preferences = {}, sortKey: "preferencia" | "custo" | "prazo" | "validade" = "preferencia"): Ranked[] {
  if (offers.length === 0) return [];
  const better = (o: RankInput) => (direction === "saida" ? o.effectiveRate : -o.effectiveRate); // menor é melhor
  const minCost = Math.min(...offers.map(better)), maxCost = Math.max(...offers.map(better));
  const minDays = Math.min(...offers.map((o) => o.settlementDays)), maxDays = Math.max(...offers.map((o) => o.settlementDays));
  const norm = (v: number, lo: number, hi: number) => (hi === lo ? 0 : (v - lo) / (hi - lo));
  const wCost = prefs.priority === "prazo" ? 0.3 : prefs.priority === "equilibrado" ? 0.5 : 0.8;
  const out: Ranked[] = offers.map((o) => {
    let score = wCost * norm(better(o), minCost, maxCost) + (1 - wCost) * norm(o.settlementDays, minDays, maxDays);
    const reasons: string[] = [];
    if (better(o) === minCost && offers.length > 1) reasons.push(direction === "saida" ? "Menor custo final" : "Maior valor líquido recebido");
    if (o.settlementDays === minDays && offers.length > 1 && maxDays !== minDays) reasons.push(`Liquidação mais rápida (D+${o.settlementDays})`);
    if (prefs.preferredPartnerIds?.includes(o.partnerId)) { score -= 0.15; reasons.push("Parceiro da sua lista preferida"); }
    if (prefs.maxSettlementDays != null && o.settlementDays > prefs.maxSettlementDays) { score += 0.5; reasons.push(`Prazo acima do seu limite de D+${prefs.maxSettlementDays}`); }
    if (prefs.targetEffectiveRate) {
      const ok = direction === "saida" ? o.effectiveRate <= prefs.targetEffectiveRate : o.effectiveRate >= prefs.targetEffectiveRate;
      if (ok) { score -= 0.1; reasons.push("Dentro do seu custo-alvo"); }
    }
    if (o.kind === "proposta") reasons.push("Proposta formal do parceiro");
    return { ...o, score, reasons, rank: 0 };
  });
  const cmp: Record<string, (a: Ranked, b: Ranked) => number> = {
    preferencia: (a, b) => a.score - b.score,
    custo: (a, b) => better(a) - better(b),
    prazo: (a, b) => a.settlementDays - b.settlementDays || better(a) - better(b),
    validade: (a, b) => (b.expiresAt ?? 0) - (a.expiresAt ?? 0),
  };
  out.sort(cmp[sortKey] ?? cmp.preferencia);
  out.forEach((o, i) => (o.rank = i + 1));
  return out;
}

/** Explica em linguagem simples por que a oferta A custa diferente da B. */
export function explainDifference(a: { partnerName: string; q: FxQuote }, b: { partnerName: string; q: FxQuote }, direction: Direction): string[] {
  const out: string[] = [];
  const fmt = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const diff = Math.abs(a.q.finalCost - b.q.finalCost);
  const cheaper = direction === "saida" ? (a.q.finalCost < b.q.finalCost ? a : b) : (a.q.finalCost > b.q.finalCost ? a : b);
  const other = cheaper === a ? b : a;
  out.push(`${cheaper.partnerName} fica ${fmt(diff)} melhor que ${other.partnerName} para este valor.`);
  const rd = Math.abs(a.q.rate - b.q.rate);
  if (rd > 1e-6) out.push(`Taxa aplicada: ${a.partnerName} ${a.q.rate.toFixed(4)} contra ${b.partnerName} ${b.q.rate.toFixed(4)}. A diferença vem do spread (${a.q.spreadPct}% contra ${b.q.spreadPct}%).`);
  const fd = Math.abs(a.q.fees - b.q.fees);
  if (fd > 0.01) out.push(`Tarifas somam ${fmt(a.q.fees)} em ${a.partnerName} e ${fmt(b.q.fees)} em ${b.partnerName}.`);
  const td = Math.abs(a.q.iof + a.q.ir - (b.q.iof + b.q.ir));
  if (td > 0.01) out.push(`Tributos diferem em ${fmt(td)}.`);
  if (a.q.settlementDays !== b.q.settlementDays) out.push(`Prazo: D+${a.q.settlementDays} em ${a.partnerName} e D+${b.q.settlementDays} em ${b.partnerName}.`);
  if (a.q.recipientReceives !== b.q.recipientReceives) out.push(`O destinatário recebe ${a.q.recipientReceives.toFixed(2)} em ${a.partnerName} e ${b.q.recipientReceives.toFixed(2)} em ${b.partnerName}, por causa da tarifa do banco intermediário.`);
  return out;
}

export function summaryText(o: { kind: "simulacao" | "proposta" | "contratada"; protocol: string; partnerName: string; direction: Direction; currency: string; amountForeign: number; q: FxQuote; expiresAt?: Date | string | null; purpose?: string }) {
  const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const label = { simulacao: "SIMULAÇÃO (indicativa, não é oferta firme)", proposta: "PROPOSTA FORMAL (aguarda confirmação)", contratada: "OPERAÇÃO CONTRATADA" }[o.kind];
  const lines = [
    `${brand.hub} · Câmbio · ${label}`,
    `Protocolo ${o.protocol}`,
    `${o.direction === "saida" ? "Envio" : "Recebimento"} de ${o.currency} ${o.amountForeign.toLocaleString(o.currency === "BRL" ? "pt-BR" : "en-US", { minimumFractionDigits: 2 })}${o.purpose ? ` · ${o.purpose}` : ""}`,
    `Parceiro: ${o.partnerName}`,
    `Taxa aplicada: ${o.q.rate.toFixed(4)} (referência PTAX ${o.q.referenceRate.toFixed(4)})`,
    `${o.direction === "saida" ? "Custo final" : "Valor líquido a receber"}: ${brl(o.q.finalCost)} (tarifas ${brl(o.q.fees)}, IOF ${brl(o.q.iof)}, IR ${brl(o.q.ir)})`,
    `Destinatário recebe: ${o.currency} ${o.q.recipientReceives.toLocaleString(o.currency === "BRL" ? "pt-BR" : "en-US", { minimumFractionDigits: 2 })}`,
    `Prazo: D+${o.q.settlementDays}`,
  ];
  if (o.expiresAt && o.kind !== "contratada") lines.push(`Válida até ${new Date(o.expiresAt).toLocaleString("pt-BR")}`);
  // manual operacional, item 7.2: cotação não é promessa de taxa
  if (o.kind !== "contratada") lines.push("Sujeita a alteração até a confirmação da instituição.");
  return lines.join("\n");
}
