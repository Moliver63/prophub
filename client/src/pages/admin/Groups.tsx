import { useState } from "react";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "../../../../server/_core/router";
import { trpc, errMsg } from "../../lib/trpc";
import { dateBR } from "@shared/format";
import { INVITE_LINK_RE } from "@shared/fxgroup";
import GroupsConfig from "./GroupsConfig";
import GroupsManual from "./GroupsManual";

const ROLE = { cliente: "Cliente", assessor: "Assessor" } as const;
const vcard = (people: { name: string; phone: string | null }[]) => people.filter((p) => p.phone && p.name)
  .map((p) => `BEGIN:VCARD\r\nVERSION:3.0\r\nFN:${p.name.replace(/[\r\n;,\\]/g, " ")}\r\nTEL;TYPE=CELL:+55${p.phone}\r\nEND:VCARD`).join("\r\n");

export default function Groups({ isMaster }: { isMaster: boolean }) {
  const [tab, setTab] = useState<"grupos" | "config" | "manual">("grupos");
  const tabs = [["grupos", "Grupos"], ...(isMaster ? [["config", "Configuração"]] : []), ["manual", "Manual passo a passo"]] as [typeof tab, string][];
  return (<>
    <h1>Grupos de câmbio</h1>
    <p className="sub">Um grupo de WhatsApp por fechamento, com cliente e assessor.</p>
    <div className="seg gr-tabs" role="tablist">{tabs.map(([k, label]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{label}</button>)}</div>
    {tab === "grupos" ? <List /> : tab === "config" && isMaster ? <GroupsConfig /> : <GroupsManual />}
  </>);
}

function List() {
  const q = trpc.groups.list.useQuery(undefined, { refetchInterval: 30_000 });
  const utils = trpc.useUtils();
  const [err, setErr] = useState("");
  const opts = { onSuccess: () => { setErr(""); void utils.groups.invalidate(); }, onError: (e: unknown) => setErr(errMsg(e)) };
  const prepare = trpc.groups.prepare.useMutation(opts);
  const d = q.data;
  if (q.error) return <p className="err" role="alert">{q.error.message}</p>;
  if (!d) return <p className="muted">Carregando…</p>;
  return (<>
    {err && <p className="err" role="alert">{err}</p>}
    {d.rows.length === 0 && <div className="card"><p className="muted">Nenhum grupo ainda. Ele aparece aqui quando um câmbio é liquidado.</p></div>}
    {d.rows.map((g) => <Card key={g.id} g={g} apiReady={d.apiReady} description={d.description[g.id]} />)}
    {d.without.length > 0 && <div className="card"><h3>Câmbios anteriores sem grupo</h3>
      {d.without.map((c) => <div className="row" key={c.id} style={{ justifyContent: "space-between", marginBottom: 8, flexWrap: "wrap" }}><span>Nº {c.id} · {c.clientName} · {dateBR(c.closedAt)}</span><button type="button" className="btn sm" disabled={prepare.isPending} onClick={() => prepare.mutate({ closingId: c.id })}>Preparar grupo</button></div>)}
    </div>}
  </>);
}

type Row = inferRouterOutputs<AppRouter>["groups"]["list"]["rows"][number];

function Card({ g, apiReady, description }: { g: Row; apiReady: boolean; description: string }) {
  const utils = trpc.useUtils();
  const [err, setErr] = useState(""), [copied, setCopied] = useState("");
  const [manualLink, setManualLink] = useState<string | null>(null);
  const [edit, setEdit] = useState<{ role: "cliente" | "assessor"; name: string; phone: string } | null>(null);
  const opts = { onSuccess: () => { setErr(""); setEdit(null); setManualLink(null); void utils.groups.invalidate(); }, onError: (e: unknown) => setErr(errMsg(e)) };
  const refresh = trpc.groups.refresh.useMutation(opts), contact = trpc.groups.setContact.useMutation(opts);
  const link = trpc.groups.setLink.useMutation(opts), confirm = trpc.groups.confirm.useMutation(opts);
  const done = g.status === "criado", open = g.status === "manual";
  const [tone, label] = g.status === "criado" ? ["ok", "Criado"] : g.status === "cancelado" ? ["bad", "Cancelado"] : g.status === "criando" ? ["warn", "Criando pela API"] : ["warn", apiReady ? "Aguardando seu clique" : "Criar no celular"];
  const copy = (what: string, text: string) => void navigator.clipboard?.writeText(text).then(() => setCopied(what));
  /** Um clique: lê o link copiado no WhatsApp, grava e envia os convites. Sem permissão para ler, abre o campo. */
  const pasteAndSend = async () => {
    const text = (await navigator.clipboard?.readText().catch(() => ""))?.trim() ?? "";
    if (INVITE_LINK_RE.test(text)) link.mutate({ id: g.id, inviteLink: text });
    else { setManualLink(""); setErr("Não achei um link de grupo copiado. Cole no campo abaixo."); }
  };
  const saveContacts = () => {
    const url = URL.createObjectURL(new Blob([vcard(g.participants)], { type: "text/vcard" }));
    const a = document.createElement("a"); a.href = url; a.download = `contatos-${g.reference}.vcf`; a.click(); URL.revokeObjectURL(url);
  };
  return (
    <div className="card">
      <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}><h3 style={{ margin: 0 }}>{g.subject}</h3><span className={`pill ${tone}`}>{label}</span></div>
      <p className="small muted">Fechamento nº {g.closingId} · {dateBR(g.createdAt)}</p>
      {g.note && <p className="small">{g.note}</p>}
      <ul className="gr-people">{g.participants.map((p, i) => (
        <li key={p.role}>
          <div><b>{ROLE[p.role]}</b> {p.name || <span className="muted">sem assessor definido</span>}<br /><span className="small muted">{p.phone ?? "Falta o WhatsApp"}{done && p.email ? ` · ${p.simulated ? "e-mail simulado (envio desligado)" : p.emailedAt ? "e-mail enviado" : "e-mail não enviado"}` : ""}</span></div>
          <div className="row">
            {done && g.messages[i] && p.phone && <a className="btn sm" target="_blank" rel="noreferrer" href={`https://wa.me/55${p.phone}?text=${encodeURIComponent(g.messages[i]!)}`}>Enviar no WhatsApp</a>}
            {g.status !== "cancelado" && <button type="button" className="btn sm ghost" onClick={() => setEdit({ role: p.role, name: p.name, phone: p.phone ?? "" })}>Editar</button>}
          </div>
        </li>))}</ul>
      {edit && <form className="gr-inline" onSubmit={(e) => { e.preventDefault(); contact.mutate({ id: g.id, ...edit }); }}>
        <label className="gr-field"><span>Nome do {edit.role}</span><input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></label>
        <label className="gr-field"><span>WhatsApp com DDD</span><input type="tel" value={edit.phone} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} /></label>
        <div className="row"><button className="btn primary sm">Salvar contato</button><button type="button" className="btn sm ghost" onClick={() => setEdit(null)}>Cancelar</button></div>
      </form>}
      {g.status !== "cancelado" && <p className="gr-preview small"><b>Mensagem de convite:</b> {g.preview}</p>}
      {open && !apiReady && <ol className="small gr-how"><li>Salve os contatos e crie o grupo no WhatsApp com o nome copiado.</li><li>No grupo, toque em "Convidar via link" e em "Copiar link".</li><li>Volte aqui e clique em "Colar link e enviar".</li></ol>}
      {err && <p className="err" role="alert">{err}</p>}
      {manualLink !== null && <form className="gr-inline" onSubmit={(e) => { e.preventDefault(); link.mutate({ id: g.id, inviteLink: manualLink }); }}>
        <label className="gr-field"><span>Link do grupo</span><input value={manualLink} onChange={(e) => setManualLink(e.target.value)} placeholder="https://chat.whatsapp.com/…" /></label>
        <div className="row"><button className="btn primary sm">Salvar link</button></div></form>}
      {g.status !== "cancelado" && <div className="row gr-actions">
        {open && apiReady && <button type="button" className="btn primary sm" disabled={confirm.isPending} onClick={() => confirm.mutate({ id: g.id })}>Confirmar e criar grupo</button>}
        {open && !apiReady && <button type="button" className="btn primary sm" disabled={link.isPending} onClick={() => void pasteAndSend()}>Colar link e enviar</button>}
        {!done && <button type="button" className="btn sm" onClick={() => copy("nome", g.subject)}>{copied === "nome" ? "Nome copiado" : "Copiar nome"}</button>}
        {!done && <button type="button" className="btn sm" onClick={() => copy("desc", description)}>{copied === "desc" ? "Descrição copiada" : "Copiar descrição"}</button>}
        {!done && <button type="button" className="btn sm" onClick={saveContacts}>Salvar contatos</button>}
        <button type="button" className="btn sm ghost" onClick={() => refresh.mutate({ id: g.id })}>Atualizar contatos</button>
        {done && <button type="button" className="btn sm ghost" onClick={() => setManualLink(g.inviteLink ?? "")}>Trocar link</button>}
      </div>}
    </div>
  );
}
