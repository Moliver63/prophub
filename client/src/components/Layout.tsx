import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { trpc } from "../lib/trpc";
import { Logo } from "./ui";
import MarketStrip from "./MarketStrip";
import { Icon } from "./icons";
import { SERVICES } from "@shared/catalog";
import { LEGAL_PATHS, COPYRIGHT_YEAR, CREATOR } from "@shared/legal";
import { PROPOSITO_ENTITIES, PROPOSITO_ADDRESS } from "@shared/contract";

/** Faixa de cotações do TradingView no topo, em movimento. Se o serviço não responder, mostra a PTAX do BC (referência oficial, não cotação comercial executável). */
function Ticker() {
  return <div className="topbar"><MarketStrip /></div>;
}

const NAV: { to: string; label: string; hash?: string }[] = [
  { to: "/#solucoes", label: "Soluções", hash: "solucoes" },
  { to: "/#parceiros", label: "Parceiros", hash: "parceiros" },
  { to: "/indicador", label: "Indicadores" },
  { to: "/acompanhar", label: "Acompanhar demanda" },
];

export function PublicLayout({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [loc, go] = useLocation();
  const me = trpc.auth.me.useQuery();
  const headRef = useRef<HTMLElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const dest = me.data ? (["master", "analista"].includes(me.data.role) ? "/admin" : (me.data.role === "indicador" ? "/portal" : "/hub")) : "/entrar";

  useEffect(() => { setOpen(false); }, [loc]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); toggleRef.current?.focus(); } };
    const onDown = (e: MouseEvent | TouchEvent) => { if (headRef.current && !headRef.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("keydown", onKey); document.addEventListener("mousedown", onDown); document.addEventListener("touchstart", onDown);
    return () => { document.removeEventListener("keydown", onKey); document.removeEventListener("mousedown", onDown); document.removeEventListener("touchstart", onDown); };
  }, [open]);

  const nav = (n: (typeof NAV)[number]) => {
    const on = n.hash ? false : loc === n.to;
    return (
      <Link key={n.to} href={n.to} className={on ? "on" : ""} aria-current={on ? "page" : undefined}
        onClick={(e) => { setOpen(false); if (n.hash) { e.preventDefault(); go("/"); setTimeout(() => document.getElementById(n.hash!)?.scrollIntoView({ behavior: "smooth", block: "start" }), 80); } }}>{n.label}</Link>
    );
  };

  return (
    <>
      <a className="skip" href="#conteudo">Ir para o conteúdo</a>
      <Ticker />
      <header ref={headRef} className={`header ${open ? "open" : ""}`}>
        <div className="wrap bar">
          <Link href="/" className="brand" aria-label="Propósito Partners, Hub Financeiro. Página inicial"><Logo /><span className="brand-sub">Hub Financeiro</span></Link>
          <nav className="nav" aria-label="Principal">{NAV.map(nav)}</nav>
          <div className="actions">
            <Link href={dest} className="btn sm ghost-light">{me.data ? "Minha área" : "Entrar"}</Link>
            <Link href="/demanda" className="btn sm primary">Abrir demanda</Link>
          </div>
          <button ref={toggleRef} className="menu-toggle" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls="menu-movel" aria-label={open ? "Fechar menu" : "Abrir menu"}><Icon name={open ? "close" : "menu"} /></button>
        </div>
        <div className="drawer" id="menu-movel" hidden={!open}>
          <nav className="wrap" aria-label="Menu móvel">
            {NAV.map(nav)}
            <div className="drawer-actions">
              <Link href={dest} className="btn ghost-light">{me.data ? "Minha área" : "Entrar"}</Link>
              <Link href="/demanda" className="btn primary">Abrir demanda</Link>
            </div>
          </nav>
        </div>
      </header>
      <main id="conteudo" tabIndex={-1}>{children}</main>
      <footer className="footer">
        <div className="wrap">
          <div className="cols">
            <div className="brandcol">
              <Logo />
              <p>Propósito Hub Financeiro é a plataforma de atendimento da Propósito Partners. Porto Alegre, RS. Atendimento a empresas e pessoas físicas.</p>
            </div>
            <div><h2 className="fh">Soluções</h2>{SERVICES.map((s) => <Link key={s.key} href={`/demanda?servico=${s.key}`}>{s.label}</Link>)}</div>
            <div><h2 className="fh">Acessos</h2>
              <Link href="/demanda">Abrir demanda</Link><Link href="/acompanhar">Acompanhar demanda</Link><Link href="/entrar">Área do cliente</Link><Link href="/conta">Minha conta</Link><Link href="/entrar">Área do parceiro</Link><Link href="/indicador">Programa de indicadores</Link><Link href="/hub">Hub de câmbio</Link>
            </div>
            <div><h2 className="fh">Legal</h2>
              <Link href={LEGAL_PATHS.termos}>Termos de Uso</Link><Link href={LEGAL_PATHS.privacidade}>Política de Privacidade</Link><Link href={LEGAL_PATHS.uso}>Política de Uso</Link>
              <button type="button" className="linkfoot" onClick={() => window.dispatchEvent(new Event("ph:cookies"))}>Preferências de cookies</button>
            </div>
          </div>
          <p className="small legal">Confidencial. Os dados enviados seguem a LGPD e o sigilo bancário aplicável às operações. As condições de cada operação são definidas pelas instituições financeiras. A PTAX exibida é referência oficial do Banco Central e não é cotação comercial executável.</p>
          <p className="small legal-ids">{PROPOSITO_ENTITIES.map((e) => `${e.name} (CNPJ ${e.cnpj})`).join(" · ")}. {PROPOSITO_ADDRESS}.</p>
          <p className="small rights"><span>© {COPYRIGHT_YEAR} Propósito Partners. Todos os direitos reservados.</span><span>Criação e desenvolvimento: {CREATOR}.</span></p>
        </div>
      </footer>
    </>
  );
}
