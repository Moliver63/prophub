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
import PtaxPanel from "./components/PtaxPanel";
import CookieNotice, { readChoice, type CookieChoice } from "./components/CookieNotice";
import Legal from "./pages/Legal";
import HubHome from "./pages/hub/HubHome";
import FxNew from "./pages/hub/FxNew";
import Inquiry from "./pages/hub/Inquiry";
import Alerts from "./pages/hub/Alerts";
import Admin from "./pages/admin/Admin";
import { trpc } from "./lib/trpc";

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
        <Route path="/convite/:token">{(p) => <Invite token={p.token} />}</Route>
        <Route path="/admin/:rest*" component={Admin} />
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
              <Route path="/hub" component={HubHome} />
              <Route path="/hub/cambio/nova" component={FxNew} />
              <Route path="/hub/alertas" component={Alerts} />
              <Route path="/hub/consulta/:id">{(p) => <Inquiry id={Number(p.id)} />}</Route>
              <Route><div className="narrow page-head"><h1 className="page-title">Página não encontrada</h1></div></Route>
            </Switch>
          </PublicLayout>
        </Route>
      </Switch>
    </>
  );
}
