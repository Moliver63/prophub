import { Link } from "wouter";
import { trpc } from "../../lib/trpc";
import { STAGES, SERVICE_BY_KEY } from "@shared/catalog";
import { brl } from "@shared/format";

const stageLabel = (k: string) => STAGES.find((s) => s.key === k)?.label ?? k;
const svc = (l: string[]) => l.map((x) => SERVICE_BY_KEY[x as keyof typeof SERVICE_BY_KEY]?.label ?? x).join(", ");
const day = (d: string | Date | null) => (d ? new Date(d).toLocaleDateString("pt-BR") : "—");

/** Lista curta das demandas que o Master atribuiu a quem está logado. */
export function MyDemandsCard() {
  const q = trpc.admin.myDemands.useQuery();
  const rows = q.data ?? [];
  if (q.isLoading || q.error || !rows.length) return null;
  return (
    <section className="card" style={{ marginBottom: 16 }} aria-label="Demandas sob sua responsabilidade">
      <h2 className="h3" style={{ marginTop: 0 }}>Demandas para você atender ({rows.length})</h2>
      <div className="tablewrap"><table>
        <thead><tr><th>Protocolo</th><th>Cliente</th><th>Serviços</th><th>Etapa</th><th>Valor</th><th>Atribuída em</th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.id}>
            <td><Link href={`/hub/atendimento/${r.id}`}>{r.protocol}</Link></td>
            <td>{r.name || r.contact}</td><td>{svc(r.services as string[])}</td><td>{stageLabel(r.stage)}</td>
            <td className="num">{r.amount ? brl(Number(r.amount)) : "—"}</td><td className="nowrap">{day(r.assignedAt)}</td>
          </tr>))}</tbody>
      </table></div>
    </section>
  );
}

/** Demanda atribuída: contato e escopo, somente leitura. Documentos e KYC ficam com a equipe interna. */
export default function MyDemand({ id }: { id: number }) {
  const q = trpc.admin.myDemand.useQuery({ id });
  if (q.isLoading) return null;
  if (q.error || !q.data) return <div className="wrap narrow page-head"><h1 className="page-title">Demanda não encontrada</h1><p className="muted">{q.error?.message ?? "Ela não está atribuída a você."}</p><Link href="/hub" className="btn">Voltar ao hub</Link></div>;
  const d = q.data;
  return (
    <div className="wrap narrow">
      <Link href="/hub" className="small">← Hub</Link>
      <div className="page-head"><span className="eyebrow">Demanda {d.protocol}</span><h1 className="page-title">{d.name || d.contactName}</h1>
        <p className="muted">{svc(d.services as string[])} · {d.profile} · etapa: {stageLabel(d.stage)}</p></div>
      <div className="card">
        <h3 style={{ marginTop: 0 }}>Contato</h3>
        <dl className="grid2" style={{ margin: 0 }}>
          <div><dt className="small muted">Nome</dt><dd>{d.contactName}{d.contactRole ? `, ${d.contactRole}` : ""}</dd></div>
          <div><dt className="small muted">E-mail</dt><dd><a href={`mailto:${d.contactEmail}`}>{d.contactEmail}</a></dd></div>
          <div><dt className="small muted">Telefone</dt><dd>{d.contactPhone ? <a href={`tel:${d.contactPhone}`}>{d.contactPhone}</a> : "—"}</dd></div>
          <div><dt className="small muted">Valor informado</dt><dd className="num">{d.amount ? brl(Number(d.amount)) : "—"}</dd></div>
          <div><dt className="small muted">Abertura</dt><dd>{day(d.createdAt)}</dd></div>
          <div><dt className="small muted">Atribuída em</dt><dd>{day(d.assignedAt)}{d.assignedBy ? ` por ${d.assignedBy}` : ""}</dd></div>
        </dl>
      </div>
      {d.clientNote && <div className="card" style={{ marginTop: 12 }}><h3 style={{ marginTop: 0 }}>Observações do cliente</h3><p style={{ margin: 0, whiteSpace: "pre-wrap" }}>{d.clientNote}</p></div>}
      <p className="muted small" style={{ marginTop: 12 }}>Mudança de etapa, documentos e dados cadastrais ficam com a equipe interna. Fale com o Master se precisar de acesso a algum deles.</p>
    </div>
  );
}
