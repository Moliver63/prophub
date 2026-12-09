import { Link, useLocation } from "wouter";
import { trpc } from "../../lib/trpc";
import { Logo } from "../../components/ui";
import Dashboard from "./Dashboard";
import Pipeline from "./Pipeline";
import DemandDetail from "./DemandDetail";
import { Clients, Closings, Indicators, Users } from "./Tables";
import Boletador from "./Boletador";
import Integrations from "./Integrations";
import { CambioDesk, PartnersAdmin, Ecosystem } from "./HubAdmin";

const NAV: [string, string, string?][] = [
  ["/admin", "Dashboard"], ["/admin/pipeline", "Pipeline"], ["/admin/clientes", "Clientes"], ["/admin/fechamentos", "Fechamentos"],
  ["/admin/cambio", "Câmbio (hub)"], ["/admin/parceiros", "Parceiros"], ["/admin/ecossistema", "Ecossistema"], ["/admin/boletador", "Boletador"], ["/admin/indicadores", "Indicadores"], ["/admin/integracoes", "Integrações", "master"], ["/admin/usuarios", "Usuários", "master"],
];

export default function Admin() {
  const [loc, go] = useLocation();
  const me = trpc.auth.me.useQuery();
  const utils = trpc.useUtils();
  const logout = trpc.auth.logout.useMutation({ onSuccess: async () => { await utils.auth.me.invalidate(); go("/entrar"); } });
  if (me.isLoading) return null;
  if (!me.data || !["master", "analista"].includes(me.data.role)) return <div className="login"><div className="card"><h1 style={{ fontSize: 20 }}>Acesso restrito</h1><p className="muted">Entre com uma conta da equipe.</p><Link href="/entrar" className="btn primary">Entrar</Link></div></div>;
  const isMaster = me.data.role === "master";
  const demandMatch = loc.match(/^\/admin\/demanda\/(\d+)/);
  let page;
  if (demandMatch) page = <DemandDetail id={Number(demandMatch[1])} />;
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
    <div className="app">
      <aside className="side">
        <Link href="/"><Logo /></Link>
        <nav aria-label="Painel">{NAV.filter((n) => !n[2] || isMaster).map(([to, label]) => <Link key={to} href={to} className={loc === to || (to === "/admin/pipeline" && !!demandMatch) ? "on" : ""}>{label}</Link>)}</nav>
        <div className="who">{me.data.email}<br />{isMaster ? "Master" : "Analista"} · <button className="linkbtn" style={{ color: "#d9bd86" }} onClick={() => logout.mutate()}>Sair</button></div>
      </aside>
      <div className="main">{page}</div>
    </div>
  );
}
