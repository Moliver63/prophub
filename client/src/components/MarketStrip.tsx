import { useEffect, useRef, useState } from "react";
import PtaxTicker from "./PtaxTicker";

const MARKET = "https://br.tradingview.com/markets/";
const SETTINGS = {
  symbols: [
    ["BMFBOVESPA:IBOV", "Ibovespa"], ["FOREXCOM:NSXUSD", "US 100 (CFD)"], ["FX_IDC:USDBRL", "USD/BRL"],
    ["TVC:UKOIL", "Brent"], ["FX_IDC:EURBRL", "EUR/BRL"], ["FX_IDC:EURUSD", "EUR/USD"],
    ["TVC:SPX", "S&P 500"], ["BMFBOVESPA:PETR4", "Petrobras PN"], ["BMFBOVESPA:VALE3", "Vale ON"],
  ].map(([proName, title]) => ({ proName, title })),
  showSymbolLogo: false, isTransparent: true, colorTheme: "dark", width: "100%", height: 72,
};
const SRC = "https://www.tradingview-widget.com/embed-widget/tickers/?locale=br#" + encodeURIComponent(JSON.stringify(SETTINGS));
type State = "loading" | "ready" | "unavailable";

/**
 * Faixa de cotações fixa no topo, igual à do CRM de origem: cotações do TradingView passando da direita
 * para a esquerda, com botão de pausa. Se o serviço não responder, mostra a PTAX do Banco Central.
 */
export default function MarketStrip() {
  const [mode, setMode] = useState<"online" | "ptax">("online");
  const [state, setState] = useState<State>(typeof navigator !== "undefined" && navigator.onLine === false ? "unavailable" : "loading");
  const [paused, setPaused] = useState(false);
  const loaded = useRef(0);

  useEffect(() => {
    if (mode !== "online" || state !== "loading") return;
    const t = setTimeout(() => setState((s) => (s === "loading" ? "unavailable" : s)), 14000);
    return () => clearTimeout(t);
  }, [mode, state]);

  const online = () => { loaded.current = 0; setState(navigator.onLine === false ? "unavailable" : "loading"); setMode("online"); };
  const onLoad = () => { loaded.current += 1; if (loaded.current >= 2) setState("ready"); };
  const showPtax = mode === "ptax" || state === "unavailable";

  return (
    <div className={`strip ${paused ? "strip-paused" : ""}`} role="region" aria-label="Cotações de mercado">
      {!showPtax && (
        <div className="strip-row" data-state={state}>
          <a className="strip-src" href={MARKET} target="_blank" rel="noopener noreferrer">TradingView <small>· cotações com possível atraso</small></a>
          <div className="strip-win">
            <div className="strip-track">
              <iframe className="strip-frame" scrolling="no" title="Cotações do TradingView" src={SRC} sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox" referrerPolicy="no-referrer" onLoad={onLoad} onError={() => setState("unavailable")} />
              <iframe className="strip-frame" scrolling="no" title="Cotações do TradingView (continuação)" src={SRC} sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox" referrerPolicy="no-referrer" aria-hidden="true" tabIndex={-1} onLoad={onLoad} />
            </div>
          </div>
          <button type="button" className="strip-btn" aria-pressed={paused} onClick={() => setPaused(!paused)}>{paused ? "Retomar cotações" : "Pausar cotações"}</button>
          <button type="button" className="strip-btn" onClick={() => setMode("ptax")}>PTAX Banco Central</button>
        </div>
      )}
      {showPtax && (
        <div className="strip-row strip-ptax">
          <div className="strip-ptax-ticker"><PtaxTicker variant="public" /></div>
          <button type="button" className="strip-btn" onClick={online}>Cotações online</button>
        </div>
      )}
    </div>
  );
}
