/**
 * Cenários de câmbio a partir de série histórica observada.
 * Modelo: log-retornos diários com volatilidade amostral e deriva zero (sem tendência assumida).
 * É uma projeção estatística, não uma previsão. Mostra faixas e recusa-se a projetar com poucos dados.
 */
export interface Band { p10: number; p50: number; p90: number }
export interface Forecast {
  ok: boolean;
  reason?: string;
  spot?: number;
  horizonDays: number;
  observations: number;
  dailyVolPct?: number;
  band?: Band;
  uncertainty?: "alta" | "moderada" | "baixa";
  basis: string;
}
const Z90 = 1.2815515655446004;

export function forecastFx(closes: number[], horizonDays: number): Forecast {
  const basisBase = `Série de ${closes.length} fechamentos diários (PTAX), modelo de volatilidade histórica sem tendência.`;
  const clean = closes.filter((x) => Number.isFinite(x) && x > 0);
  if (clean.length < 30) return { ok: false, reason: "Dados insuficientes: são necessários ao menos 30 fechamentos para projetar.", horizonDays, observations: clean.length, basis: basisBase };
  const rets: number[] = [];
  for (let i = 1; i < clean.length; i++) rets.push(Math.log(clean[i] / clean[i - 1]));
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const varc = rets.reduce((a, b) => a + (b - mean) ** 2, 0) / (rets.length - 1);
  const sd = Math.sqrt(varc);
  const spot = clean[clean.length - 1];
  const s = sd * Math.sqrt(horizonDays);
  const band: Band = { p10: spot * Math.exp(-Z90 * s), p50: spot, p90: spot * Math.exp(Z90 * s) };
  const uncertainty = clean.length < 60 || s > 0.06 ? "alta" : s > 0.03 ? "moderada" : "baixa";
  return { ok: true, spot, horizonDays, observations: clean.length, dailyVolPct: sd * 100, band, uncertainty, basis: basisBase };
}

/** Impacto em BRL para um valor em moeda estrangeira: diferença entre cada cenário e o câmbio de hoje. */
export function impactBrl(f: Forecast, amountForeign: number, direction: "saida" | "entrada") {
  if (!f.ok || !f.band || !f.spot) return null;
  const sign = direction === "saida" ? 1 : -1; // saída: câmbio maior custa mais; entrada: câmbio maior rende mais (mostramos ganho/perda)
  const d = (x: number) => (x - f.spot!) * amountForeign;
  return { p10: d(f.band.p10) * sign, p50: 0, p90: d(f.band.p90) * sign, note: direction === "saida" ? "Positivo = custa mais que hoje." : "Positivo = rende menos que hoje." };
}
