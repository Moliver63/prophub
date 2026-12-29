import { eq, like } from "drizzle-orm";
import { db } from "../../db";
import { quotesCache } from "../../schema";
import type { PtaxReference } from "../../../shared/calcbase";

/**
 * Cotações oficiais do Banco Central (API Olinda PTAX, pública, sem chave).
 * Cache em banco com TTL de 15 min e fallback para o último valor conhecido se o BCB cair.
 */
export const SYMBOLS = ["USD", "EUR", "GBP", "CHF", "JPY", "CAD", "AUD"] as const;
/** refAt: data e hora do boletim do BCB ("2026-12-11 13:09"), quando o BCB informa. */
export interface Quote { symbol: string; buy: number | null; sell: number | null; refDate: string | null; refAt?: string | null; source: string; stale: boolean }

const mmddyyyy = (d: Date) => `${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}-${d.getFullYear()}`;
const BASE = "https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata";

/** startBack 1 = começa no dia anterior (D-1): pega o último boletim, o de fechamento, do dia útil anterior. */
async function fetchFromBcb(symbol: string, startBack = 0): Promise<Quote> {
  for (let back = startBack; back < startBack + 8; back++) {
    // dia de Brasília: depois das 21h o servidor (UTC) já está no dia seguinte
    const d = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" })); d.setDate(d.getDate() - back);
    if ([0, 6].includes(d.getDay())) continue;
    const date = mmddyyyy(d);
    const url = symbol === "USD"
      ? `${BASE}/CotacaoDolarDia(dataCotacao=@dataCotacao)?@dataCotacao='${date}'&$format=json`
      : `${BASE}/CotacaoMoedaDia(moeda=@moeda,dataCotacao=@dataCotacao)?@moeda='${symbol}'&@dataCotacao='${date}'&$format=json`;
    const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) continue;
    const j = (await r.json()) as { value?: { cotacaoCompra: number; cotacaoVenda: number; dataHoraCotacao: string }[] };
    const row = j.value?.[j.value.length - 1];
    if (row) return { symbol, buy: row.cotacaoCompra, sell: row.cotacaoVenda, refDate: row.dataHoraCotacao?.slice(0, 10) ?? date, refAt: row.dataHoraCotacao ? row.dataHoraCotacao.slice(0, 16) : null, source: "BCB PTAX", stale: false };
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
  return cachedQuote(symbol, symbol, 0);
}

/**
 * Referência da consulta de câmbio, conforme a Base de cálculo: "d1" (padrão) é a PTAX de fechamento
 * do dia útil anterior; "dia" é a mais recente do dia. O cache de D-1 fica numa chave própria.
 */
export async function getReferenceQuote(symbol: string, ref: PtaxReference): Promise<Quote> {
  if (ref === "dia") return getQuote(symbol);
  const q = await cachedQuote(symbol, `${symbol}@D1`, 1);
  return { ...q, symbol, source: q.source === "BCB PTAX" ? "BCB PTAX D-1" : q.source };
}

