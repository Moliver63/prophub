import { useState } from "react";
import { trpc, errMsg } from "../../lib/trpc";
import MailLog from "./MailLog";

type Tab = "inbox" | "sent" | "archived" | "trash" | "log";
const TABS: { v: Tab; label: string }[] = [
  { v: "inbox", label: "Entrada" }, { v: "sent", label: "Enviados" }, { v: "archived", label: "Arquivadas" }, { v: "trash", label: "Lixeira" }, { v: "log", label: "Registro do sistema" },
];
const when = (d: string | Date) => new Date(d).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const nameOf = (from: string) => from.replace(/<.*>/, "").replace(/"/g, "").trim() || from;
const size = (b: number) => (b < 1024 ? `${b} B` : b < 1048576 ? `${Math.round(b / 1024)} KB` : `${(b / 1048576).toFixed(1)} MB`);

/** Caixa de entrada do Master: recebe pelo Resend, responde, arquiva e envia e-mail novo. */
export default function Inbox() {
  const [tab, setTab] = useState<Tab>("inbox");
  const [sel, setSel] = useState<number | null>(null);
  const [reply, setReply] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [compose, setCompose] = useState<{ to: string; subject: string; body: string } | null>(null);
  const utils = trpc.useUtils();
  const folder = tab === "archived" || tab === "trash" ? tab : "inbox";
  const list = trpc.admin.emailsList.useQuery({ folder }, { enabled: tab === "inbox" || tab === "archived" || tab === "trash", refetchInterval: 30_000 });
  const sent = trpc.admin.emailsListSent.useQuery(undefined, { enabled: tab === "sent" });
  const unread = trpc.admin.emailsCountUnread.useQuery(undefined, { refetchInterval: 30_000 });
  const refresh = () => { utils.admin.emailsList.invalidate(); utils.admin.emailsCountUnread.invalidate(); utils.admin.emailsListSent.invalidate(); };
  const flag = trpc.admin.emailsFlag.useMutation({ onSuccess: refresh });
  const del = trpc.admin.emailsDeletePermanent.useMutation({ onSuccess: () => { refresh(); setSel(null); } });
  const send = trpc.admin.emailsReply.useMutation({ onSuccess: () => { refresh(); setReply(""); setMsg({ ok: true, text: "Resposta enviada." }); }, onError: (e) => setMsg({ ok: false, text: errMsg(e) }) });
  const sendNew = trpc.admin.emailsSendNew.useMutation({ onSuccess: () => { refresh(); setCompose(null); setMsg({ ok: true, text: "E-mail enviado." }); }, onError: (e) => setMsg({ ok: false, text: errMsg(e) }) });
  const rows = list.data ?? [];
  const cur = rows.find((m) => m.id === sel) ?? null;
  const open = (m: (typeof rows)[number]) => { setSel(m.id); setReply(""); setMsg(null); if (!m.isRead) flag.mutate({ id: m.id, flag: "isRead", value: true }); };
  const n = unread.data ?? 0;

  return (
    <div>
      <div className="row between" style={{ alignItems: "center", marginBottom: 12 }}>
        <div>
          <h1 style={{ fontSize: 22, margin: 0 }}>Caixa de e-mails</h1>
          <p className="muted small" style={{ margin: "4px 0 0" }}>{n > 0 ? `${n} ${n === 1 ? "mensagem não lida" : "mensagens não lidas"}` : "Tudo lido"}</p>
        </div>
        <button className="btn primary" onClick={() => { setCompose({ to: "", subject: "", body: "" }); setMsg(null); }}>Novo e-mail</button>
      </div>
      <div role="tablist" aria-label="Pastas" style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 12 }}>
        {TABS.map((t) => (
          <button key={t.v} role="tab" aria-selected={tab === t.v} className={`btn sm ${tab === t.v ? "primary" : ""}`} onClick={() => { setTab(t.v); setSel(null); setMsg(null); }}>
            {t.label}{t.v === "inbox" && n > 0 ? ` (${n})` : ""}
          </button>
        ))}
      </div>
      {msg && <p role={msg.ok ? "status" : "alert"} className="small" style={{ color: msg.ok ? "inherit" : "#b3261e" }}>{msg.text}</p>}

      {compose && (
        <form className="card stack" style={{ marginBottom: 12 }} onSubmit={(e) => { e.preventDefault(); sendNew.mutate(compose); }}>
          <label className="small">Para<input type="email" required value={compose.to} onChange={(e) => setCompose({ ...compose, to: e.target.value })} /></label>
          <label className="small">Assunto<input required maxLength={200} value={compose.subject} onChange={(e) => setCompose({ ...compose, subject: e.target.value })} /></label>
          <label className="small">Mensagem<textarea required rows={6} value={compose.body} onChange={(e) => setCompose({ ...compose, body: e.target.value })} /></label>
          <div className="row" style={{ gap: 8 }}><button className="btn primary" disabled={sendNew.isPending}>{sendNew.isPending ? "Enviando…" : "Enviar"}</button><button type="button" className="btn" onClick={() => setCompose(null)}>Cancelar</button></div>
        </form>
      )}

      {tab === "log" ? <MailLog embedded /> : tab === "sent" ? (
        <div className="tablewrap"><table><thead><tr><th>Quando</th><th>Para</th><th>Assunto</th><th>Enviado por</th></tr></thead><tbody>
          {(sent.data ?? []).map((m) => <tr key={m.id}><td className="nowrap">{when(m.createdAt)}</td><td>{m.toAddress}</td><td>{m.subject}</td><td>{m.sentBy ?? "—"}</td></tr>)}
          {!sent.data?.length && <tr><td colSpan={4} className="muted">Nenhum e-mail enviado por aqui ainda.</td></tr>}
        </tbody></table></div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "minmax(240px, 340px) 1fr", gap: 12, alignItems: "start" }}>
          <div className="card" style={{ padding: 0, maxHeight: 620, overflowY: "auto" }}>
            {list.isLoading && <p className="muted small" style={{ padding: 14 }}>Carregando…</p>}
            {rows.map((m) => (
              <button key={m.id} onClick={() => open(m)} aria-current={sel === m.id} style={{ display: "block", width: "100%", textAlign: "left", padding: "10px 14px", border: 0, borderBottom: "1px solid var(--line, #e3e7ee)", background: sel === m.id ? "var(--soft, #f2f4f8)" : "transparent", cursor: "pointer" }}>
                <div className="row between" style={{ gap: 8 }}><span style={{ fontWeight: m.isRead ? 500 : 800 }}>{nameOf(m.fromAddress)}</span><span className="muted small nowrap">{when(m.createdAt)}</span></div>
                <div style={{ fontWeight: m.isRead ? 400 : 700, fontSize: 13 }}>{m.subject}</div>
                <div className="muted small" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{(m.bodyText ?? "").slice(0, 90)}</div>
              </button>
            ))}
            {!list.isLoading && !rows.length && <p className="muted small" style={{ padding: 14 }}>{tab === "inbox" ? "Nenhuma mensagem recebida ainda." : "Pasta vazia."}</p>}
          </div>
          <div className="card">
            {!cur ? <p className="muted">Selecione uma mensagem.</p> : (<>
              <h2 style={{ fontSize: 18, margin: "0 0 4px" }}>{cur.subject}</h2>
              <p className="muted small" style={{ margin: 0 }}>De {cur.fromAddress} · {when(cur.createdAt)}{cur.isReplied ? " · respondida" : ""}</p>
              <div className="row" style={{ gap: 6, margin: "10px 0", flexWrap: "wrap" }}>
                <button className="btn sm" onClick={() => flag.mutate({ id: cur.id, flag: "isRead", value: false })}>Marcar como não lida</button>
                {tab !== "archived" ? <button className="btn sm" onClick={() => { flag.mutate({ id: cur.id, flag: "isArchived", value: true }); setSel(null); }}>Arquivar</button> : <button className="btn sm" onClick={() => { flag.mutate({ id: cur.id, flag: "isArchived", value: false }); setSel(null); }}>Voltar para a entrada</button>}
                {tab !== "trash" ? <button className="btn sm" onClick={() => { flag.mutate({ id: cur.id, flag: "isDeleted", value: true }); setSel(null); }}>Lixeira</button> : (<>
                  <button className="btn sm" onClick={() => { flag.mutate({ id: cur.id, flag: "isDeleted", value: false }); setSel(null); }}>Restaurar</button>
                  <button className="btn sm" onClick={() => { if (confirm("Excluir esta mensagem de vez? Não dá para desfazer.")) del.mutate({ id: cur.id }); }}>Excluir de vez</button>
                </>)}
              </div>
              {!!cur.attachments?.length && <div className="row" style={{ gap: 6, flexWrap: "wrap", marginBottom: 8 }}>{cur.attachments.map((a) => <Attachment key={a.id} messageId={cur.id} a={a} />)}</div>}
              <pre style={{ whiteSpace: "pre-wrap", fontFamily: "inherit", margin: "8px 0 16px" }}>{cur.bodyText || "(sem conteúdo)"}</pre>
              {tab === "inbox" && (
                <form className="stack" onSubmit={(e) => { e.preventDefault(); send.mutate({ id: cur.id, body: reply }); }}>
                  <label className="small">Responder<textarea rows={5} value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Escreva a resposta" /></label>
                  <div><button className="btn primary" disabled={!reply.trim() || send.isPending}>{send.isPending ? "Enviando…" : "Enviar resposta"}</button></div>
                </form>
              )}
            </>)}
          </div>
        </div>
      )}
    </div>
  );
}

function Attachment({ messageId, a }: { messageId: number; a: { id: string; filename: string; size: number } }) {
  const utils = trpc.useUtils();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  return (
    <span>
      <button className="btn sm" disabled={busy} onClick={async () => { setBusy(true); setErr(""); try { const { url } = await utils.admin.emailsAttachmentLink.fetch({ messageId, attachmentId: a.id }); window.open(url, "_blank", "noopener,noreferrer"); } catch (x) { setErr(errMsg(x)); } finally { setBusy(false); } }}>
        {a.filename} ({size(a.size)})
      </button>
      {err && <span role="alert" className="small" style={{ color: "#b3261e" }}> {err}</span>}
    </span>
  );
}
