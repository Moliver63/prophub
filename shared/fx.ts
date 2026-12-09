/**
 * Precificação e comparação de ofertas de câmbio. Funções puras.
 * Os percentuais de IOF e IR aqui são PARÂMETROS configuráveis por parceiro, não afirmações tributárias.
 */
export type Direction = "saida" | "entrada"; // saída: cliente paga em BRL e envia moeda; entrada: cliente recebe moeda e converte em BRL

export interface PartnerPricing {
  /** spread sobre a PTAX, em % */
  spreadPct: number;
  feeBrl: number;
  /** tarifa em moeda estrangeira (ex.: swift), convertida pela taxa aplicada */
  feeForeign: number;
  iofPct: number;
  /** IR em %: 0, 15 ou 25, como no boletador */
  irPct: 0 | 15 | 25;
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
export interface FxQuote {
  referenceRate: number;
  rate: number;
  spreadPct: number;
  gross: number;
  iof: number;
  ir: number;
  fees: number;
  finalCost: number; // saída: total pago em BRL; entrada: BRL líquido recebido
  effectiveRate: number; // BRL por unidade de moeda, já com tributos e tarifas
  vsReferencePct: number;
  recipientReceives: number; // em moeda estrangeira
  settlementDays: number;
}

const IR_FACTOR: Record<number, number> = { 0: 0, 15: 0.15 * 1.17647, 25: 0.25 * 1.33333 };

export function priceFx(req: FxRequest, ref: { buy: number; sell: number }, p: PartnerPricing): FxQuote {
  if (!(req.amountForeign > 0)) throw new Error("Informe um valor maior que zero.");
  if (p.minAmount && req.amountForeign < p.minAmount) throw new Error("Valor abaixo do mínimo do parceiro.");
  if (p.maxAmount && req.amountForeign > p.maxAmount) throw new Error("Valor acima do máximo do parceiro.");
  if (p.currencies?.length && !p.currencies.includes(req.currency)) throw new Error("Moeda não atendida pelo parceiro.");
  const sp = p.spreadPct / 100;
  const out = req.direction === "saida";
  const referenceRate = out ? ref.sell : ref.buy;
  const rate = out ? referenceRate * (1 + sp) : referenceRate * (1 - sp);
  const gross = req.amountForeign * rate;
  const iof = gross * (p.iofPct / 100);
  const ir = gross * (IR_FACTOR[p.irPct] ?? 0);
  const fees = p.feeBrl + p.feeForeign * rate;
  const finalCost = out ? gross + iof + ir + fees : gross - iof - ir - fees;
  const effectiveRate = finalCost / req.amountForeign;
  const interm = p.chargeMode === "SHA" ? p.intermediaryFeeForeign ?? 0 : 0;
  return {
    referenceRate, rate, spreadPct: p.spreadPct, gross, iof, ir, fees, finalCost, effectiveRate,
    vsReferencePct: ((effectiveRate - referenceRate) / referenceRate) * 100,
    recipientReceives: out ? req.amountForeign - interm : req.amountForeign,
    settlementDays: p.settlementDays,
  };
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
    `Propósito Hub · Câmbio · ${label}`,
    `Protocolo ${o.protocol}`,
    `${o.direction === "saida" ? "Envio" : "Recebimento"} de ${o.currency} ${o.amountForeign.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}${o.purpose ? ` · ${o.purpose}` : ""}`,
    `Parceiro: ${o.partnerName}`,
    `Taxa aplicada: ${o.q.rate.toFixed(4)} (referência PTAX ${o.q.referenceRate.toFixed(4)})`,
    `${o.direction === "saida" ? "Custo final" : "Valor líquido a receber"}: ${brl(o.q.finalCost)} (tarifas ${brl(o.q.fees)}, IOF ${brl(o.q.iof)}, IR ${brl(o.q.ir)})`,
    `Destinatário recebe: ${o.currency} ${o.q.recipientReceives.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}`,
    `Prazo: D+${o.q.settlementDays}`,
  ];
  if (o.expiresAt && o.kind !== "contratada") lines.push(`Válida até ${new Date(o.expiresAt).toLocaleString("pt-BR")}`);
  return lines.join("\n");
}
