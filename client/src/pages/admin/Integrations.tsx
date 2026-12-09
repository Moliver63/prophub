import { useState } from "react";
import { trpc, errMsg } from "../../lib/trpc";
import { dateBR } from "@shared/format";

const LABELS: Record<string, string> = { database: "Banco de dados", resend: "E-mail (Resend)", groq: "IA triagem (Groq)", gemini: "IA triagem (Gemini)", whatsapp: "WhatsApp Cloud API", turnstile: "Anti-bot (Turnstile)", ga4: "Google Analytics 4", ptax: "Cotações PTAX (BCB)" };
const EVENTS = ["*", "demand.created", "demand.stage_changed", "document.received", "closing.created", "indicator.applied"];

export default function Integrations() {
  const q = trpc.admin.integrations.useQuery();
  const aq = trpc.admin.audit.useQuery();
  const utils = trpc.useUtils();
  const inv = () => utils.admin.integrations.invalidate();
  const mk = trpc.admin.createKey.useMutation({ onSuccess: inv });
  const rv = trpc.admin.revokeKey.useMutation({ onSuccess: inv });
  const mh = trpc.admin.createHook.useMutation({ onSuccess: inv });
  const dh = trpc.admin.deleteHook.useMutation({ onSuccess: inv });
  const [name, setName] = useState(""); const [write, setWrite] = useState(false); const [shown, setShown] = useState("");
  const [url, setUrl] = useState(""); const [ev, setEv] = useState<string[]>(["*"]); const [secret, setSecret] = useState(""); const [err, setErr] = useState("");
  const d = q.data; if (!d) return <p className="muted">Carregando…</p>;
  return (<><h1>Integrações</h1><p className="sub">Conexões ativas, chaves de API para agentes (MCP) e webhooks assinados.</p>
    <div className="card"><h3>Status</h3><div className="grid4">{Object.entries(d.status).map(([k, v]) => <div key={k}><span className={`pill ${v ? "ok" : "warn"}`}>{v ? (k === "database" ? String(v) : "Ativo") : "Desligado"}</span><div className="small" style={{ marginTop: 4 }}>{LABELS[k] ?? k}</div></div>)}</div>
      <p className="small muted" style={{ margin: "14px 0 0" }}>Ligue ou desligue pelas variáveis de ambiente no Render. Nada é exibido aqui além do status.</p></div>

    <div className="card"><h3>Servidor MCP</h3>
      <p className="small">Conecte Claude, ChatGPT ou outro agente a este endereço com uma chave de API: <span className="code">{d.mcpUrl}</span>. Ferramentas: listar e consultar demandas, PTAX, simular boleta e mover etapa (esta exige escopo de escrita).</p>
      <div className="row"><input style={{ width: 220 }} placeholder="Nome da chave" value={name} onChange={(e) => setName(e.target.value)} aria-label="Nome da chave" /><label className="row small"><input type="checkbox" checked={write} onChange={(e) => setWrite(e.target.checked)} /> Permitir escrita</label>
        <button className="btn primary sm" disabled={name.length < 2} onClick={async () => { const r = await mk.mutateAsync({ name, scopes: write ? ["read", "write"] : ["read"] }); setShown(r.key); setName(""); }}>Gerar chave</button></div>
      {shown && <p className="okmsg" style={{ marginTop: 12 }}>Copie agora, não será exibida de novo: <span className="code">{shown}</span></p>}
      <div className="tablewrap" style={{ marginTop: 12 }}><table><thead><tr><th>Nome</th><th>Prefixo</th><th>Escopos</th><th>Último uso</th><th /></tr></thead><tbody>
        {d.keys.length === 0 && <tr><td colSpan={5} className="empty">Nenhuma chave.</td></tr>}
        {d.keys.map((k) => <tr key={k.id}><td>{k.name}</td><td className="code">{k.prefix}…</td><td>{k.scopes.join(", ")}</td><td>{k.lastUsedAt ? dateBR(k.lastUsedAt) : "—"}</td><td className="n">{k.revokedAt ? <span className="pill bad">Revogada</span> : <button className="btn sm" onClick={() => rv.mutate({ id: k.id })}>Revogar</button>}</td></tr>)}</tbody></table></div></div>

    <div className="card"><h3>Webhooks de saída</h3>
      <p className="small">Cada chamada leva <span className="code">X-Hub-Signature: sha256=…</span>, o HMAC-SHA256 de <span className="code">timestamp.corpo</span> com o segredo do webhook, e <span className="code">X-Hub-Timestamp</span>. Rejeite chamadas com mais de 5 minutos.</p>
      <div className="row"><input style={{ flex: 1, minWidth: 240 }} placeholder="https://seu-sistema.com/webhook" value={url} onChange={(e) => setUrl(e.target.value)} aria-label="URL" />
        <select multiple style={{ height: 42, width: 200 }} value={ev} onChange={(e) => setEv(Array.from(e.target.selectedOptions).map((o) => o.value))} aria-label="Eventos">{EVENTS.map((x) => <option key={x}>{x}</option>)}</select>
        <button className="btn primary sm" onClick={async () => { setErr(""); try { const r = await mh.mutateAsync({ url, events: ev.length ? ev : ["*"] }); setSecret(r.secret); setUrl(""); } catch (e) { setErr(errMsg(e)); } }}>Adicionar</button></div>
      {err && <p className="err">{err}</p>}{secret && <p className="okmsg" style={{ marginTop: 12 }}>Segredo (exibido uma vez): <span className="code">{secret}</span></p>}
      <div className="tablewrap" style={{ marginTop: 12 }}><table><thead><tr><th>URL</th><th>Eventos</th><th>Última resposta</th><th /></tr></thead><tbody>
        {d.hooks.length === 0 && <tr><td colSpan={4} className="empty">Nenhum webhook.</td></tr>}
        {d.hooks.map((h) => <tr key={h.id}><td className="code">{h.url}</td><td>{h.events.join(", ")}</td><td>{h.lastStatus ?? "—"}</td><td className="n"><button className="btn sm" onClick={() => dh.mutate({ id: h.id })}>Excluir</button></td></tr>)}</tbody></table></div></div>

    <div className="card"><h3>Auditoria recente</h3><div className="tablewrap"><table><thead><tr><th>Quando</th><th>Quem</th><th>Ação</th><th>Alvo</th></tr></thead><tbody>
      {(aq.data ?? []).slice(0, 30).map((a) => <tr key={a.id}><td>{new Date(a.createdAt).toLocaleString("pt-BR")}</td><td>{a.actor}</td><td>{a.action}</td><td>{a.entity} {a.entityId}</td></tr>)}</tbody></table></div></div></>);
}
