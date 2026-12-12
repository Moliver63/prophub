import { useLayoutEffect, useRef, useState } from "react";
import { trpc } from "../lib/trpc";

const n4 = (v: number) => v.toLocaleString("pt-BR", { minimumFractionDigits: 4, maximumFractionDigits: 4 });
const n2 = (v: number) => v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const NAMES: Record<string, string> = { USD: "Dólar", EUR: "Euro", GBP: "Libra", CHF: "Franco suíço", JPY: "Iene", CAD: "Dólar canadense", AUD: "Dólar australiano" };
type Dir = "up" | "down" | "flat";
const ARROW: Record<Dir, string> = { up: "▲", down: "▼", flat: "■" };
const WORD: Record<Dir, string> = { up: "em alta", down: "em queda", flat: "estável" };
const SPEED = 52; // pixels por segundo, leitura confortável
const COPIES = 4; // 4 cópias deslizando 25%: sem vão mesmo em telas largas

/** Ticker de cotações no padrão de mercado: rola da direita para a esquerda, pausa ao passar o mouse ou focar, com botão de pausa. */
export default function PtaxTicker({ variant = "public" }: { variant?: "public" | "admin" }) {
  const q = trpc.public.ticker.useQuery(undefined, { refetchInterval: 5 * 60_000, staleTime: 60_000 });
  const items = q.data ?? [];
  const [paused, setPaused] = useState(false);
  const [dur, setDur] = useState(40);
  const setRef = useRef<HTMLUListElement>(null);
  useLayoutEffect(() => { const w = setRef.current?.scrollWidth; if (w) setDur(Math.max(12, w / SPEED)); }, [items.length]);
  const open = (symbol: string) => window.dispatchEvent(new CustomEvent("ptax:open", { detail: { symbol } }));
  const ref = items[0]?.refDate ? items[0].refDate.split("-").reverse().join("/") + (items[0].refTime ? ` ${items[0].refTime}` : "") : "";

  const row = (copy: number) => items.map((x) => {
    const dir: Dir = x.day?.dir ?? "flat";
    const label = `${NAMES[x.symbol]} ${x.symbol}, R$ ${n4(x.sell)}, ${x.day ? `${WORD[dir]} ${n2(Math.abs(x.day.pct))}%` : "sem variação"}. Abrir painel.`;
    return (
      <li key={`${copy}-${x.symbol}`} aria-hidden={copy > 0 || undefined}>
        <button type="button" className={`mq-item ${dir}`} onClick={() => open(x.symbol)} aria-label={copy === 0 ? label : undefined} tabIndex={copy === 0 ? 0 : -1} title={x.day ? `${x.symbol}/BRL ${n4(x.sell)} · ${dir === "up" ? "+" : dir === "down" ? "−" : ""}R$ ${n4(Math.abs(x.day.abs))} no dia` : undefined}>
          <b>{x.symbol}</b><span className="mq-val">{n4(x.sell)}</span>
          <span className="mq-chg" aria-hidden="true">{ARROW[dir]} {x.day ? `${n2(Math.abs(x.day.pct))}%` : "—"}</span>
        </button>
      </li>
    );
  });

  return (
    <div className={`mq ${variant} ${paused ? "paused" : ""}`} role="region" aria-label="Cotações PTAX do Banco Central, em rolagem. Há um botão para pausar.">
      {q.isLoading && <div className="mq-state" aria-busy="true">Carregando cotações…</div>}
      {!q.isLoading && items.length === 0 && <div className="mq-state">PTAX do Banco Central indisponível no momento.</div>}
      {items.length > 0 && (
        <>
          <div className="mq-viewport">
            <div className="mq-track" style={{ ["--mq-dur" as string]: `${dur}s` }}>
              <ul className="mq-set" ref={setRef}>{row(0)}</ul>
              {Array.from({ length: COPIES - 1 }, (_, i) => <ul className="mq-set" key={i + 1} aria-hidden="true">{row(i + 1)}</ul>)}
            </div>
          </div>
          <button type="button" className="mq-pause" onClick={() => setPaused(!paused)} aria-pressed={paused} aria-label={paused ? "Retomar rolagem das cotações" : "Pausar rolagem das cotações"} title={paused ? "Retomar" : "Pausar"}>{paused ? "▶" : "❚❚"}</button>
          <span className="mq-tag" title="Referência oficial de fechamento. Não é cotação comercial executável.">PTAX · Banco Central · ref. {ref}</span>
        </>
      )}
    </div>
  );
}
