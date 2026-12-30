import { Route, Switch, useLocation } from "wouter";
import { lazy, Suspense, useEffect, useState } from "react";
import { PublicLayout } from "./components/Layout";
import Home from "./pages/Home";
import Login from "./pages/Login";
import { ModuleGate } from "./lib/modules";
import PtaxPanel from "./components/PtaxPanel";
import CookieNotice, { readChoice, type CookieChoice } from "./components/CookieNotice";
import { trpc } from "./lib/trpc";
import { demo } from "@shared/brand";
import { demoOpens } from "@shared/branddemo";
import { DemoBar, DemoClosed } from "./components/Demo";

/** Telas carregadas sob demanda: a página inicial e o login vêm no primeiro download; o resto chega quando a pessoa abre. */
const DemandWizard = lazy(() => import("./pages/DemandWizard"));
const Track = lazy(() => import("./pages/Track"));
const IndicatorLanding = lazy(() => import("./pages/IndicatorLanding"));
const Portal = lazy(() => import("./pages/Portal"));
const Account = lazy(() => import("./pages/Account"));
const Invite = lazy(() => import("./pages/Invite"));
const Legal = lazy(() => import("./pages/Legal"));
const HubHome = lazy(() => import("./pages/hub/HubHome"));
const FxNew = lazy(() => import("./pages/hub/FxNew"));
const Inquiry = lazy(() => import("./pages/hub/Inquiry"));
const Alerts = lazy(() => import("./pages/hub/Alerts"));
const MyDemand = lazy(() => import("./pages/hub/MyDemands"));
const Admin = lazy(() => import("./pages/admin/Admin"));
const ResetPassword = lazy(() => import("./pages/ResetPassword"));
const ForgotPassword = lazy(() => import("./pages/ResetPassword").then((m) => ({ default: m.ForgotPassword })));
const ConfirmEmail = lazy(() => import("./pages/ResetPassword").then((m) => ({ default: m.ConfirmEmail })));
const Loading = () => <div className="page-loading" role="status" aria-live="polite"><span className="sr-only">Carregando…</span></div>;

/** Cadastro de cliente ainda sem aprovação e indicador não usam o hub: vai para a tela de espera em /portal, em vez de ver erros de acesso. */
function HubGate({ children }: { children: React.ReactNode }) {
  const me = trpc.auth.me.useQuery();
  const [, go] = useLocation();
  const waiting = !!me.data && ((me.data.role === "cliente" && !me.data.approved) || me.data.role === "indicador");
  useEffect(() => { if (waiting) go("/portal"); }, [waiting, go]);
  return waiting ? null : <>{children}</>;
}

/** Senha provisória definida pelo Master: leva a pessoa para Minha conta até ela trocar. */
function PwGate() {
  const me = trpc.auth.me.useQuery();
  const [loc, go] = useLocation();
  const must = !!me.data?.mustChangePassword;
  useEffect(() => { if (must && loc !== "/conta") go("/conta"); }, [must, loc, go]);
  return null;
}

function ScrollTop() { const [l] = useLocation(); useEffect(() => { if (!location.hash) window.scrollTo(0, 0); }, [l]); return null; }

/** Google Analytics só carrega depois do consentimento da pessoa (LGPD e guia de cookies da ANPD). */
function Analytics() {
  const cfg = trpc.public.config.useQuery();
  const [choice, setChoice] = useState<CookieChoice>(() => readChoice());
  useEffect(() => {
    const id = cfg.data?.ga4;
    if (!id || choice !== "all" || document.getElementById("ga4")) return;
    const s = document.createElement("script"); s.id = "ga4"; s.async = true; s.src = `https://www.googletagmanager.com/gtag/js?id=${id}`; document.head.appendChild(s);
    (window as any).dataLayer = (window as any).dataLayer || [];
    (window as any).gtag = function () { (window as any).dataLayer.push(arguments); };
    (window as any).gtag("js", new Date()); (window as any).gtag("config", id);
  }, [cfg.data, choice]);
  useEffect(() => { if (choice === "essential" && document.getElementById("ga4")) location.reload(); }, [choice]); // retirada do consentimento: recarrega sem o script
  return <CookieNotice analytics={!!cfg.data?.ga4} onChange={setChoice} />;
}

export default function App() {
  const [loc] = useLocation();
  if (demo && !demoOpens(loc)) return <><DemoClosed /><DemoBar /></>;
  return (
    <>
      {demo && <DemoBar />}
      <ScrollTop /><PwGate />{!demo && <Analytics />}<PtaxPanel />
      <Suspense fallback={<Loading />}>
      <Switch>
        <Route path="/entrar" component={Login} />
        <Route path="/convite/:token">{(p) => <Invite token={p.token} />}</Route>
        <Route path="/esqueci-senha" component={ForgotPassword} />
        <Route path="/redefinir-senha/:token">{(p) => <ResetPassword token={p.token} />}</Route>
        <Route path="/confirmar-email/:token">{(p) => <ConfirmEmail token={p.token} />}</Route>
        <Route path="/admin/*?" component={Admin} />
        <Route path="/admin" component={Admin} />
        <Route>
          <PublicLayout>
            <Switch>
              <Route path="/" component={Home} />
              <Route path="/demanda">{() => <ModuleGate mod="site_demanda"><DemandWizard /></ModuleGate>}</Route>
              <Route path="/acompanhar">{() => <ModuleGate mod="site_acompanhar"><Track /></ModuleGate>}</Route>
              <Route path="/indicador">{() => <ModuleGate mod="site_indicador"><IndicatorLanding /></ModuleGate>}</Route>
              <Route path="/portal" component={Portal} />
              <Route path="/conta" component={Account} />
              <Route path="/termos-de-uso">{() => <Legal slug="termos" />}</Route>
              <Route path="/politica-de-privacidade">{() => <Legal slug="privacidade" />}</Route>
              <Route path="/politica-de-uso">{() => <Legal slug="uso" />}</Route>
              <Route path="/hub">{() => <ModuleGate mod="site_hub_cliente"><HubGate><HubHome /></HubGate></ModuleGate>}</Route>
              <Route path="/hub/cambio/nova">{() => <ModuleGate mod="site_hub_cliente"><HubGate><FxNew /></HubGate></ModuleGate>}</Route>
              <Route path="/hub/atendimento/:id">{(p) => <ModuleGate mod="site_hub_cliente"><HubGate><MyDemand id={Number(p.id)} /></HubGate></ModuleGate>}</Route>
              <Route path="/hub/alertas">{() => <ModuleGate mod="site_hub_cliente"><HubGate><Alerts /></HubGate></ModuleGate>}</Route>
              <Route path="/hub/consulta/:id">{(p) => <ModuleGate mod="site_hub_cliente"><HubGate><Inquiry id={Number(p.id)} /></HubGate></ModuleGate>}</Route>
              <Route><div className="narrow page-head"><h1 className="page-title">Página não encontrada</h1></div></Route>
            </Switch>
          </PublicLayout>
        </Route>
      </Switch>
      </Suspense>
    </>
  );
}
