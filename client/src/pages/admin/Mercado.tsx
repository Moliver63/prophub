import { trpc } from "../../lib/trpc";
import { dateBR } from "@shared/format";

/** Notícias de economia da Agência Brasil, como na aba Notícias Mercado do CRM de origem. */
export default function Mercado() {
  const q = trpc.crm.news.useQuery(undefined, { refetchInterval: 10 * 60_000, staleTime: 5 * 60_000 });
  const items = q.data?.items ?? [];
  return (
    <div className="crm">
      <h1>Notícias Mercado</h1>
      <p className="sub">Manchetes de economia da <a href="https://agenciabrasil.ebc.com.br/economia" target="_blank" rel="noopener noreferrer">Agência Brasil</a>, atualizadas a cada 10 minutos.</p>
      {q.isLoading && <p className="muted" role="status">Carregando notícias…</p>}
      {q.isSuccess && q.data.state === "unavailable" && <p className="muted" role="status">Atualização indisponível no momento. Tente novamente em instantes.</p>}
      {items.length > 0 && (
        <div className="news-grid">
          {items.map((n) => (
            <article className="news-card" key={n.url}>
              <time dateTime={n.date}>{dateBR(n.date + "T12:00:00")}</time>
              <h3><a href={n.url} target="_blank" rel="noopener noreferrer">{n.title}</a></h3>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
