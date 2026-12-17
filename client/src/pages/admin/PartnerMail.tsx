import { useState } from "react";
import { trpc, errMsg } from "../../lib/trpc";
import { PARTNER_MAIL_TEMPLATES, MAX_COPIES, fillMail, isEmail, parseCopies, type PartnerMailPurpose } from "@shared/partnerEmail";

type Source = "cadastro" | "base";
type Attached = { id: string; filename: string; size: number };
const MAX_FILES = 5;
const MAX_BYTES = 10 * 1024 * 1024;
const MAX = 30;
const STATUS: Record<string, [string, string]> = { enviado: ["Enviado", "ok"], falhou: ["Falhou", "bad"], simulado: ["Simulado (sem Resend)", "warn"], sem_email: ["Sem e-mail no cadastro", "warn"], repetido: ["Já enviado há pouco", "warn"] };
const when = (d: string | Date) => new Date(d).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" });

/** Seleção de linhas e janela de envio, usada nas duas telas de parceiros. Só aparece para o Master. */
export function usePartnerMail(source: Source) {
  const me = trpc.auth.me.useQuery();
  const enabled = me.data?.role === "master";
  const [sel, setSel] = useState<number[]>([]);
  const [open, setOpen] = useState<number[] | null>(null);
  const toggle = (id: number) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length < MAX ? [...s, id] : s));
  return {
    enabled,
    check: (id: number, name: string) => <input type="checkbox" aria-label={`Selecionar ${name}`} checked={sel.includes(id)} onChange={() => toggle(id)} />,
    link: (id: number) => <button type="button" className="linkbtn" onClick={() => setOpen([id])}>E-mail</button>,
    bar: enabled && sel.length > 0 ? (
      <div className="row" style={{ gap: 8, margin: "0 0 10px", alignItems: "center" }}>
        <button type="button" className="btn primary sm" onClick={() => setOpen(sel)}>Enviar e-mail para {sel.length} {sel.length === 1 ? "selecionado" : "selecionados"}</button>
        <button type="button" className="btn sm" onClick={() => setSel([])}>Limpar seleção</button>
        <span className="muted small">Cada um recebe o seu, separado. Máximo de {MAX} por vez.</span>
      </div>
    ) : null,
    node: enabled && open ? <PartnerMailModal source={source} ids={open} onClose={() => setOpen(null)} /> : null,
  };
}

