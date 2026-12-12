import { Link } from "wouter";
import { Logo } from "../../components/ui";

/** Tela de início, no mesmo formato da aba Início do CRM de origem. */
export default function Inicio({ waiting = 0, fxWaiting = 0 }: { waiting?: number; fxWaiting?: number }) {
  return (
    <>
    {waiting > 0 && <div className="home-alert" role="status"><b>{waiting} {waiting === 1 ? "cadastro aguardando" : "cadastros aguardando"} aprovação.</b> <Link href="/admin/usuarios">Revisar e liberar</Link></div>}
    {fxWaiting > 0 && <div className="home-alert" role="status"><b>{fxWaiting} {fxWaiting === 1 ? "pedido de cotação de câmbio aguardando" : "pedidos de cotação de câmbio aguardando"} a equipe.</b> <Link href="/admin/crm/cambio?v=consultas">Abrir pedidos</Link></div>}
    <section className="home-brand" aria-labelledby="home-slogan">
      <Logo className="home-logo" dark />
      <h2 id="home-slogan">Cuidamos do que é seu e do que ainda será</h2>
      <a className="home-site" href="https://www.proposito.partners" target="_blank" rel="noopener noreferrer">Visitar o site da Propósito Partners</a>
    </section>
    </>
  );
}
