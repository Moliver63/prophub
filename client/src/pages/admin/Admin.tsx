import PtaxTicker from "../../components/PtaxTicker";
import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { trpc } from "../../lib/trpc";
import { Logo, Mark } from "../../components/ui";
import { Icon } from "../../components/icons";
import Dashboard from "./Dashboard";
import Pipeline from "./Pipeline";
import DemandDetail from "./DemandDetail";
import { Clients, Closings, Indicators, Users } from "./Tables";
import Boletador from "./Boletador";
import Integrations from "./Integrations";
import { CambioDesk, PartnersAdmin, Ecosystem } from "./HubAdmin";
import Crm from "./Crm";

const ICON: Record<string, string> = { "/admin": "nav_dash", "/admin/pipeline": "nav_pipe", "/admin/clientes": "user", "/admin/fechamentos": "nav_fech", "/admin/cambio": "cambio", "/admin/parceiros": "nav_inst", "/admin/ecossistema": "nav_eco", "/admin/boletador": "nav_bol", "/admin/indicadores": "link", "/admin/integracoes": "nav_plug", "/admin/usuarios": "consorcio", "/admin/crm": "nav_fech" };
const NAV: [string, string, string?][] = [
  ["/admin", "Dashboard"], ["/admin/pipeline", "Pipeline"], ["/admin/clientes", "Clientes"], ["/admin/fechamentos", "Fechamentos"],
  ["/admin/cambio", "Câmbio (hub)"], ["/admin/parceiros", "Instituições"], ["/admin/ecossistema", "Ecossistema"], ["/admin/boletador", "Boletador"], ["/admin/crm", "Base CRM"], ["/admin/indicadores", "Indicadores"], ["/admin/integracoes", "Integrações", "master"], ["/admin/usuarios", "Equipe e acessos", "master"],
];

export default function Admin() {
  const [loc, go] = useLocation();
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => { try { return localStorage.getItem("ph_side") === "1"; } catch { return false; } });
  useEffect(() => { setOpen(false); }, [loc]);
  useEffect(() => { try { localStorage.setItem("ph_side", collapsed ? "1" : "0"); } catch {} }, [collapsed]);
  useEffect(() => { if (!open) return; const k = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false); document.addEventListener("keydown", k); return () => document.removeEventListener("keydown", k); }, [open]);
  const me = trpc.auth.me.useQuery();
  const utils = trpc.useUtils();
  const logout = trpc.auth.logout.useMutation({ onSuccess: async () => { await utils.auth.me.invalidate(); go("/entrar"); } });
  if (me.isLoading) return null;
  if (!me.data || !["master", "analista"].includes(me.data.role)) return <div className="login"><div className="card"><h1 style={{ fontSize: 20 }}>Acesso restrito</h1><p className="muted">Entre com uma conta da equipe.</p><Link href="/entrar" className="btn primary">Entrar</Link></div></div>;
  const isMaster = me.data.role === "master";
  const demandMatch = loc.match(/^\/admin\/demanda\/(\d+)/);
  let page;
  if (demandMatch) page = <DemandDetail id={Number(demandMatch[1])} />;
  else if (loc === "/admin/crm" || loc.startsWith("/admin/crm/")) page = <Crm canImport={!!me.data.canImport} />;
  else switch (loc) {
    case "/admin/pipeline": page = <Pipeline />; break;
    case "/admin/clientes": page = <Clients />; break;
    case "/admin/fechamentos": page = <Closings />; break;
    case "/admin/cambio": page = <CambioDesk />; break;
    case "/admin/parceiros": page = <PartnersAdmin />; break;
    case "/admin/ecossistema": page = <Ecosystem />; break;
    case "/admin/boletador": page = <Boletador />; break;
    case "/admin/indicadores": page = <Indicators master={isMaster} />; break;
    case "/admin/integracoes": page = isMaster ? <Integrations /> : null; break;
    case "/admin/usuarios": page = isMaster ? <Users /> : null; break;
    default: page = <Dashboard />;
  }
  return (
    <div className={`app ${collapsed ? "collapsed" : ""}`}>
      <aside className={`side ${open ? "open" : ""}`}>
        <div className="side-top">
          <Link href="/" aria-label="Propósito Partners. Ir ao site"><Logo /><Mark /></Link>
          <button className="side-toggle desk" onClick={() => setCollapsed(!collapsed)} aria-label={collapsed ? "Expandir menu lateral" : "Recolher menu lateral"} aria-pressed={collapsed}><Icon name="menu" size={20} /></button>
          <button className="side-toggle mob" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls="painel-nav" aria-label={open ? "Fechar menu" : "Abrir menu"}><Icon name={open ? "close" : "menu"} size={20} /></button>
        </div>
        <nav id="painel-nav" aria-label="Painel">{NAV.filter((n) => !n[2] || isMaster).map(([to, label]) => <Link key={to} href={to} title={label} aria-current={loc === to ? "page" : undefined} className={loc === to || (to === "/admin/pipeline" && !!demandMatch) || (to === "/admin/crm" && loc.startsWith("/admin/crm")) ? "on" : ""}><span className="ini" aria-hidden="true"><Icon name={ICON[to] ?? "nav_dash"} size={20} /></span><span className="lbl">{label}</span></Link>)}</nav>
        <div className="who">{me.data.email}<br />{isMaster ? "Master" : "Analista"} · <Link href="/conta" style={{ color: "#d9bd86" }}>Minha conta</Link> · <button className="linkbtn small" style={{ color: "#d9bd86" }} onClick={() => logout.mutate()}>Sair</button></div>
      </aside>
      <div className="main" id="conteudo"><PtaxTicker variant="admin" />{page}</div>
    </div>
  );
}
