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
import Inbox from "./Inbox";
import Boletador from "./Boletador";
import Integrations from "./Integrations";
import Groups from "./Groups";
import { CambioDesk, PartnersAdmin, Ecosystem } from "./HubAdmin";
import RatesAdmin from "./Rates";
import CalcBasePage from "./CalcBase";
import Crm from "./Crm";
import Mercado from "./Mercado";
import Inicio from "./Inicio";
import Manutencao from "./Manutencao";
import Partnership from "./Partnership";
import { useModules } from "../../lib/modules";
import { isOpen, moduleForAdminPath } from "@shared/modules";
import { isTeamRole, ROLE_SHORT } from "@shared/staff";
import Hierarquia from "./Hierarquia";
import { brand } from "@shared/brand";

type Item = { to: string; label: string; icon: string; mod: string; master?: boolean; calcBase?: boolean; match?: (loc: string) => boolean };
/** Mesma ordem e mesmos nomes das abas do CRM de origem. */
const MAIN: Item[] = [
  { mod: "inicio", to: "/admin", label: "Início", icon: "home_equity" },
  { mod: "crm_dashboard", to: "/admin/crm/dashboard", label: "Dashboard Gestão", icon: "nav_dash", match: (l) => l === "/admin/crm" || l.startsWith("/admin/crm/dashboard") },
  { mod: "crm_clientes", to: "/admin/crm/clientes", label: "Base de Clientes", icon: "user" },
  { mod: "crm_pipeline", to: "/admin/crm/pipeline", label: "Pipeline", icon: "nav_pipe" },
  { mod: "mercado", to: "/admin/mercado", label: "Notícias Mercado", icon: "link" },
  { mod: "boletador", to: "/admin/boletador", label: "Boletador", icon: "nav_bol" },
  { mod: "crm_cambio", to: "/admin/crm/cambio", label: "Câmbios Fechados", icon: "cambio" },
  { mod: "crm_outras", to: "/admin/crm/outras", label: "Demais operações", icon: "briefcase" },
  { mod: "crm_mfo", to: "/admin/crm/mfo", label: "MFO Clientes", icon: "fidc" },
  { mod: "crm_financeiro", to: "/admin/crm/financeiro", label: "Financeiro", icon: "credito" },
  { mod: "partnership", to: "/admin/partnership", label: "Partnership", icon: "briefcase", master: true },
  { mod: "crm_parceiros", to: "/admin/crm/parceiros", label: "Parceiros", icon: "nav_inst" },
  { mod: "crm_leads", to: "/admin/crm/leads", label: "Leads", icon: "consorcio" },
  { mod: "crm_importar", to: "/admin/crm/importar", label: "Base e revisão", icon: "nav_plug" },
  { mod: "usuarios", to: "/admin/usuarios", label: "Usuários", icon: "nav_lock", master: true },
  { mod: "hierarquia", to: "/admin/hierarquia", label: "Hierarquia e vínculos", icon: "user", master: true },
  { mod: "manutencao", to: "/admin/manutencao", label: "Manutenção", icon: "nav_plug", master: true },
];
/** Telas do hub financeiro, mantidas num grupo à parte. */
const HUB: Item[] = [
  { mod: "hub_painel", to: "/admin/painel", label: "Painel do hub", icon: "nav_dash" },
  { mod: "hub_demandas", to: "/admin/pipeline", label: "Demandas", icon: "nav_pipe", match: (l) => l === "/admin/pipeline" || l.startsWith("/admin/demanda/") },
  { mod: "hub_fechamentos", to: "/admin/fechamentos", label: "Fechamentos", icon: "nav_fech" },
  { mod: "hub_grupos", to: "/admin/grupos", label: "Grupos de câmbio", icon: "nav_eco" },
  { mod: "hub_cambio", to: "/admin/cambio", label: "Câmbio (hub)", icon: "cambio" },
  { mod: "hub_instituicoes", to: "/admin/parceiros", label: "Instituições e parceiros", icon: "nav_inst" },
  { mod: "hub_aliquotas", to: "/admin/aliquotas", label: "Alíquotas e comissões", icon: "nav_fech" },
  { mod: "hub_base_calculo", to: "/admin/base-calculo", label: "Base de cálculo", icon: "nav_fech", calcBase: true },
  { mod: "hub_ecossistema", to: "/admin/ecossistema", label: "Ecossistema", icon: "nav_eco" },
  { mod: "hub_indicadores", to: "/admin/indicadores", label: "Indicadores", icon: "link" },
  { mod: "emails", to: "/admin/emails", label: "Caixa de e-mails", icon: "nav_eco", master: true },
  { mod: "integracoes", to: "/admin/integracoes", label: "Integrações", icon: "nav_plug", master: true },
];

