import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { trpc } from "../lib/trpc";
import { Logo } from "./ui";
import MarketStrip from "./MarketStrip";
import { Icon } from "./icons";
import { SERVICES } from "@shared/catalog";
import { LEGAL_PATHS, COPYRIGHT_YEAR, CREATOR } from "@shared/legal";
import { BRAND_ENTITIES, BRAND_ADDRESS } from "@shared/contract";
import { useModules, MaintenanceNotice } from "../lib/modules";
import { areaLinks, homeOf } from "../lib/areas";
import { brand } from "@shared/brand";

/** Menu da conta no topo: atalhos da área, Minha conta e Sair, para qualquer perfil logado. */
function AccountMenu({ name, links, onLogout, busy }: { name: string; links: { to: string; label: string }[]; onLogout: () => void; busy: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const [loc] = useLocation();
  useEffect(() => { setOpen(false); }, [loc]);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const d = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("keydown", k); document.addEventListener("mousedown", d);
    return () => { document.removeEventListener("keydown", k); document.removeEventListener("mousedown", d); };
  }, [open]);
  return (
    <div className="acct" ref={ref}>
      <button type="button" className="btn sm ghost-light acct-btn" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="acct-av" aria-hidden="true">{name.trim().charAt(0).toUpperCase()}</span>{name.split(" ")[0]}<span aria-hidden="true" className="acct-chev">▾</span>
      </button>
      {open && <div className="acct-menu" role="menu">
        {links.map((l) => <Link key={l.to} href={l.to} role="menuitem">{l.label}</Link>)}
        <Link href="/conta" role="menuitem">Minha conta</Link>
        <button type="button" role="menuitem" className="acct-out" disabled={busy} onClick={onLogout}>Sair</button>
      </div>}
    </div>
  );
}

/** Faixa de cotações do TradingView no topo, em movimento. Se o serviço não responder, mostra a PTAX do BC (referência oficial, não cotação comercial executável). */
function Ticker() {
  return <div className="topbar"><MarketStrip /></div>;
}

const NAV: { to: string; label: string; mod: string; hash?: string }[] = [
  { to: "/#solucoes", label: "Soluções", hash: "solucoes", mod: "site_solucoes" },
  { to: "/#parceiros", label: "Parceiros", hash: "parceiros", mod: "site_parceiros" },
  { to: "/indicador", label: "Indicadores", mod: "site_indicador" },
  { to: "/acompanhar", label: "Acompanhar demanda", mod: "site_acompanhar" },
];
/** Páginas que seguem no ar mesmo com o site em manutenção. */
const ALWAYS_ON: string[] = Object.values(LEGAL_PATHS);

