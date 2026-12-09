import { useState, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { trpc } from "../lib/trpc";
import { Logo } from "./ui";
import { num } from "@shared/format";

function Ticker() {
  const q = trpc.public.quotes.useQuery(undefined, { refetchInterval: 5 * 60 * 1000 });
  const data = q.data ?? [];
  const live = data.filter((x) => x.sell != null);
  return (
    <div className="topbar"><div className="wrap ticker" aria-label="Cotações PTAX">
      {live.length === 0 ? <span>Cotações PTAX do Banco Central indisponíveis no momento.</span> : live.map((x) => <span key={x.symbol} className="num"><b>{x.symbol}</b>{num(x.sell!, 4)}</span>)}
      {live.length > 0 && <span className="tag">PTAX · Banco Central · ref. {live[0].refDate?.split("-").reverse().join("/")}{live.some((x) => x.stale) ? " · última leitura" : ""}</span>}
    </div></div>
  );
}

export function PublicLayout({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [loc] = useLocation();
  const me = trpc.auth.me.useQuery();
  const dest = me.data ? (["master", "analista"].includes(me.data.role) ? "/admin" : (me.data.role === "indicador" ? "/portal" : "/hub")) : "/entrar";
  const link = (to: string, label: string) => <Link href={to} className={loc === to ? "on" : ""} onClick={() => setOpen(false)}>{label}</Link>;
  return (
    <>
      <Ticker />
      <header className={`header ${open ? "open" : ""}`}>
        <div className="wrap">
          <Link href="/"><Logo /></Link>
          <nav className="nav" aria-label="Principal">{link("/", "Início")}{link("/#servicos", "Serviços")}{link("/hub", "Hub financeiro")}{link("/indicador", "Seja indicador")}{link("/acompanhar", "Acompanhar demanda")}</nav>
          <div className="actions">
            <Link href={dest} className="btn sm ghost-light">{me.data ? "Minha área" : "Entrar"}</Link>
            <Link href="/demanda" className="btn sm primary">Abrir demanda</Link>
          </div>
          <button className="menu-toggle" onClick={() => setOpen(!open)} aria-expanded={open}>Menu</button>
        </div>
      </header>
      <main>{children}</main>
      <footer className="footer">
        <div className="wrap">
          <div className="cols">
            <div><Logo /><p style={{ marginTop: 16, maxWidth: "40ch" }}>Propósito Partners. Porto Alegre, RS. Atendimento a empresas e pessoas físicas em crédito, câmbio, consórcio, seguros, M&A e estruturas com recebíveis.</p></div>
            <div><h4>Serviços</h4><Link href="/demanda">Abrir demanda</Link><Link href="/acompanhar">Acompanhar</Link></div>
            <div><h4>Parceiros</h4><Link href="/indicador">Programa de indicadores</Link><Link href="/entrar">Área do indicador</Link></div>
            <div><h4>Equipe</h4><Link href="/entrar">Entrar no painel</Link></div>
          </div>
          <p className="small" style={{ marginTop: 40, opacity: .7 }}>Confidencial. Os dados enviados seguem a LGPD e o sigilo bancário aplicável às operações. As condições de cada operação são definidas pelas instituições financeiras.</p>
        </div>
      </footer>
    </>
  );
}
