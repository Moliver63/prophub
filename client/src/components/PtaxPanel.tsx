import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import { trpc } from "../lib/trpc";
import { PERIODS, type PeriodKey } from "@shared/ptaxstats";

const SYMBOLS = ["USD", "EUR", "GBP", "CHF", "JPY", "CAD", "AUD"] as const;
const NAMES: Record<string, string> = { USD: "Dólar", EUR: "Euro", GBP: "Libra", CHF: "Franco suíço", JPY: "Iene", CAD: "Dólar canadense", AUD: "Dólar australiano" };
const n4 = (v: number) => v.toLocaleString("pt-BR", { minimumFractionDigits: 4, maximumFractionDigits: 4 });
const n2 = (v: number) => v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const sgn = (v: number) => (v > 0 ? "+" : v < 0 ? "−" : "");
const dBR = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const dShort = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
type Dir = "up" | "down" | "flat";
const ARROW: Record<Dir, string> = { up: "▲", down: "▼", flat: "■" };
const WORD: Record<Dir, string> = { up: "em alta", down: "em queda", flat: "estável" };
const todayIso = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };

/** Variação com cor, seta e texto: a cor nunca é o único sinal. */
function Change({ d, suffix }: { d: { abs: number; pct: number; dir: Dir } | null | undefined; suffix?: string }) {
  if (!d) return <span className="pt-chg flat">sem variação</span>;
  return <span className={`pt-chg ${d.dir}`}><span aria-hidden="true">{ARROW[d.dir]}</span><span className="sr">{WORD[d.dir]}, </span>{sgn(d.abs)}R$ {n4(Math.abs(d.abs))} ({sgn(d.pct)}{n2(Math.abs(d.pct))}%){suffix && <span className="pt-suf"> {suffix}</span>}</span>;
}

function smoothPath(pts: [number, number][]) {
  if (pts.length < 2) return "";
  let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] ?? p2;
    const c1: [number, number] = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2: [number, number] = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
  }
  return d;
}

function Chart({ series, dir, symbol }: { series: { date: string; sell: number }[]; dir: Dir; symbol: string }) {
  const W = 340, H = 150, PX = 8, PT = 14, PB = 18;
  const [hover, setHover] = useState<number | null>(null);
  const ref = useRef<SVGSVGElement>(null);
  const { pts, min, max } = useMemo(() => {
    const vals = series.map((s) => s.sell); const lo = Math.min(...vals), hi = Math.max(...vals); const pad = (hi - lo || hi * 0.002) * 0.15;
    const min = lo - pad, max = hi + pad;
    const pts = series.map((s, i): [number, number] => [PX + (i / Math.max(series.length - 1, 1)) * (W - PX * 2), PT + (1 - (s.sell - min) / (max - min)) * (H - PT - PB)]);
    return { pts, min, max };
  }, [series]);
  const line = smoothPath(pts); const area = `${line} L${pts.at(-1)![0]},${H - PB} L${pts[0][0]},${H - PB} Z`;
  const idx = hover ?? series.length - 1; const cur = series[idx]; const prev = series[idx - 1];
  const at = (clientX: number) => { const r = ref.current!.getBoundingClientRect(); const x = ((clientX - r.left) / r.width) * W; return Math.max(0, Math.min(series.length - 1, Math.round(((x - PX) / (W - PX * 2)) * (series.length - 1)))); };
  const dd = prev ? { abs: cur.sell - prev.sell, pct: ((cur.sell - prev.sell) / prev.sell) * 100, dir: (cur.sell > prev.sell ? "up" : cur.sell < prev.sell ? "down" : "flat") as Dir } : null;
  const gid = `g-${symbol}-${dir}`;
  return (
    <div className="pt-chart">
      <div className="pt-tip" aria-live="polite">
        <b>{dBR(cur.date)}</b><span>R$ {n4(cur.sell)}</span>{dd && <Change d={dd} suffix="no dia" />}
      </div>
      <svg ref={ref} viewBox={`0 0 ${W} ${H}`} role="img" tabIndex={0}
        aria-label={`Gráfico da PTAX de ${NAMES[symbol]}, de ${dBR(series[0].date)} a ${dBR(series.at(-1)!.date)}: de R$ ${n4(series[0].sell)} para R$ ${n4(series.at(-1)!.sell)}. Use as setas para percorrer os dias.`}
        onPointerMove={(e) => setHover(at(e.clientX))} onPointerDown={(e) => setHover(at(e.clientX))} onPointerLeave={() => setHover(null)}
        onKeyDown={(e) => { if (e.key === "ArrowLeft") { e.preventDefault(); setHover(Math.max(0, idx - 1)); } else if (e.key === "ArrowRight") { e.preventDefault(); setHover(Math.min(series.length - 1, idx + 1)); } else if (e.key === "Escape") setHover(null); }}
        onBlur={() => setHover(null)}>
        <defs><linearGradient id={gid} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--pt-c)" stopOpacity=".38" /><stop offset="1" stopColor="var(--pt-c)" stopOpacity="0" /></linearGradient></defs>
        {[0.25, 0.5, 0.75].map((f) => <line key={f} x1={PX} x2={W - PX} y1={PT + f * (H - PT - PB)} y2={PT + f * (H - PT - PB)} className="pt-grid" />)}
        <path d={area} fill={`url(#${gid})`} /><path d={line} className="pt-line" />
        <line x1={pts[idx][0]} x2={pts[idx][0]} y1={PT - 6} y2={H - PB} className="pt-cross" />
        <circle cx={pts[idx][0]} cy={pts[idx][1]} r="5.5" className="pt-dot" />
        <text x={PX} y={H - 3} className="pt-axis">{dShort(series[0].date)}</text>
        <text x={W - PX} y={H - 3} className="pt-axis" textAnchor="end">{dShort(series.at(-1)!.date)}</text>
        <text x={W - PX} y={PT - 3} className="pt-axis" textAnchor="end">{n4(max)}</text>
        <text x={PX} y={PT - 3} className="pt-axis">{n4(min)}</text>
      </svg>
    </div>
  );
}