async function cachedQuote(symbol: string, key: string, startBack: number): Promise<Quote> {
  const over = devOverride(symbol); if (over) return over;
  const [cached] = await db.select().from(quotesCache).where(eq(quotesCache.symbol, key)).limit(1);
  const fresh = cached && Date.now() - new Date(cached.fetchedAt).getTime() < 15 * 60 * 1000;
  const asQuote = (c: typeof cached, stale: boolean): Quote => ({ symbol, buy: c.buy ? Number(c.buy) : null, sell: c.sell ? Number(c.sell) : null, refDate: c.refDate, refAt: c.refAt ?? null, source: c.source, stale });
  if (fresh) return asQuote(cached, false);
  try {
    const q = await fetchFromBcb(symbol, startBack);
    const row = { symbol: key, buy: String(q.buy), sell: String(q.sell), refDate: q.refDate, refAt: q.refAt ?? null, source: q.source, fetchedAt: new Date() };
    if (cached) await db.update(quotesCache).set(row).where(eq(quotesCache.symbol, key));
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

/* ---------- Painel PTAX: série por período, boletins do dia e consulta por data ---------- */
import { delta, periodStats, pickOnOrBefore, isIsoDate, MIN_DATE, type PtaxDay } from "../../../shared/ptaxstats";

export interface Bulletin { time: string; label: string; buy: number; sell: number }
export interface DayRow extends PtaxDay { bulletins: Bulletin[] }
const iso = (d: Date) => d.toISOString().slice(0, 10);
const bcbDate = (isoDate: string) => `${isoDate.slice(5, 7)}-${isoDate.slice(8, 10)}-${isoDate.slice(0, 4)}`;

/** Série sintética e determinística, só para desenvolvimento e testes (FX_REF_OVERRIDE definido). */
function devSeries(symbol: string, start: string, end: string): DayRow[] | null {
  const raw = process.env.FX_REF_OVERRIDE; if (!raw) return null;
  const hit = raw.split(",").map((x) => x.split("=")).find(([k]) => k.trim() === symbol);
  const base = hit ? Number(hit[1]) : NaN; if (!Number.isFinite(base)) return null;
  const rows: DayRow[] = [];
  const t0 = new Date(start + "T12:00:00Z").getTime(), t1 = new Date(end + "T12:00:00Z").getTime();
  for (let t = t0; t <= t1; t += 86400000) {
    const d = new Date(t); if ([0, 6].includes(d.getUTCDay())) continue;
    const k = Math.floor(t / 86400000) + [...symbol].reduce((a, c) => a + c.charCodeAt(0), 0) * 3;
    const wave = Math.sin(k / 6) * 0.09 + Math.sin(k / 2.3) * 0.035 + Math.cos(k / 17) * 0.12;
    const close = base * (1 + wave / 5.4);
    const labels = ["Abertura", "Intermediário", "Intermediário", "Intermediário", "Fechamento"], hours = ["10:09", "11:06", "12:07", "13:06", "13:09"];
    const bulletins = labels.map((label, i) => { const v = close * (1 + (Math.sin(k + i * 1.7) * 0.0025) * (4 - i) / 4); return { time: hours[i], label, buy: +(v * 0.9993).toFixed(4), sell: +v.toFixed(4) }; });
    const last = bulletins[4]; rows.push({ date: iso(d), buy: last.buy, sell: last.sell, bulletins });
  }
  return rows;
}

const periodCache = new Map<string, { at: number; rows: DayRow[] }>();
async function fetchPeriod(symbol: string, start: string, end: string): Promise<DayRow[]> {
  const dev = devSeries(symbol, start, end); if (dev) return dev;
  const key = `${symbol}|${start}|${end}`;
  const c = periodCache.get(key);
  if (c && Date.now() - c.at < 15 * 60 * 1000) return c.rows;
  const a = bcbDate(start), b = bcbDate(end);
  const url = symbol === "USD"
    ? `${BASE}/CotacaoDolarPeriodo(dataInicial=@dataInicial,dataFinalCotacao=@dataFinalCotacao)?@dataInicial='${a}'&@dataFinalCotacao='${b}'&$format=json&$top=5000`
    : `${BASE}/CotacaoMoedaPeriodo(moeda=@moeda,dataInicial=@dataInicial,dataFinalCotacao=@dataFinalCotacao)?@moeda='${symbol}'&@dataInicial='${a}'&@dataFinalCotacao='${b}'&$format=json&$top=5000`;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error("bcb");
    const j = (await r.json()) as { value?: { cotacaoCompra: number; cotacaoVenda: number; dataHoraCotacao: string; tipoBoletim?: string }[] };
    const byDay = new Map<string, Bulletin[]>();
    for (const x of j.value ?? []) {
      const d = x.dataHoraCotacao.slice(0, 10);
      const list = byDay.get(d) ?? []; list.push({ time: x.dataHoraCotacao.slice(11, 16), label: x.tipoBoletim ?? "Boletim", buy: x.cotacaoCompra, sell: x.cotacaoVenda }); byDay.set(d, list);
    }
    const rows: DayRow[] = [...byDay.entries()].sort(([x], [y]) => x.localeCompare(y)).map(([date, bulletins]) => {
      bulletins.sort((p, q) => p.time.localeCompare(q.time));
      const close = bulletins.find((x) => x.label.startsWith("Fechamento")) ?? bulletins[bulletins.length - 1];
      return { date, buy: close.buy, sell: close.sell, bulletins };
    });
    periodCache.set(key, { at: Date.now(), rows });
    return rows;
  } catch {
    if (c) return c.rows; // BCB fora do ar: mostra a última leitura conhecida
    throw new Error("PTAX indisponível");
  }
}

const SOURCE = () => (process.env.FX_REF_OVERRIDE ? "REFERÊNCIA MANUAL (desenvolvimento)" : "BCB PTAX");

/** Dados do painel: série do período, último dia com boletins, variação do dia e do período. */
export async function getPanel(symbol: string, days: number) {
  const end = new Date(), start = new Date(Date.now() - (days + 6) * 86400000);
  try {
    const all = await fetchPeriod(symbol, iso(start), iso(end));
    if (all.length === 0) return { available: false as const, symbol, source: SOURCE() };
    const cut = iso(new Date(Date.now() - days * 86400000));
    const rows = all.filter((r) => r.date >= cut); const series = rows.length >= 2 ? rows : all.slice(-2);
    const last = all[all.length - 1], prev = all.length > 1 ? all[all.length - 2] : null;
    return {
      available: true as const, symbol, source: SOURCE(), refDate: last.date,
      series: series.map(({ date, buy, sell }) => ({ date, buy, sell })),
      last: { date: last.date, buy: last.buy, sell: last.sell, bulletins: last.bulletins },
      prev: prev ? { date: prev.date, sell: prev.sell } : null,
      day: delta(prev?.sell, last.sell),
      period: { change: delta(series[0].sell, last.sell), stats: periodStats(series.map(({ date, buy, sell }) => ({ date, buy, sell }))) },
    };
  } catch { return { available: false as const, symbol, source: "indisponível" }; }
}

/** Consulta por data. Fim de semana e feriado retornam o pregão anterior, avisando. */
export async function getOnDate(symbol: string, date: string) {
  if (!isIsoDate(date)) return { ok: false as const, error: "Data inválida." };
  const today = iso(new Date());
  if (date > today) return { ok: false as const, error: "A PTAX de uma data futura ainda não existe." };
  if (date < MIN_DATE) return { ok: false as const, error: "Consulta disponível a partir de 03/01/2000." };
  const start = iso(new Date(new Date(date + "T12:00:00Z").getTime() - 10 * 86400000));
  try {
    const rows = await fetchPeriod(symbol, start, date);
    const hit = pickOnOrBefore(rows, date);
    if (!hit) return { ok: false as const, error: "Sem cotação encontrada nesse período." };
    const full = rows.find((r) => r.date === hit.row.date)!;
    return { ok: true as const, symbol, requested: date, date: hit.row.date, exact: hit.exact, buy: hit.row.buy, sell: hit.row.sell, bulletins: full.bulletins, prevDate: hit.prev?.date ?? null, day: delta(hit.prev?.sell, hit.row.sell), source: SOURCE() };
  } catch { return { ok: false as const, error: "O Banco Central não respondeu agora. Tente de novo em instantes." }; }
}

/** PTAX de fechamento de dois dias úteis para trás. Dia útil é dia com boletim do Banco Central: feriado não conta. */
export interface PtaxD2 { buy: number; sell: number; date: string }
/** Penúltimo dia com boletim antes de hoje: o último é D-1, o anterior é D-2. */
export const pickD2 = <T extends { date: string }>(rows: T[], today: string): T | null => rows.filter((r) => r.date < today).sort((a, b) => a.date.localeCompare(b.date)).at(-2) ?? null;
export async function getPtaxD2(symbol: string, now = new Date()): Promise<PtaxD2 | null> {
  const today = now.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const back = (n: number) => iso(new Date(new Date(today + "T12:00:00Z").getTime() - n * 86400000));
  const key = `${symbol}@D2:${today}`; // muda com o dia: nunca serve uma leitura de outra data
  const dev = !!process.env.FX_REF_OVERRIDE;
  if (!dev) {
    const [c] = await db.select().from(quotesCache).where(eq(quotesCache.symbol, key)).limit(1);
    if (c?.buy && c.sell && c.refDate) return { buy: Number(c.buy), sell: Number(c.sell), date: c.refDate };
  }
  try {
    const hit = pickD2(await fetchPeriod(symbol, back(15), back(1)), today); if (!hit) return null;
    if (!dev) await db.delete(quotesCache).where(like(quotesCache.symbol, `${symbol}@D2:%`));
    if (!dev) await db.insert(quotesCache).values({ symbol: key, buy: String(hit.buy), sell: String(hit.sell), refDate: hit.date, source: "BCB PTAX D-2", fetchedAt: new Date() }).onConflictDoNothing();
    return { buy: hit.buy, sell: hit.sell, date: hit.date };
  } catch { return null; }
}
/** Lado da PTAX no sentido da operação, como no resto do site: venda na remessa, compra no recebimento. */
export const ptaxSide = (q: { buy: number; sell: number } | null, direction: string) => (q ? (direction === "saida" ? q.sell : q.buy) : null);

/** Faixa de cotações: último fechamento e variação contra o dia anterior, de todas as moedas. */
export async function getTicker() {
  const all = await Promise.all(SYMBOLS.map((sym) => getPanel(sym, 7)));
  return all.flatMap((x) => (x.available ? [{ symbol: x.symbol, sell: x.last.sell, buy: x.last.buy, refDate: x.last.date, refTime: x.last.bulletins?.at(-1)?.time ?? null, day: x.day, source: x.source }] : []));
}