export function PublicLayout({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [loc, go] = useLocation();
  const me = trpc.auth.me.useQuery();
  const mods = useModules();
  const down = mods.siteDown && !ALWAYS_ON.includes(loc);
  const navItems = down ? [] : NAV.filter((n) => mods.show(n.mod));
  const demandBtn = !down && mods.show("site_demanda");
  const headRef = useRef<HTMLElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const hubOn = mods.show("site_hub_cliente");
  const dest = me.data ? homeOf(me.data, hubOn) : "/entrar";
  const links = me.data ? areaLinks(me.data, hubOn) : [];
  const utils = trpc.useUtils();
  const logout = trpc.auth.logout.useMutation({ onSuccess: async () => { await utils.invalidate(); go("/entrar"); } });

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
      {mods.show("site_ticker") && <Ticker />}
      <header ref={headRef} className={`header ${open ? "open" : ""}`}>
        <div className="wrap bar">
          <Link href="/" className="brand" aria-label={`${brand.company}, Hub Financeiro. Página inicial`}><Logo /><span className="brand-sub">Hub Financeiro</span></Link>
          <nav className="nav" aria-label="Principal">{navItems.map(nav)}</nav>
          <div className="actions">
            {me.data ? <AccountMenu name={me.data.name} links={links} onLogout={() => logout.mutate()} busy={logout.isPending} /> : <Link href={dest} className="btn sm ghost-light">Entrar</Link>}
            {demandBtn && <Link href="/demanda" className="btn sm primary">Abrir demanda</Link>}
          </div>
          <button ref={toggleRef} className="menu-toggle" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls="menu-movel" aria-label={open ? "Fechar menu" : "Abrir menu"}><Icon name={open ? "close" : "menu"} /></button>
        </div>
        <div className="drawer" id="menu-movel" hidden={!open}>
          <nav className="wrap" aria-label="Menu móvel">
            {navItems.map(nav)}
            {me.data && <div className="drawer-acct"><span className="small">{me.data.name}</span>{links.map((l) => <Link key={l.to} href={l.to}>{l.label}</Link>)}<Link href="/conta">Minha conta</Link><button type="button" className="linkfoot" onClick={() => logout.mutate()}>Sair</button></div>}
            <div className="drawer-actions">
              {!me.data && <Link href={dest} className="btn ghost-light">Entrar</Link>}
              {demandBtn && <Link href="/demanda" className="btn primary">Abrir demanda</Link>}
            </div>
          </nav>
        </div>
      </header>
      <main id="conteudo" tabIndex={-1}>{down ? <MaintenanceNotice message={mods.maintenanceMessage} back={false} /> : <>{mods.settings.maintenance.on && mods.staff && <p className="banner warn" role="status" style={{ margin: 0, borderRadius: 0, textAlign: "center" }}>O site está em manutenção para o público. Você vê normalmente porque é da equipe.</p>}{children}</>}</main>
      <footer className="footer">
        <div className="wrap">
          <div className="cols">
            <div className="brandcol">
              <Logo />
              <p>{brand.site} é a plataforma de atendimento {brand.da} {brand.company}. {brand.cityUf}. Atendimento a empresas e pessoas físicas.</p>
            </div>
            {!down && mods.show("site_solucoes") && mods.show("site_demanda") && <div><h2 className="fh">Soluções</h2>{SERVICES.map((s) => <Link key={s.key} href={`/demanda?servico=${s.key}`}>{s.label}</Link>)}</div>}
            <div><h2 className="fh">Acessos</h2>
              {!down && mods.show("site_demanda") && <Link href="/demanda">Abrir demanda</Link>}{!down && mods.show("site_acompanhar") && <Link href="/acompanhar">Acompanhar demanda</Link>}<Link href="/entrar">Área do cliente e do parceiro</Link><Link href="/conta">Minha conta</Link>{!down && mods.show("site_indicador") && <Link href="/indicador">Programa de indicadores</Link>}{!down && mods.show("site_hub_cliente") && <Link href="/hub">Hub de câmbio</Link>}
            </div>
            <div><h2 className="fh">Legal</h2>
              <Link href={LEGAL_PATHS.termos}>Termos de Uso</Link><Link href={LEGAL_PATHS.privacidade}>Política de Privacidade</Link><Link href={LEGAL_PATHS.uso}>Política de Uso</Link>
              <button type="button" className="linkfoot" onClick={() => window.dispatchEvent(new Event("ph:cookies"))}>Preferências de cookies</button>
            </div>
          </div>
          <p className="small legal">Confidencial. Os dados enviados seguem a LGPD e o sigilo bancário aplicável às operações. As condições de cada operação são definidas pelas instituições financeiras. A PTAX exibida é referência oficial do Banco Central e não é cotação comercial executável.</p>
          <p className="small legal-ids">{BRAND_ENTITIES.map((e) => `${e.name} (CNPJ ${e.cnpj})`).join(" · ")}. {BRAND_ADDRESS}.</p>
          <p className="small rights"><span>© {COPYRIGHT_YEAR} {brand.company}. Todos os direitos reservados.</span><span>Criação e desenvolvimento: {CREATOR}.</span></p>
        </div>
      </footer>
    </>
  );
}
