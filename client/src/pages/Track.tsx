import { useEffect, useRef, useState } from "react";
import { trpc, errMsg } from "../lib/trpc";
import { Field, DocPill } from "../components/ui";
import { STAGES } from "@shared/catalog";
import { dateBR } from "@shared/format";

export function DemandView({ protocol, email, onChanged, data }: { protocol: string; email: string; data: any; onChanged: () => void }) {
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const target = useRef("");
  const idx = STAGES.findIndex((s) => s.key === data.stage);
  const groups = Object.entries((data.docs as any[]).reduce((m: Record<string, any[]>, d: any) => ((m[d.groupLabel] ||= []).push(d), m), {} as Record<string, any[]>)) as [string, any[]][];
  const req = (data.docs as any[]).filter((d) => d.required);
  const done = req.filter((d) => ["recebido", "em_analise", "conferido", "dispensado"].includes(d.status)).length;

  const pick = (itemId: string) => { target.current = itemId; fileRef.current?.click(); };
  const send = async (file: File) => {
    setBusy(target.current); setMsg("");
    const fd = new FormData(); fd.append("protocol", protocol); fd.append("email", email); fd.append("itemId", target.current); fd.append("file", file);
    const r = await fetch("/api/upload", { method: "POST", body: fd });
    const j = await r.json().catch(() => ({}));
    setBusy(""); if (!r.ok) setMsg(j.error ?? "Falha no envio."); else onChanged();
  };

  return (
    <div className="stack">
      <div className="card">
        <div className="row between"><div><p className="muted small" style={{ margin: 0 }}>Protocolo</p><h2 className="display" style={{ fontSize: 34 }}>{data.protocol}</h2></div>
          <span className="pill brass">{STAGES[idx]?.label ?? data.stage}</span></div>
        <div className="timeline" aria-label="Etapas">{STAGES.filter((s) => s.key !== "perdido").map((s, i) => <div key={s.key} className={i < idx ? "done" : i === idx ? "now" : ""}>{s.label}</div>)}</div>
        <p className="small muted" style={{ margin: 0 }}>Aberta em {dateBR(data.createdAt)} · {(data.services as string[]).length} demanda(s) · {data.profile}</p>
      </div>
      <div className="card">
        <div className="row between"><h3 style={{ margin: 0 }}>Documentos</h3><span className="small muted">{done} de {req.length} obrigatórios enviados</span></div>
        <div className="progress" style={{ margin: "12px 0 8px" }}><i style={{ width: `${req.length ? (done / req.length) * 100 : 100}%` }} /></div>
        {msg && <p className="err" role="alert">{msg}</p>}
        <input ref={fileRef} type="file" hidden accept=".pdf,.jpg,.jpeg,.png,.webp,.docx,.xlsx,.kmz,.zip" onChange={(e) => { const f = e.target.files?.[0]; if (f) send(f); e.target.value = ""; }} />
        {groups.map(([g, items]) => (
          <div key={g} style={{ marginTop: 22 }}><p className="eyebrow" style={{ margin: "0 0 4px" }}>{g}</p>
            {items.map((d: any) => (
              <div className="doc" key={d.id}>
                <div><div className="t">{d.label}{d.required ? "" : " · opcional"}</div>{d.hint && <div className="small muted">{d.hint}</div>}
                  {d.files.length > 0 && <div className="files">{d.files.map((f: any) => f.name).join(" · ")}</div>}
                  {d.note && d.status === "recusado" && <div className="err" style={{ margin: "4px 0 0" }}>Motivo: {d.note}</div>}</div>
                <div className="row"><DocPill status={d.status} /><button className="btn sm" disabled={busy === d.id} onClick={() => pick(d.id)}>{busy === d.id ? "Enviando…" : d.files.length ? "Enviar outro" : "Anexar"}</button></div>
              </div>))}
          </div>))}
      </div>
    </div>
  );
}

export default function Track() {
  const q = new URLSearchParams(location.search);
  const saved = (() => { try { return JSON.parse(sessionStorage.getItem("ph_last") || "{}"); } catch { return {}; } })();
  const [protocol, setProtocol] = useState(q.get("protocolo") ?? saved.protocol ?? "");
  const [email, setEmail] = useState(q.get("email") ?? saved.email ?? "");
  const [sent, setSent] = useState<{ protocol: string; email: string } | null>(null);
  // POST: o e-mail do cliente não vai na URL da API (nem nos logs do servidor)
  const track = trpc.public.track.useMutation();
  const query = { data: track.data, error: track.error, isFetching: track.isPending, refetch: () => sent && track.mutate(sent) };
  useEffect(() => { if (sent) track.mutate(sent); }, [sent]);
  useEffect(() => {
    // o e-mail não fica na barra de endereço: vem do que o próprio navegador guardou nesta sessão, ou de um link antigo (e é retirado da URL)
    const p = q.get("protocolo"); const mail = q.get("email") ?? (saved.protocol === p ? saved.email : null);
    if (q.get("email")) history.replaceState(null, "", `/acompanhar?protocolo=${encodeURIComponent(p ?? "")}`);
    if (p && mail) setSent({ protocol: p, email: mail });
  }, []);
  return (
    <div className="narrow" style={{ padding: "48px 0 0" }}>
      <span className="eyebrow">Acompanhamento</span>
      <h1 className="page-title" style={{ margin: "10px 0 24px" }}>Veja em que etapa está a sua demanda.</h1>
      {!query.data && (
        <form className="card" onSubmit={(e) => { e.preventDefault(); setSent({ protocol: protocol.trim().toUpperCase(), email: email.trim() }); }}>
          <div className="grid2"><Field label="Protocolo"><input value={protocol} onChange={(e) => setProtocol(e.target.value)} placeholder="PP-202612-ABC123" /></Field>
            <Field label="E-mail usado na demanda"><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field></div>
          {query.error && <p className="err" role="alert">{errMsg(query.error)}</p>}
          <div style={{ marginTop: 16 }}><button className="btn primary" disabled={query.isFetching}>{query.isFetching ? "Buscando…" : "Consultar"}</button></div>
        </form>
      )}
      {query.data && sent && <DemandView protocol={sent.protocol} email={sent.email} data={query.data} onChanged={() => query.refetch()} />}
    </div>
  );
}
