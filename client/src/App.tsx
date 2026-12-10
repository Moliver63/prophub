import { Route, Switch, useLocation } from "wouter";
import { useEffect, useState } from "react";
import { PublicLayout } from "./components/Layout";
import Home from "./pages/Home";
import DemandWizard from "./pages/DemandWizard";
import Track from "./pages/Track";
import IndicatorLanding from "./pages/IndicatorLanding";
import Login from "./pages/Login";
import Portal from "./pages/Portal";
import Account from "./pages/Account";
import Invite from "./pages/Invite";
import { ConfirmEmail, ForgotPassword, ResetPassword } from "./pages/EmailLinks";
import PtaxPanel from "./components/PtaxPanel";
import CookieNotice, { readChoice, type CookieChoice } from "./components/CookieNotice";
import Legal from "./pages/Legal";
import HubHome from "./pages/hub/HubHome";
import FxNew from "./pages/hub/FxNew";
import Inquiry from "./pages/hub/Inquiry";
import Alerts from "./pages/hub/Alerts";
import Admin from "./pages/admin/Admin";
import { trpc } from "./lib/trpc";

/** Cadastro de cliente ainda sem aprovação não usa o hub: vai para a tela de espera em /portal, em vez de ver erros de acesso. */
function HubGate({ children }: { children: React.ReactNode }) {
  const me = trpc.auth.me.useQuery();
  const [, go] = useLocation();
  const waiting = !!me.data && me.data.role === "cliente" && !me.data.approved;
  useEffect(() => { if (waiting) go("/portal"); }, [waiting, go]);
  return waiting ? null : <>{children}</>;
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
  return (
    <>
      <ScrollTop /><Analytics /><PtaxPanel />
      <Switch>
        <Route path="/entrar" component={Login} />
        <Route path="/confirmar-email" component={ConfirmEmail} />
        <Route path="/recuperar-senha" component={ForgotPassword} />
        <Route path="/redefinir-senha" component={ResetPassword} />
        <Route path="/convite/:token">{(p) => <Invite token={p.token} />}</Route>
        <Route path="/admin/*?" component={Admin} />
        <Route path="/admin" component={Admin} />
        <Route>
          <PublicLayout>
            <Switch>
              <Route path="/" component={Home} />
              <Route path="/demanda" component={DemandWizard} />
              <Route path="/acompanhar" component={Track} />
              <Route path="/indicador" component={IndicatorLanding} />
              <Route path="/portal" component={Portal} />
              <Route path="/conta" component={Account} />
              <Route path="/termos-de-uso">{() => <Legal slug="termos" />}</Route>
              <Route path="/politica-de-privacidade">{() => <Legal slug="privacidade" />}</Route>
              <Route path="/politica-de-uso">{() => <Legal slug="uso" />}</Route>
              <Route path="/hub">{() => <HubGate><HubHome /></HubGate>}</Route>
              <Route path="/hub/cambio/nova">{() => <HubGate><FxNew /></HubGate>}</Route>
              <Route path="/hub/alertas">{() => <HubGate><Alerts /></HubGate>}</Route>
              <Route path="/hub/consulta/:id">{(p) => <HubGate><Inquiry id={Number(p.id)} /></HubGate>}</Route>
              <Route><div className="narrow page-head"><h1 className="page-title">Página não encontrada</h1></div></Route>
            </Switch>
          </PublicLayout>
        </Route>
      </Switch>
    </>
  );
}