export default function PtaxPanel() {
  const [loc] = useLocation();
  const [open, setOpen] = useState(false);
  const [symbol, setSymbol] = useState<(typeof SYMBOLS)[number]>("USD");
  const [period, setPeriod] = useState<PeriodKey>("1M");
  const [date, setDate] = useState(""), [asked, setAsked] = useState("");
  const [amount, setAmount] = useState("1000"), [toBrl, setToBrl] = useState(true);
  const [copied, setCopied] = useState(false);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const panelRef = useRef<HTMLDivElement>(null), fabRef = useRef<HTMLButtonElement>(null), closeRef = useRef<HTMLButtonElement>(null);
  const days = PERIODS.find((p) => p.key === period)!.days;

  // Botão fechado só precisa do dólar da semana. Aberto, busca o período e atualiza a cada minuto.
  const mini = trpc.public.ptaxPanel.useQuery({ symbol: "USD", days: 7 }, { refetchInterval: 5 * 60_000, staleTime: 60_000 });
  const main = trpc.public.ptaxPanel.useQuery({ symbol, days }, { enabled: open, refetchInterval: 60_000, staleTime: 30_000 });
  const onDate = trpc.public.ptaxOn.useQuery({ symbol, date: asked }, { enabled: open && !!asked, staleTime: 5 * 60_000 });

  const flash = useRef<{ v: number | null; cls: string }>({ v: null, cls: "" });
  const sell = main.data?.available ? main.data.last.sell : null;
  if (sell != null && flash.current.v != null && sell !== flash.current.v) flash.current.cls = sell > flash.current.v ? "fl-up" : "fl-down";
  useEffect(() => { if (sell != null) flash.current.v = sell; }, [sell]);

  useEffect(() => { try { const raw = localStorage.getItem("ph_ptax_pos"); if (raw) setPos(JSON.parse(raw)); } catch { /* sem storage */ } }, []);
  const wasOpen = useRef(false);
  // Ao abrir o foco vai para o painel; ao fechar volta ao botão (que só existe depois de fechar).
  useEffect(() => { if (open) closeRef.current?.focus(); else if (wasOpen.current) fabRef.current?.focus(); wasOpen.current = open; }, [open]);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); fabRef.current?.focus(); } };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  }, [open]);

  if (loc.startsWith("/entrar") || loc.startsWith("/convite")) return null;

  const m = mini.data?.available ? mini.data : null;
  const miniDir: Dir = m?.day?.dir ?? "flat";
  const d = main.data?.available ? main.data : null;
  const periodDir: Dir = d?.period.change?.dir ?? "flat";
  const trend: Dir = open ? periodDir : miniDir;

  const startDrag = (e: React.PointerEvent) => {
    if (window.innerWidth < 640 || (e.target as HTMLElement).closest("button, input, select, a")) return;
    const el = panelRef.current!; const r = el.getBoundingClientRect(); const dx = e.clientX - r.left, dy = e.clientY - r.top;
    const mv = (ev: PointerEvent) => setPos({ x: Math.max(8, Math.min(window.innerWidth - r.width - 8, ev.clientX - dx)), y: Math.max(8, Math.min(window.innerHeight - 80, ev.clientY - dy)) });
    const up = () => { window.removeEventListener("pointermove", mv); window.removeEventListener("pointerup", up); setPos((p) => { try { if (p) localStorage.setItem("ph_ptax_pos", JSON.stringify(p)); } catch { /* ok */ } return p; }); };
    window.addEventListener("pointermove", mv); window.addEventListener("pointerup", up);
  };
  const resetPos = () => { setPos(null); try { localStorage.removeItem("ph_ptax_pos"); } catch { /* ok */ } };
  const copy = async () => { if (sell == null) return; try { await navigator.clipboard.writeText(n4(sell)); setCopied(true); setTimeout(() => setCopied(false), 1600); } catch { /* sem permissão */ } };

  const amt = Number(amount.replace(/\./g, "").replace(",", "."));
  const conv = sell != null && Number.isFinite(amt) && amt >= 0 ? (toBrl ? amt * sell : amt / sell) : null;
  const style = pos && open ? { left: pos.x, top: pos.y, right: "auto", bottom: "auto" } : undefined;

  return (
    <>
      {!open && (
        <button ref={fabRef} type="button" className={`pt-fab ${miniDir}`} onClick={() => setOpen(true)} aria-expanded="false" aria-controls="pt-panel"
          aria-label={m ? `Abrir painel PTAX. Dólar a R$ ${n4(m.last.sell)}, ${WORD[miniDir]}.` : "Abrir painel PTAX"}>
          <span className="pt-live" aria-hidden="true" />
          <span className="pt-fab-sym">USD</span>
          {m ? <><b className="pt-fab-val">{n4(m.last.sell)}</b><span className={`pt-fab-chg ${miniDir}`} aria-hidden="true">{ARROW[miniDir]} {m.day ? `${n2(Math.abs(m.day.pct))}%` : ""}</span></> : <span className="pt-fab-val muted-v">{mini.isLoading ? "…" : "PTAX"}</span>}
        </button>
      )}
      {open && (
        <div id="pt-panel" ref={panelRef} className={`pt-panel ${trend}`} role="dialog" aria-label="Painel de cotação PTAX" style={style}>
          <div className="pt-head" onPointerDown={startDrag} onDoubleClick={resetPos} title="Arraste para mover. Duplo clique volta ao canto.">
            <div><span className="pt-eyebrow"><span className="pt-live" aria-hidden="true" />PTAX · Banco Central</span><h2 className="pt-title">{NAMES[symbol]} <span>{symbol}/BRL</span></h2></div>
            <button ref={closeRef} type="button" className="pt-x" onClick={() => { setOpen(false); fabRef.current?.focus(); }} aria-label="Fechar painel">×</button>
          </div>
          <div className="pt-body">
            <div className="pt-tabs" role="tablist" aria-label="Moeda">
              {SYMBOLS.map((s) => <button key={s} role="tab" type="button" aria-selected={s === symbol} className={s === symbol ? "on" : ""} onClick={() => { setSymbol(s); setAsked(""); }}>{s}</button>)}
            </div>

            {main.isLoading && <div className="pt-skel" aria-busy="true" aria-label="Carregando cotação"><i /><i /><i /></div>}
            {!main.isLoading && !d && <p className="pt-empty">A PTAX do Banco Central está indisponível agora. Tente de novo em instantes.</p>}
            {d && <>
              <div className="pt-price" aria-live="polite">
                <div key={d.last.sell} className={`pt-big ${flash.current.cls}`}><span className="cur">R$</span>{n4(d.last.sell)}</div>
                <div className="pt-sub">Venda · compra R$ {n4(d.last.buy)} · ref. {dBR(d.last.date)}</div>
                <Change d={d.day} suffix="vs dia anterior" />
              </div>

              <div className="pt-seg" role="group" aria-label="Período do gráfico">
                {PERIODS.map((p) => <button key={p.key} type="button" aria-pressed={p.key === period} className={p.key === period ? "on" : ""} onClick={() => setPeriod(p.key)}>{p.key}</button>)}
              </div>
              {d.series.length >= 2 ? <Chart series={d.series} dir={periodDir} symbol={symbol} /> : <p className="pt-empty">Poucos dias de cotação neste período.</p>}
              <div className="pt-period"><span>No período</span><Change d={d.period.change} /></div>

              {d.period.stats && <dl className="pt-stats">
                <div><dt>Máxima</dt><dd>R$ {n4(d.period.stats.high.v)}<small>{dShort(d.period.stats.high.date)}</small></dd></div>
                <div><dt>Mínima</dt><dd>R$ {n4(d.period.stats.low.v)}<small>{dShort(d.period.stats.low.date)}</small></dd></div>
                <div><dt>Média</dt><dd>R$ {n4(d.period.stats.avg)}<small>{d.period.stats.n} dias</small></dd></div>
                <div><dt>Amplitude</dt><dd>R$ {n4(d.period.stats.range)}<small>máx − mín</small></dd></div>
              </dl>}

              <section className="pt-sec" aria-labelledby="pt-q">
                <h3 id="pt-q">Consultar uma data</h3>
                <form className="pt-form" onSubmit={(e) => { e.preventDefault(); if (date) setAsked(date); }}>
                  <input type="date" value={date} min="2000-01-03" max={todayIso()} onChange={(e) => setDate(e.target.value)} aria-label="Data da cotação" required />
                  <button type="submit" className="pt-btn" disabled={!date}>Consultar</button>
                </form>
                {asked && onDate.isFetching && <p className="pt-note">Buscando…</p>}
                {asked && !onDate.isFetching && onDate.data && (onDate.data.ok ? (
                  <div className="pt-result" role="status">
                    {!onDate.data.exact && <p className="pt-note warn">Não há PTAX em {dBR(onDate.data.requested)} (fim de semana ou feriado). Mostrando o pregão de {dBR(onDate.data.date)}.</p>}
                    <div className="pt-res-row"><b>{dBR(onDate.data.date)}</b><span>Venda R$ {n4(onDate.data.sell)}</span><span>Compra R$ {n4(onDate.data.buy)}</span></div>
                    <Change d={onDate.data.day} suffix={onDate.data.prevDate ? `vs ${dShort(onDate.data.prevDate)}` : ""} />
                    {d && onDate.data.sell > 0 && <p className="pt-note">Hoje está {(() => { const x = ((d.last.sell - onDate.data.sell) / onDate.data.sell) * 100; return `${sgn(x) || ""}${n2(Math.abs(x))}%`; })()} em relação a essa data.</p>}
                  </div>
                ) : <p className="pt-note warn" role="alert">{onDate.data.error}</p>)}
              </section>

              <details className="pt-sec">
                <summary>Boletins de {dBR(d.last.date)}</summary>
                <ul className="pt-bul">{d.last.bulletins.map((b, i) => <li key={i}><span>{b.time}</span><em>{b.label}</em><b>R$ {n4(b.sell)}</b></li>)}</ul>
              </details>

              <section className="pt-sec" aria-labelledby="pt-c">
                <h3 id="pt-c">Conversor rápido</h3>
                <div className="pt-conv">
                  <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label={`Valor em ${toBrl ? symbol : "reais"}`} />
                  <button type="button" className="pt-swap" onClick={() => setToBrl(!toBrl)} aria-label="Inverter conversão">{toBrl ? `${symbol} → BRL` : `BRL → ${symbol}`}</button>
                  <output className="pt-conv-out">{conv != null ? `${toBrl ? "R$ " : symbol + " "}${n2(conv)}` : "—"}</output>
                </div>
              </section>

              <div className="pt-foot">
                <button type="button" className="pt-btn ghost" onClick={copy}>{copied ? "Copiado" : `Copiar ${n4(d.last.sell)}`}</button>
                <span>Referência oficial do Banco Central. Não é cotação comercial executável.</span>
              </div>
            </>}
          </div>
        </div>
      )}
    </>
  );
}
