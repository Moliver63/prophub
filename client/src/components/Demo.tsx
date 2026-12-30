import { DEMO_KEY } from "@shared/branddemo";

const leave = () => { try { sessionStorage.removeItem(DEMO_KEY); } catch { /* segue */ } location.href = "/admin/manutencao#white-label"; };

/** Faixa fixa da demonstração: sempre visível, para ninguém confundir com o site de verdade da empresa. */
export function DemoBar() {
  return <div className="demo-bar" role="status"><span><b>Demonstração.</b> Nada é enviado.</span><button type="button" className="btn sm" onClick={leave}>Sair</button></div>;
}
/** Login, painel e hub não abrem na demonstração, porque mostrariam dados reais. */
export function DemoClosed() {
  return <div className="login"><div className="card"><h1 style={{ fontSize: 20 }}>Esta área não abre na demonstração</h1><p className="muted">Login, painel e hub usam dados reais de clientes. A demonstração mostra só o site público.</p><a href="/" className="btn primary">Voltar ao início</a></div></div>;
}
