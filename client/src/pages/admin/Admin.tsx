import MarketStrip from "../../components/MarketStrip";
import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { trpc } from "../../lib/trpc";
import { Logo, Mark } from "../../components/ui";
import { Icon } from "../../components/icons";
import Dashboard from "./Dashboard";
import Pipeline from "./Pipeline";
import DemandDetail from "./DemandDetail";
import { Closings, Indicators, Users } from "./Tables";
import Boletador from "./Boletador";
import Integrations from "./Integrations";
import { CambioDesk, PartnersAdmin, Ecosystem } from "./HubAdmin";
import Crm from "./Crm";
import Mercado from "./Mercado";
import Inicio from "./Inicio";

type Item = { to: string; label: string; icon: string; master?: boolean; match?: (loc: string) => boolean };
/** Mesma ordem e mesmos nomes das abas do CRM de origem. */
const MAIN: Item[] = [
  { to: "/admin", label: "Início", icon: "home_equity" },
  { to: "/admin/crm/dashboard", label: "Dashboard Gestão", icon: "nav_dash", match: (l) => l === "/admin/crm" || l.startsWith("/admin/crm/dashboard") },
  { to: "/admin/crm/clientes", label: "Base de Clientes", icon: "user" },
  { to: "/admin/crm/pipeline", label: "Pipeline", icon: "nav_pipe" },
  { to: "/admin/mercado", label: "Notícias Mercado", icon: "link" },
  { to: "/admin/boletador", label: "Boletador", icon: "nav_bol" },
  { to: "/admin/crm/cambio", label: "Câmbios Fechados", icon: "cambio" },
  { to: "/admin/crm/outras", label: "Demais operações", icon: "briefcase" },
  { to: "/admin/crm/mfo", label: "MFO Clientes", icon: "fidc" },
  { to: "/admin/crm/financeiro", label: "Financeiro", icon: "credito" },
  { to: "/admin/crm/parceiros", label: "Parceiros", icon: "nav_inst" },
  { to: "/admin/crm/leads", label: "Leads", icon: "consorcio" },
  { to: "/admin/crm/importar", label: "Base e revisão", icon: "nav_plug" },
  { to: "/admin/usuarios", label: "Usuários", icon: "nav_lock", master: true },
];
/** Telas do hub financeiro, mantidas num grupo à parte. */
const HUB: Item[] = [
  { to: "/admin/painel", label: "Painel do hub", icon: "nav_dash" },
  { to: "/admin/pipeline", label: "Demandas", icon: "nav_pipe", match: (l) => l === "/admin/pipeline" || l.startsWith("/admin/demanda/") },
  { to: "/admin/fechamentos", label: "Fechamentos", icon: "nav_fech" },
  { to: "/admin/cambio", label: "Câmbio (hub)", icon: "cambio" },
  { to: "/admin/parceiros", label: "Instituições", icon: "nav_inst" },
  { to: "/admin/ecossistema", label: "Ecossistema", icon: "nav_eco" },
  { to: "/admin/indicadores", label: "Indicadores", icon: "link" },
  { to: "/admin/integracoes", label: "Integrações", icon: "nav_plug", master: true },
];

export default function Admin() {
  const [loc, go] = useLocation();
  const [open, setOpen] = useState(false);
  const inHub = HUB.some((i) => (i.match ? i.match(loc) : loc === i.to));
  const [hubOpen, setHubOpen] = useState(inHub);
  useEffect(() => { if (inHub) setHubOpen(true); }, [inHub]);
  useEffect(() => { setOpen(false); }, [loc]);
  useEffect(() => { if (!open) return; const k = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false); document.addEventListener("keydown", k); return () => document.removeEventListener("keydown", k); }, [open]);
  const me = trpc.auth.me.useQuery();
  const team = trpc.admin.users.useQuery(undefined, { enabled: me.data?.role === "master", refetchInterval: 60_000 });
  const waiting = (team.data ?? []).filter((u) => u.role === "cliente" && !u.approved && u.active).length;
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
    case "/admin/mercado": page = <Mercado />; break;
    case "/admin/painel": page = <Dashboard />; break;
    case "/admin/pipeline": page = <Pipeline />; break;
    case "/admin/fechamentos": page = <Closings />; break;
    case "/admin/cambio": page = <CambioDesk />; break;
    case "/admin/parceiros": page = <PartnersAdmin />; break;
    case "/admin/ecossistema": page = <Ecosystem />; break;
    case "/admin/boletador": page = <Boletador />; break;
    case "/admin/indicadores": page = <Indicators master={isMaster} />; break;
    case "/admin/integracoes": page = isMaster ? <Integrations /> : null; break;
    case "/admin/usuarios": page = isMaster ? <Users /> : null; break;
    default: page = <Inicio waiting={waiting} />;
  }
  const on = (i: Item) => (i.match ? i.match(loc) : loc === i.to);
  const btn = (i: Item) => <Link key={i.to} href={i.to} aria-current={on(i) ? "page" : undefined} className={`nb ${on(i) ? "on" : ""}`}><span className="nb-ico" aria-hidden="true"><Icon name={i.icon} size={18} /></span><span className="nb-lbl">{i.label}</span>{i.to === "/admin/usuarios" && waiting > 0 && <span className="nb-badge" aria-label={`${waiting} cadastro(s) aguardando aprovação`}>{waiting}</span>}</Link>;
  return (
    <div className="adm">
      <header className="adm-head">
        <div className="adm-brand"><Link href="/" aria-label="Propósito Partners. Ir ao site"><Logo /></Link><h1>Plataforma Propósito Partners</h1></div>
        <div className="adm-user"><span>{me.data.email} · {isMaster ? "Master" : "Analista"}</span><Link href="/conta" className="adm-btn">Minha conta</Link><button type="button" className="adm-btn" onClick={() => logout.mutate()}>Sair</button></div>
      </header>
      <div className="adm-bar"><MarketStrip /></div>
      <div className="adm-layout">
        <aside className="adm-side">
          <button type="button" className="adm-menu" aria-expanded={open} aria-controls="painel-nav" onClick={() => setOpen(!open)}>Menu de abas</button>
          <nav id="painel-nav" className={open ? "open" : ""} aria-label="Seções">
            {MAIN.filter((i) => !i.master || isMaster).map(btn)}
            <details className="nb-hub" open={hubOpen} onToggle={(e) => setHubOpen(e.currentTarget.open)}>
              <summary>Hub financeiro</summary>
              <div className="nb-hub-list">{HUB.filter((i) => !i.master || isMaster).map(btn)}</div>
            </details>
          </nav>
        </aside>
        <div className="main" id="conteudo">{page}</div>
      </div>
    </div>
  );
}
