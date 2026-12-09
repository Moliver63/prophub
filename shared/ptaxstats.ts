/** Cálculos do painel PTAX. Funções puras, sem rede. Venda é o preço de destaque. */
export interface PtaxDay { date: string; buy: number; sell: number }
export interface Delta { abs: number; pct: number; dir: "up" | "down" | "flat" }

export const PERIODS = [{ key: "7D", days: 7 }, { key: "1M", days: 30 }, { key: "3M", days: 90 }, { key: "6M", days: 180 }, { key: "1A", days: 365 }] as const;
export type PeriodKey = (typeof PERIODS)[number]["key"];

export function delta(from: number | null | undefined, to: number | null | undefined): Delta | null {
  if (from == null || to == null || !Number.isFinite(from) || !Number.isFinite(to) || from === 0) return null;
  const abs = to - from, pct = (abs / from) * 100;
  return { abs, pct, dir: Math.abs(pct) < 0.005 ? "flat" : abs > 0 ? "up" : "down" };
}

export function periodStats(series: PtaxDay[]) {
  if (series.length === 0) return null;
  let hi = series[0], lo = series[0], sum = 0;
  for (const d of series) { if (d.sell > hi.sell) hi = d; if (d.sell < lo.sell) lo = d; sum += d.sell; }
  return { high: { v: hi.sell, date: hi.date }, low: { v: lo.sell, date: lo.date }, avg: sum / series.length, range: hi.sell - lo.sell, n: series.length };
}

/** Último dia com cotação em ou antes de `date` (fim de semana e feriado caem no pregão anterior). */
export function pickOnOrBefore(series: PtaxDay[], date: string): { row: PtaxDay; prev: PtaxDay | null; exact: boolean } | null {
  const sorted = [...series].sort((a, b) => a.date.localeCompare(b.date));
  let idx = -1;
  for (let i = 0; i < sorted.length; i++) if (sorted[i].date <= date) idx = i;
  if (idx < 0) return null;
  return { row: sorted[idx], prev: idx > 0 ? sorted[idx - 1] : null, exact: sorted[idx].date === date };
}

export const isIsoDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(new Date(v + "T12:00:00Z").getTime());
export const MIN_DATE = "2000-01-03";
