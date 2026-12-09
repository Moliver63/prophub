import { eq } from "drizzle-orm";
import { db } from "../../db";
import { quotesCache } from "../../schema";

/**
 * Cotações oficiais do Banco Central (API Olinda PTAX, pública, sem chave).
 * Cache em banco com TTL de 15 min e fallback para o último valor conhecido se o BCB cair.
 */
export const SYMBOLS = ["USD", "EUR", "GBP", "CHF", "JPY", "CAD", "AUD"] as const;
export interface Quote { symbol: string; buy: number | null; sell: number | null; refDate: string | null; source: string; stale: boolean }

const mmddyyyy = (d: Date) => `${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}-${d.getFullYear()}`;
const BASE = "https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata";

async function fetchFromBcb(symbol: string): Promise<Quote> {
  for (let back = 0; back < 8; back++) {
    const d = new Date(); d.setDate(d.getDate() - back);
    if ([0, 6].includes(d.getDay())) continue;
    const date = mmddyyyy(d);
    const url = symbol === "USD"
      ? `${BASE}/CotacaoDolarDia(dataCotacao=@dataCotacao)?@dataCotacao='${date}'&$format=json`
      : `${BASE}/CotacaoMoedaDia(moeda=@moeda,dataCotacao=@dataCotacao)?@moeda='${symbol}'&@dataCotacao='${date}'&$format=json`;
    const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) continue;
    const j = (await r.json()) as { value?: { cotacaoCompra: number; cotacaoVenda: number; dataHoraCotacao: string }[] };
    const row = j.value?.[j.value.length - 1];
    if (row) return { symbol, buy: row.cotacaoCompra, sell: row.cotacaoVenda, refDate: row.dataHoraCotacao?.slice(0, 10) ?? date, source: "BCB PTAX", stale: false };
  }
  throw new Error("PTAX indisponível");
}

/** Apenas desenvolvimento e testes: FX_REF_OVERRIDE="USD=5.40,EUR=5.85". Fica identificado na fonte da cotação. */
function devOverride(symbol: string): Quote | null {
  const raw = process.env.FX_REF_OVERRIDE; if (!raw) return null;
  const hit = raw.split(",").map((x) => x.split("=")).find(([k]) => k.trim() === symbol);
  const v = hit ? Number(hit[1]) : NaN;
  return Number.isFinite(v) ? { symbol, buy: v * 0.998, sell: v * 1.002, refDate: new Date().toISOString().slice(0, 10), source: "REFERÊNCIA MANUAL (desenvolvimento)", stale: false } : null;
}

export async function getQuote(symbol: string): Promise<Quote> {
  const over = devOverride(symbol); if (over) return over;
  const [cached] = await db.select().from(quotesCache).where(eq(quotesCache.symbol, symbol)).limit(1);
  const fresh = cached && Date.now() - new Date(cached.fetchedAt).getTime() < 15 * 60 * 1000;
  const asQuote = (c: typeof cached, stale: boolean): Quote => ({ symbol, buy: c.buy ? Number(c.buy) : null, sell: c.sell ? Number(c.sell) : null, refDate: c.refDate, source: c.source, stale });
  if (fresh) return asQuote(cached, false);
  try {
    const q = await fetchFromBcb(symbol);
    const row = { symbol, buy: String(q.buy), sell: String(q.sell), refDate: q.refDate, source: q.source, fetchedAt: new Date() };
    if (cached) await db.update(quotesCache).set(row).where(eq(quotesCache.symbol, symbol));
    else await db.insert(quotesCache).values(row);
    return q;
  } catch {
    if (cached) return asQuote(cached, true);
    return { symbol, buy: null, sell: null, refDate: null, source: "indisponível", stale: true };
  }
}
export const getQuotes = (symbols: readonly string[] = SYMBOLS.slice(0, 4)) => Promise.all(symbols.map(getQuote));

const histCache = new Map<string, { at: number; closes: number[]; last: string | null }>();
/** Fechamentos diários da PTAX dos últimos N dias corridos. Vazio se o BCB estiver indisponível. */
export async function getHistory(symbol: string, days = 150): Promise<{ closes: number[]; last: string | null }> {
  const c = histCache.get(symbol);
  if (c && Date.now() - c.at < 6 * 3600 * 1000) return c;
  const end = new Date(), start = new Date(Date.now() - days * 86400000);
  const url = symbol === "USD"
    ? `${BASE}/CotacaoDolarPeriodo(dataInicial=@dataInicial,dataFinalCotacao=@dataFinalCotacao)?@dataInicial='${mmddyyyy(start)}'&@dataFinalCotacao='${mmddyyyy(end)}'&$format=json&$top=2000`
    : `${BASE}/CotacaoMoedaPeriodo(moeda=@moeda,dataInicial=@dataInicial,dataFinalCotacao=@dataFinalCotacao)?@moeda='${symbol}'&@dataInicial='${mmddyyyy(start)}'&@dataFinalCotacao='${mmddyyyy(end)}'&$format=json&$top=3000`;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error("bcb");
    const j = (await r.json()) as { value?: { cotacaoVenda: number; dataHoraCotacao: string; tipoBoletim?: string }[] };
    const byDay = new Map<string, number>();
    for (const row of j.value ?? []) { const d = row.dataHoraCotacao.slice(0, 10); if (!row.tipoBoletim || row.tipoBoletim === "Fechamento" || !byDay.has(d)) byDay.set(d, row.cotacaoVenda); }
    const days2 = [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b));
    const out = { at: Date.now(), closes: days2.map(([, v]) => v), last: days2.at(-1)?.[0] ?? null };
    histCache.set(symbol, out); return out;
  } catch { return { closes: [], last: null }; }
}
