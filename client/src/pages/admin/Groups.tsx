import { useState } from "react";
import { trpc, errMsg } from "../../lib/trpc";
import { dateBR } from "@shared/format";

const STATUS: Record<string, [string, string]> = { manual: ["warn", "Criar no celular"], criando: ["warn", "Criando pela API"], criado: ["ok", "Criado"], cancelado: ["bad", "Cancelado"] };
const ROLE = { cliente: "Cliente", assessor: "Assessor" } as const;

export default function Groups() {
  const q = trpc.groups.list.useQuery(undefined, { refetchInterval: 30_000 });
  const utils = trpc.useUtils();
  const [err, setErr] = useState("");
  const opts = { onSuccess: () => { setErr(""); void utils.groups.list.invalidate(); }, onError: (e: unknown) => setErr(errMsg(e)) };
  const prepare = trpc.groups.prepare.useMutation(opts), refresh = trpc.groups.refresh.useMutation(opts), contact = trpc.groups.setContact.useMutation(opts);
  const link = trpc.groups.setLink.useMutation(opts), retry = trpc.groups.retryApi.useMutation(opts);
  const d = q.data;
  if (q.error) return <p className="err" role="alert">{q.error.message}</p>;
  if (!d) return <p className="muted">Carregando…</p>;
  const copy = (t: string) => void navigator.clipboard?.writeText(t);
  return (<>
    <h1>Grupos de câmbio</h1>
    <p className="sub">Um grupo por fechamento, com cliente e assessor. {d.apiReady ? "Criação pela API oficial ligada." : "API oficial desligada: o grupo é criado no celular e o link é colado aqui."}</p>
    {err && <p className="err" role="alert">{err}</p>}
    {d.rows.length === 0 && <div className="card"><p className="muted">Nenhum grupo ainda. Ele aparece aqui quando um câmbio é liquidado.</p></div>}
    {d.rows.map((g) => (
      <div className="card" key={g.id}>
        <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}><h3 style={{ margin: 0 }}>{g.subject}</h3><span className={`pill ${STATUS[g.status]?.[0]}`}>{STATUS[g.status]?.[1] ?? g.status}</span></div>
        <p className="small muted">Fechamento nº {g.closingId}, registrado em {dateBR(g.createdAt)}.</p>
        {g.note && <p className="small">{g.note}</p>}
        <div className="tablewrap"><table><thead><tr><th>Quem</th><th>Nome</th><th>WhatsApp</th><th>Convite</th></tr></thead><tbody>
          {g.participants.map((p, i) => (
            <tr key={p.role}><td>{ROLE[p.role]}</td><td>{p.name || <span className="muted">Sem assessor definido</span>}</td>
              <td>{p.phone ?? <span className="muted">Falta</span>} {g.status !== "cancelado" && <button type="button" className="btn sm ghost" onClick={() => {
                const name = window.prompt(`Nome do ${p.role}`, p.name); if (!name) return;
                const phone = window.prompt("WhatsApp com DDD", p.phone ?? ""); if (!phone) return;
                contact.mutate({ id: g.id, role: p.role, name, phone });
              }}>Editar</button>}</td>
              <td>{g.messages[i] ? <>{p.phone && <a className="btn sm" target="_blank" rel="noreferrer" href={`https://wa.me/55${p.phone}?text=${encodeURIComponent(g.messages[i]!)}`}>Enviar no WhatsApp</a>} <span className="small muted">{p.emailedAt ? "E-mail enviado" : "E-mail não enviado"}</span></> : <span className="muted small">Depois do link</span>}</td></tr>))}
        </tbody></table></div>
        {g.status !== "cancelado" && <div className="row" style={{ marginTop: 12, flexWrap: "wrap" }}>
          <button type="button" className="btn sm" onClick={() => copy(g.subject)}>Copiar nome</button>
          <button type="button" className="btn sm" onClick={() => copy(d.description[g.id])}>Copiar descrição</button>
          <button type="button" className="btn sm" onClick={() => refresh.mutate({ id: g.id })}>Atualizar contatos</button>
          {d.apiReady && g.status === "manual" && <button type="button" className="btn sm" disabled={retry.isPending} onClick={() => retry.mutate({ id: g.id })}>Tentar pela API</button>}
          <button type="button" className="btn primary sm" onClick={() => { const v = window.prompt("Link de convite do grupo", g.inviteLink ?? "https://chat.whatsapp.com/"); if (v) link.mutate({ id: g.id, inviteLink: v }); }}>{g.inviteLink ? "Trocar link" : "Colar link do grupo"}</button>
        </div>}
      </div>))}
    {d.without.length > 0 && <div className="card"><h3>Câmbios sem grupo</h3>
      {d.without.map((c) => <div className="row" key={c.id} style={{ justifyContent: "space-between", marginBottom: 6 }}><span>Nº {c.id} · {c.clientName} · {dateBR(c.closedAt)}</span><button type="button" className="btn sm" disabled={prepare.isPending} onClick={() => prepare.mutate({ closingId: c.id })}>Preparar grupo</button></div>)}
    </div>}
  </>);
}