export default function Admin() {
  const [loc, go] = useLocation();
  const [open, setOpen] = useState(false);
  // menu recolhido (só no computador), lembrado neste navegador, como no MecProAI
  const [collapsed, setCollapsed] = useState(() => { try { return localStorage.getItem("sidebar-collapsed") === "1"; } catch { return false; } });
  const toggleCollapsed = () => { const next = !collapsed; setCollapsed(next); try { localStorage.setItem("sidebar-collapsed", next ? "1" : "0"); } catch { /* sem armazenamento: vale só nesta visita */ } };
  const [tip, setTip] = useState<{ label: string; top: number } | null>(null);
  const showTip = (label: string) => (e: React.SyntheticEvent<HTMLElement>) => { if (!collapsed) return; const r = e.currentTarget.getBoundingClientRect(); setTip({ label, top: r.top + r.height / 2 }); };
  const inHub = HUB.some((i) => (i.match ? i.match(loc) : loc === i.to));
  const [hubOpen, setHubOpen] = useState(inHub);
  useEffect(() => { if (inHub) setHubOpen(true); }, [inHub]);
  useEffect(() => { setOpen(false); }, [loc]);
  useEffect(() => { if (!open) return; const k = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false); document.addEventListener("keydown", k); return () => document.removeEventListener("keydown", k); }, [open]);
  const me = trpc.auth.me.useQuery();
  const mods = useModules();
  const team = trpc.admin.users.useQuery(undefined, { enabled: me.data?.role === "master", refetchInterval: 60_000 });
  const waiting = (team.data ?? []).filter((u) => u.role === "cliente" && !u.approved && u.active).length;
  const fxq = trpc.hub.manualPending.useQuery(undefined, { enabled: !!me.data && isTeamRole(me.data.role), refetchInterval: 60_000 });
  const fxWaiting = fxq.data ?? 0;
  const mailq = trpc.admin.emailsCountUnread.useQuery(undefined, { enabled: me.data?.role === "master", refetchInterval: 60_000 });
  const unreadMail = mailq.data ?? 0;
  const grq = trpc.groups.pending.useQuery(undefined, { enabled: !!me.data && isTeamRole(me.data.role), refetchInterval: 60_000 });
  const groupsWaiting = grq.data ?? 0;
  /** Pedido de cotação à equipe aparece no menu mesmo com a aba de câmbio oculta. */
  const shows = (i: Item) => mods.show(i.mod) || (i.mod === "hub_cambio" && fxWaiting > 0);
  const utils = trpc.useUtils();
  const logout = trpc.auth.logout.useMutation({ onSuccess: async () => { await utils.auth.me.invalidate(); go("/entrar"); } });
  if (me.isLoading) return null;
  if (!me.data || !isTeamRole(me.data.role)) return <div className="login"><div className="card"><h1 style={{ fontSize: 20 }}>Acesso restrito</h1><p className="muted">Entre com uma conta da equipe.</p><Link href="/entrar" className="btn primary">Entrar</Link></div></div>;
  const isMaster = me.data.role === "master";
  const canCalc = isMaster || !!me.data.canEditCalcBase;
  const visible = (i: Item) => (!i.master || isMaster) && (!i.calcBase || canCalc);
  const demandMatch = loc.match(/^\/admin\/demanda\/(\d+)/);
  let page;
  const current = moduleForAdminPath(loc.split("?")[0]);
  const closed = !!current && !isOpen(mods.settings, current.key);
  if (closed && !isMaster) page = <div className="card"><h1 style={{ fontSize: 20 }}>Aba em manutenção</h1><p className="muted">{current!.label} está desligada no momento. Fale com o Master se precisar dela.</p><Link href="/admin" className="btn">Ir para o Início</Link></div>;
  else if (demandMatch) page = <DemandDetail id={Number(demandMatch[1])} />;
  else if (loc === "/admin/crm" || loc.startsWith("/admin/crm/")) page = <Crm canImport={!!me.data.canImport} />;
  else switch (loc) {
    case "/admin/mercado": page = <Mercado />; break;
    case "/admin/painel": page = <Dashboard />; break;
    case "/admin/pipeline": page = <Pipeline />; break;
    case "/admin/fechamentos": page = <Closings master={isMaster} />; break;
    case "/admin/grupos": page = <Groups isMaster={isMaster} />; break;
    case "/admin/cambio": page = <CambioDesk />; break;
    case "/admin/parceiros": page = <PartnersAdmin isMaster={isMaster} />; break;
    case "/admin/aliquotas": page = <RatesAdmin isMaster={isMaster} />; break;
    case "/admin/base-calculo": page = canCalc ? <CalcBasePage /> : <div className="card"><h1 style={{ fontSize: 20 }}>Acesso restrito</h1><p className="muted">A Base de cálculo é só do Master e de quem ele autorizar.</p></div>; break;
    case "/admin/ecossistema": page = <Ecosystem />; break;
    case "/admin/boletador": page = <Boletador />; break;
    case "/admin/indicadores": page = <Indicators master={isMaster} />; break;
    case "/admin/integracoes": page = isMaster ? <Integrations /> : <div className="card"><h1 style={{ fontSize: 20 }}>Acesso restrito ao Master</h1><p className="muted">Esta área é só do perfil Master.</p></div>; break;
    case "/admin/emails": page = isMaster ? <Inbox /> : <div className="card"><h1 style={{ fontSize: 20 }}>Acesso restrito ao Master</h1><p className="muted">Esta área é só do perfil Master.</p></div>; break;
    case "/admin/usuarios": page = isMaster ? <Users /> : <div className="card"><h1 style={{ fontSize: 20 }}>Acesso restrito ao Master</h1><p className="muted">Esta área é só do perfil Master.</p></div>; break;
    case "/admin/hierarquia": page = isMaster ? <Hierarquia /> : <div className="card"><h1 style={{ fontSize: 20 }}>Acesso restrito ao Master</h1><p className="muted">Esta área é só do perfil Master.</p></div>; break;
    case "/admin/partnership": page = isMaster ? <Partnership /> : <div className="card"><h1 style={{ fontSize: 20 }}>Acesso restrito ao Master</h1><p className="muted">Esta área é só do perfil Master.</p></div>; break;
    case "/admin/manutencao": page = isMaster ? <Manutencao /> : <div className="card"><h1 style={{ fontSize: 20 }}>Acesso restrito ao Master</h1><p className="muted">Esta área é só do perfil Master.</p></div>; break;
    default: page = <Inicio waiting={waiting} fxWaiting={fxWaiting} isMaster={isMaster} />;
  }
  const on = (i: Item) => (i.match ? i.match(loc) : loc === i.to);
  const btn = (i: Item) => <Link key={i.to} href={i.to} aria-current={on(i) ? "page" : undefined} className={`nb ${on(i) ? "on" : ""}`} aria-label={collapsed ? i.label : undefined} onMouseEnter={showTip(i.label)} onMouseLeave={() => setTip(null)} onFocus={showTip(i.label)} onBlur={() => setTip(null)}><span className="nb-ico" aria-hidden="true"><Icon name={i.icon} size={18} /></span><span className="nb-lbl">{i.label}</span>{i.to === "/admin/emails" && unreadMail > 0 && <span className="nb-badge" aria-label={`${unreadMail} e-mail(s) não lido(s)`}>{unreadMail}</span>}{i.to === "/admin/usuarios" && waiting > 0 && <span className="nb-badge" aria-label={`${waiting} cadastro(s) aguardando aprovação`}>{waiting}</span>}{i.to === "/admin/grupos" && groupsWaiting > 0 && <span className="nb-badge" aria-label={`${groupsWaiting} grupo(s) aguardando`}>{groupsWaiting}</span>}{i.to === "/admin/cambio" && fxWaiting > 0 && <span className="nb-badge" aria-label={`${fxWaiting} pedido(s) aguardando cotação`}>{fxWaiting}</span>}</Link>;
  return (
    <div className="adm">
      <header className="adm-head">
        <div className="adm-brand"><Link href="/" aria-label={`${brand.company}. Ir ao site`}><Logo /></Link><h1>Plataforma {brand.company}</h1></div>
        <div className="adm-user"><span>{me.data.email} · {ROLE_SHORT[me.data.role] ?? me.data.role}</span><Link href="/conta" className="adm-btn">Minha conta</Link><button type="button" className="adm-btn" onClick={() => logout.mutate()}>Sair</button></div>
      </header>
      {mods.show("site_ticker") && <div className="adm-bar"><MarketStrip /></div>}
      <div className={`adm-layout ${collapsed ? "collapsed" : ""}`}>
        <aside className="adm-side">
          <button type="button" className="adm-menu" aria-expanded={open} aria-controls="painel-nav" onClick={() => setOpen(!open)}>Menu de abas</button>
          <nav id="painel-nav" className={open ? "open" : ""} aria-label="Seções">
            <button type="button" className="adm-collapse" aria-expanded={!collapsed} aria-controls="painel-nav" onClick={toggleCollapsed} onMouseEnter={showTip(collapsed ? "Expandir menu" : "Recolher menu")} onMouseLeave={() => setTip(null)} onFocus={showTip(collapsed ? "Expandir menu" : "Recolher menu")} onBlur={() => setTip(null)}>
              <span className="nb-ico" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M10 3 5 8l5 5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg></span>
              <span className="nb-lbl">{collapsed ? "Expandir menu" : "Recolher menu"}</span>
            </button>
            {MAIN.filter((i) => (i.mod !== "partnership" || brand.partnership) && (!i.master || isMaster) && mods.show(i.mod)).map(btn)}
            {HUB.some((i) => visible(i) && shows(i)) && <details className="nb-hub" open={hubOpen || collapsed} onToggle={(e) => { if (!collapsed) setHubOpen(e.currentTarget.open); }}>
              <summary>Hub financeiro</summary>
              <div className="nb-hub-list">{HUB.filter((i) => visible(i) && shows(i)).map(btn)}</div>
            </details>}
          </nav>
          {collapsed && tip && <div className="adm-tip" role="presentation" style={{ top: tip.top }}>{tip.label}</div>}
        </aside>
        <div className="main" id="conteudo">{closed && isMaster && <p className="banner warn" role="status" style={{ marginTop: 0 }}>Esta aba está desligada para a equipe. Você vê porque é Master. <Link href="/admin/manutencao">Religar em Manutenção</Link></p>}{page}</div>
      </div>
    </div>
  );
}
