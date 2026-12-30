import { Link } from "wouter";
import { Logo } from "../../components/ui";
import { trpc } from "../../lib/trpc";
import { brand } from "@shared/brand";

/** Tudo que falta preencher ou decidir. Some conforme cada item é resolvido. */
function PendingList() {
  const q = trpc.hub.pending.useQuery(undefined, { refetchInterval: 60_000 });
  if (!q.data?.length) return null;
  return (
    <section className="card pending" aria-labelledby="pending-title">
      <h2 id="pending-title">Falta fazer <span className="pill warn">{q.data.length}</span></h2>
      <ul>{q.data.map((i) => <li key={i.key}>
        <div><b>{i.title}</b>{i.blocks && <span className="pill bad">Trava o câmbio</span>}<p>{i.detail}</p></div>
        <Link href={i.link} className="btn sm">{i.action}</Link>
      </li>)}</ul>
    </section>
  );
}

/** Tela de início, no mesmo formato da aba Início do CRM de origem. */
export default function Inicio({ waiting = 0, fxWaiting = 0, isMaster = false }: { waiting?: number; fxWaiting?: number; isMaster?: boolean }) {
  return (
    <>
    {waiting > 0 && <div className="home-alert" role="status"><b>{waiting} {waiting === 1 ? "cadastro aguardando" : "cadastros aguardando"} aprovação.</b> <Link href="/admin/usuarios">Revisar e liberar</Link></div>}
    {fxWaiting > 0 && <div className="home-alert" role="status"><b>{fxWaiting} {fxWaiting === 1 ? "pedido de cotação de câmbio aguardando" : "pedidos de cotação de câmbio aguardando"} a equipe.</b> <Link href="/admin/cambio">Abrir pedidos</Link></div>}
    {isMaster && <PendingList />}
    <section className="home-brand" aria-labelledby="home-slogan">
      <Logo className="home-logo" dark />
      <h2 id="home-slogan">Cuidamos do que é seu e do que ainda será</h2>
      {brand.website && <a className="home-site" href={brand.website} target="_blank" rel="noopener noreferrer">Visitar o site {brand.da} {brand.company}</a>}
    </section>
    </>
  );
}