function PartnerMailModal({ source, ids, onClose }: { source: Source; ids: number[]; onClose: () => void }) {
  const utils = trpc.useUtils();
  const rec = trpc.partnerMail.recipients.useQuery({ source, ids });
  const single = ids.length === 1 ? ids[0] : null;
  const history = trpc.partnerMail.history.useQuery({ source, id: single ?? 0 }, { enabled: single != null });
  const first = "apresentacao" as PartnerMailPurpose;
  const [f, setF] = useState({ purpose: first, subject: PARTNER_MAIL_TEMPLATES[first].subject, body: PARTNER_MAIL_TEMPLATES[first].body, attachContract: false });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [repeat, setRepeat] = useState(false);
  const me = trpc.auth.me.useQuery();
  const [cc, setCc] = useState(""); const [bcc, setBcc] = useState("");
  const [files, setFiles] = useState<Attached[]>([]); const [uploading, setUploading] = useState(false);
  const fileIds = files.map((x) => x.id);
  const addFiles = async (list: FileList | null) => {
    if (!list?.length) return;
    setMsg(null); setUploading(true);
    let next = files;
    try {
      for (const file of Array.from(list)) {
        if (next.length >= MAX_FILES) throw new Error(`No máximo ${MAX_FILES} arquivos.`);
        if (next.reduce((n, x) => n + x.size, file.size) > MAX_BYTES) throw new Error("Os anexos somam mais de 10 MB.");
        const body = new FormData(); body.append("file", file);
        const r = await fetch("/api/admin/mail-attachment", { method: "POST", body, credentials: "include" });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(`${file.name}: ${j.error ?? "não foi possível anexar."}`);
        next = [...next, { id: j.id, filename: j.filename, size: j.size }]; setFiles(next);
      }
    } catch (e) { fail(e); } finally { setUploading(false); }
  };
  const fail = (e: unknown) => setMsg({ ok: false, text: errMsg(e) });
  const preview = trpc.partnerMail.preview.useMutation({ onError: fail });
  const test = trpc.partnerMail.test.useMutation({ onSuccess: (r) => setMsg({ ok: true, text: r.simulated ? "Teste simulado: o Resend não está configurado neste servidor." : `Teste enviado para ${r.to}.` }), onError: fail });
  const send = trpc.partnerMail.send.useMutation({ onSuccess: () => { history.refetch(); utils.admin.emailsListSent.invalidate(); }, onError: fail });

  const rows = rec.data ?? [];
  const withMail = rows.filter((r) => r.email);
  const without = rows.filter((r) => !r.email);
  const change = (patch: Partial<typeof f>) => { setF((c) => ({ ...c, ...patch })); preview.reset(); send.reset(); setMsg(null); };
  const pick = (p: PartnerMailPurpose) => { const t = PARTNER_MAIL_TEMPLATES[p]; change({ purpose: p, subject: t.subject, body: t.body, attachContract: !!t.attachContract }); };
  const one = withMail[0] ?? rows[0];
  const submit = () => {
    const who = withMail.length === 1 ? `${withMail[0].name} (${withMail[0].email})` : `${withMail.length} destinatários`;
    const c = parseCopies(cc), b = parseCopies(bcc);
    if (c.invalid.length || b.invalid.length) return setMsg({ ok: false, text: `E-mail inválido na cópia: ${[...c.invalid, ...b.invalid].join(", ")}` });
    const extra = [files.length ? `Anexos: ${files.map((x) => x.filename).join(", ")}` : "", c.list.length ? `Cc: ${c.list.join(", ")}` : "", b.list.length ? `Cco: ${b.list.join(", ")}` : ""].filter(Boolean).join("\n");
    if (!confirm(`Enviar "${fillMail(f.subject, { nome: withMail[0].contact || withMail[0].name, remetente: me.data?.name ?? "" })}" para ${who}?${extra ? "\n" + extra : ""}`)) return;
    setMsg(null); send.mutate({ source, ids: withMail.map((r) => r.id), repeat, cc, bcc, fileIds, ...f });
  };

  return (
    <div className="crm-modal" role="dialog" aria-modal="true" aria-label="Enviar e-mail">
      <form className="card stack" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <div className="row between" style={{ alignItems: "center" }}><h2 style={{ fontSize: 20, margin: 0 }}>Enviar e-mail</h2><button type="button" className="btn sm" onClick={onClose}>Fechar</button></div>
        {rec.isLoading && <p className="muted small">Carregando…</p>}
        {!!withMail.length && <p className="small" style={{ margin: 0 }}><b>Para:</b> {withMail.map((r) => `${r.name} <${r.email}>`).join("; ")}</p>}
        {!!without.length && <div className="stack" style={{ gap: 8 }}>
          <p className="small" role="alert" style={{ margin: 0, color: "#b3261e" }}>Sem e-mail no cadastro. Preencha e salve para incluir no envio.</p>
          {without.map((r) => <MissingEmail key={r.id} source={source} id={r.id} name={r.name} onSaved={() => { rec.refetch(); utils.hub.partnersList.invalidate(); utils.crm.list.invalidate(); }} />)}
        </div>}
        <label className="small">Cc (cópia)<input inputMode="email" value={cc} onChange={(e) => { setCc(e.target.value); setMsg(null); }} placeholder="nome@empresa.com, outro@empresa.com" /></label>
        <label className="small">Cco (cópia oculta)<input inputMode="email" value={bcc} onChange={(e) => { setBcc(e.target.value); setMsg(null); }} /></label>
        <p className="muted small" style={{ margin: 0 }}>Até {MAX_COPIES} endereços em cada, separados por vírgula.{withMail.length > 1 ? ` Como são ${withMail.length} envios separados, quem está em cópia recebe ${withMail.length} mensagens.` : ""} O teste vai só para você.</p>
        <label className="small">Finalidade
          <select value={f.purpose} onChange={(e) => pick(e.target.value as PartnerMailPurpose)}>{Object.entries(PARTNER_MAIL_TEMPLATES).map(([k, t]) => <option key={k} value={k}>{t.label}</option>)}</select>
        </label>
        <label className="small">Assunto<input required maxLength={200} value={f.subject} onChange={(e) => change({ subject: e.target.value })} /></label>
        <label className="small">Mensagem<textarea required rows={10} value={f.body} onChange={(e) => change({ body: e.target.value })} /></label>
        <p className="muted small" style={{ margin: 0 }}>{"{nome}"} vira o nome de quem recebe e {"{remetente}"} vira o seu.</p>
        <label className="check"><input type="checkbox" checked={f.attachContract} onChange={(e) => change({ attachContract: e.target.checked })} /><span>Anexar o contrato de cotação por API (PDF)</span></label>
        <label className="small">Outros anexos<input type="file" multiple accept=".pdf,.jpg,.jpeg,.png,.webp,.docx,.xlsx,.kmz" disabled={uploading} onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} /></label>
        <p className="muted small" style={{ margin: 0 }}>PDF, imagem, Word, Excel ou KMZ. Até {MAX_FILES} arquivos, 10 MB no total.</p>
        {uploading && <p className="muted small" role="status" style={{ margin: 0 }}>Anexando…</p>}
        {!!files.length && <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>{files.map((x) => <li key={x.id}>{x.filename} ({x.size < 1048576 ? `${Math.max(1, Math.round(x.size / 1024))} KB` : `${(x.size / 1048576).toFixed(1)} MB`}) <button type="button" className="linkbtn" onClick={() => setFiles(files.filter((y) => y.id !== x.id))}>Remover</button></li>)}</ul>}
        <label className="check"><input type="checkbox" checked={repeat} onChange={(e) => setRepeat(e.target.checked)} /><span>Permitir reenviar o mesmo assunto enviado nos últimos 10 minutos</span></label>
        <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
          <button className="btn primary" disabled={!withMail.length || send.isPending || uploading}>{send.isPending ? "Enviando…" : `Enviar${withMail.length > 1 ? ` para ${withMail.length}` : ""}`}</button>
          <button type="button" className="btn" disabled={!one || preview.isPending} onClick={() => preview.mutate({ source, id: one!.id, ...f })}>Ver como chega</button>
          <button type="button" className="btn" disabled={!one || test.isPending || uploading} onClick={() => { setMsg(null); test.mutate({ source, id: one!.id, fileIds, ...f }); }}>{test.isPending ? "Enviando teste…" : "Mandar teste para mim"}</button>
        </div>
        {msg && <p role={msg.ok ? "status" : "alert"} className="small" style={{ margin: 0, color: msg.ok ? "inherit" : "#b3261e" }}>{msg.text}</p>}
        {send.data && <ul className="small" role="status" style={{ margin: 0, paddingLeft: 18 }}>{send.data.results.map((r) => <li key={r.id}>{r.name}: <span className={`pill ${STATUS[r.status][1]}`}>{STATUS[r.status][0]}</span></li>)}</ul>}
        {preview.data && <iframe title="Prévia do e-mail" sandbox="" srcDoc={preview.data.html} style={{ width: "100%", height: 420, border: "1px solid var(--line, #dce4ed)", background: "#fff" }} />}
        {single != null && <>
          <h3 style={{ fontSize: 15, margin: "8px 0 0" }}>Já enviados para este cadastro</h3>
          {history.data?.length ? <div className="tablewrap"><table><thead><tr><th>Quando</th><th>Finalidade</th><th>Assunto</th><th>Situação</th></tr></thead><tbody>
            {history.data.map((h) => <tr key={h.id}><td className="nowrap">{when(h.createdAt)}</td><td>{PARTNER_MAIL_TEMPLATES[h.purpose as PartnerMailPurpose]?.label ?? h.purpose}{h.attachContract ? " (com contrato)" : ""}</td><td>{h.subject}{h.files && <span className="sub">Anexos: {h.files}</span>}{h.cc && <span className="sub">Cc: {h.cc}</span>}{h.bcc && <span className="sub">Cco: {h.bcc}</span>}</td><td><span className={`pill ${STATUS[h.status]?.[1] ?? ""}`}>{STATUS[h.status]?.[0] ?? h.status}</span></td></tr>)}
          </tbody></table></div> : <p className="muted small" style={{ margin: 0 }}>Nenhum ainda.</p>}
        </>}
      </form>
    </div>
  );
}

/** Campo para cadastrar o e-mail que falta. Fica dentro do formulário de envio, por isso o Enter não pode enviar a mensagem. */
function MissingEmail({ source, id, name, onSaved }: { source: Source; id: number; name: string; onSaved: () => void }) {
  const [email, setEmail] = useState("");
  const save = trpc.partnerMail.saveEmail.useMutation({ onSuccess: onSaved });
  const go = () => { if (isEmail(email) && !save.isPending) save.mutate({ source, id, email: email.trim() }); };
  return (
    <div>
      <label className="small">E-mail de {name}
        <span className="row" style={{ gap: 8, flexWrap: "nowrap" }}>
          <input type="email" inputMode="email" style={{ flex: 1, minWidth: 0 }} value={email} onChange={(e) => setEmail(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); go(); } }} />
          <button type="button" className="btn sm" disabled={!isEmail(email) || save.isPending} onClick={go}>{save.isPending ? "Salvando…" : "Salvar"}</button>
        </span>
      </label>
      {save.error && <p role="alert" className="small" style={{ margin: "4px 0 0", color: "#b3261e" }}>{errMsg(save.error)}</p>}
    </div>
  );
}
