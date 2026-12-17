import { useState } from "react";
import { trpc, errMsg } from "../../lib/trpc";
import { Field, useToast } from "../../components/ui";
import { dt } from "../hub/parts";

export const MODE_LABEL: Record<string, string> = { manual: "Manual (equipe lança)", parametrizado: "Parametrizado (simulação)", http: "API (HTTP assinado)" };
const OUTCOME: Record<string, string> = { ok: "Sucesso", rede: "Falha de rede", timeout: "Tempo esgotado", http: "Erro HTTP", assinatura: "Assinatura", formato: "Fora do formato", vencida: "Cotação vencida", margem: "Margem negativa", circuito: "Pausada", config: "Configuração" };
const newSecret = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, "0")).join("");
const n = (s: string) => Number(String(s).replace(",", "."));

export interface PartnerRow { id: number; name: string; kind: string; roles: string[] | null; document: string | null; email: string | null; phone: string | null; active: boolean; connectorMode: string; config: Record<string, any> }

/** Conexão de uma instituição em 4 passos: modo, dados, teste e ativação. Somente Master. */
export function ConnectionPanel({ partner, onClose }: { partner: PartnerRow; onClose: () => void }) {
  const d = trpc.connectors.detail.useQuery({ id: partner.id });
  const utils = trpc.useUtils(); const toast = useToast();
  const [err, setErr] = useState("");
  const refresh = () => { utils.connectors.invalidate(); utils.hub.partnersList.invalidate(); };
  const opts = (msg?: string) => ({ onSuccess: () => { setErr(""); refresh(); if (msg) toast.show(msg); }, onError: (e: any) => { setErr(errMsg(e)); refresh(); } });
  const setMode = trpc.connectors.setMode.useMutation(opts("Modo alterado. A instituição ficou inativa até ser ativada de novo."));
  const setActive = trpc.connectors.setActive.useMutation(opts("Situação atualizada."));
  if (!d.data) return <div className="card" style={{ marginTop: 20 }}>{d.error ? errMsg(d.error) : "Carregando…"}</div>;
  const c = d.data;
  return (
    <div className="card" style={{ marginTop: 20 }}>
      <div className="row between"><h3 style={{ margin: 0 }}>Conexão · {c.name}</h3><button type="button" className="btn sm" onClick={onClose}>Fechar</button></div>
      <p className="small muted">Situação: <span className={`pill ${c.active ? "ok" : ""}`}>{c.active ? "Ativa nas consultas" : "Inativa"}</span></p>

      <p className="eyebrow" style={{ margin: "16px 0 8px" }}>1. Modo de conexão</p>
      <Field label="Como as cotações chegam"><select value={c.mode} disabled={setMode.isPending} onChange={(e) => { if (window.confirm("Trocar o modo desativa a instituição até você ativar de novo. Continuar?")) setMode.mutate({ id: c.id, mode: e.target.value as any }); }}>
        {Object.entries(MODE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>

      <p className="eyebrow" style={{ margin: "16px 0 8px" }}>2. Dados</p>
      {c.mode === "manual" && <p className="small">Nada a preencher. A equipe pede a proposta à instituição e lança o resultado na consulta. Nenhum dado sai do sistema sozinho.</p>}
      {c.mode === "parametrizado" && <Conditions partner={partner} onSaved={refresh} />}
      {c.mode === "http" && <ApiForm key={`${c.http.url}|${c.http.secretEnd}|${c.http.apiKeyEnd}|${c.http.environment}`} id={c.id} http={c.http} onSaved={refresh} />}

      {c.mode !== "manual" && <>
        <p className="eyebrow" style={{ margin: "16px 0 8px" }}>3. Testar</p>
        {c.mode === "http" ? <ApiTest id={c.id} last={c.http.lastTest} onDone={refresh} /> : <Preview id={c.id} />}
      </>}

      <p className="eyebrow" style={{ margin: "16px 0 8px" }}>{c.mode === "manual" ? "3" : "4"}. Ativar</p>
      {!c.active && c.block && <p className="small muted">{c.block}</p>}
      <button type="button" className={`btn ${c.active ? "danger" : "primary"}`} disabled={setActive.isPending || (!c.active && !!c.block)} onClick={() => setActive.mutate({ id: c.id, active: !c.active })}>{c.active ? "Desativar" : "Ativar para clientes"}</button>
      {err && <p className="err" role="alert">{err}</p>}

      {c.mode === "http" && <Margin id={c.id} release={c.http.marginRelease} onDone={refresh} />}
      {toast.node}
    </div>
  );
}

function ApiForm({ id, http, onSaved }: { id: number; http: { url: string; environment: "homologacao" | "producao"; timeoutMs: number; hasSecret: boolean; secretEnd: string | null; hasApiKey: boolean; apiKeyEnd: string | null }; onSaved: () => void }) {
  const [f, setF] = useState({ url: http.url, environment: http.environment, timeoutS: String(http.timeoutMs / 1000), secret: "", apiKey: "" });
  const [msg, setMsg] = useState(""); const [err, setErr] = useState("");
  const save = trpc.connectors.saveApi.useMutation({ onSuccess: (r) => { setErr(""); setF((x) => ({ ...x, secret: "", apiKey: "" })); setMsg(r.deactivated ? "Salvo. A instituição foi desativada: teste e ative de novo." : "Salvo. Agora teste a conexão."); onSaved(); }, onError: (e) => { setMsg(""); setErr(errMsg(e)); } });
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  return (
    <form onSubmit={(e) => { e.preventDefault(); setMsg(""); save.mutate({ id, url: f.url, environment: f.environment, timeoutMs: Math.round(n(f.timeoutS) * 1000), secret: f.secret || undefined, apiKey: f.apiKey || undefined }); }}>
      <div className="grid3">
        <Field label="Endereço da API (URL)"><input value={f.url} onChange={set("url")} placeholder="https://api.instituicao.com.br/cotacao" /></Field>
        <Field label="Ambiente"><select value={f.environment} onChange={set("environment")}><option value="homologacao">Homologação (só teste)</option><option value="producao">Produção</option></select></Field>
        <Field label="Tempo limite (segundos)" hint="De 1 a 10."><input inputMode="decimal" value={f.timeoutS} onChange={set("timeoutS")} /></Field>
        <Field label="Segredo de assinatura" hint={http.hasSecret ? `Salvo, final ${http.secretEnd}. Deixe vazio para manter.` : "Gere aqui ou cole o que a instituição enviar. Mínimo 32 caracteres."}><input value={f.secret} onChange={set("secret")} autoComplete="off" spellCheck={false} /></Field>
        <Field label="Chave de acesso (opcional)" hint={http.hasApiKey ? `Salva, final ${http.apiKeyEnd}. Deixe vazio para manter.` : "Só se a instituição exigir Authorization: Bearer."}><input type="password" value={f.apiKey} onChange={set("apiKey")} autoComplete="new-password" /></Field>
      </div>
      <div className="row" style={{ marginTop: 8 }}>
        <button type="button" className="btn sm" onClick={() => setF({ ...f, secret: newSecret() })}>Gerar segredo</button>
        {f.secret && <button type="button" className="btn sm" onClick={() => navigator.clipboard?.writeText(f.secret).then(() => setMsg("Segredo copiado. Envie à instituição por um canal seguro antes de salvar."))}>Copiar segredo</button>}
        <button className="btn primary sm" disabled={save.isPending}>Salvar dados da API</button>
      </div>
      {f.secret && <p className="small muted">Copie agora: depois de salvar, o segredo não aparece mais.</p>}
      {msg && <p className="small" role="status">{msg}</p>}
      {err && <p className="err" role="alert">{err}</p>}
    </form>
  );
}

function ApiTest({ id, last, onDone }: { id: number; last: { at: string; ok: boolean; detail: string } | null; onDone: () => void }) {
  const t = trpc.connectors.test.useMutation({ onSuccess: onDone });
  return (
    <div>
      <button type="button" className="btn" disabled={t.isPending} onClick={() => t.mutate({ id })}>{t.isPending ? "Testando…" : "Testar conexão"}</button>
      <p className="small muted">Envia um pedido de USD 1.000 marcado como teste. Não usa dado de cliente.</p>
      {t.error && <p className="err" role="alert">{errMsg(t.error)}</p>}
      {last && <p className={`banner ${last.ok ? "ok" : "warn"}`} role="status"><b>{last.ok ? "Sucesso." : "Erro."}</b> {last.detail} <span className="muted small">({dt(last.at)})</span></p>}
    </div>
  );
}

function Preview({ id }: { id: number }) {
  const t = trpc.connectors.preview.useMutation();
  return (
    <div>
      <button type="button" className="btn" disabled={t.isPending} onClick={() => t.mutate({ id })}>Simular com as condições salvas</button>
      {t.data && <p className={`banner ${t.data.ok ? "ok" : "warn"}`} role="status">{t.data.detail}</p>}
      {t.error && <p className="err" role="alert">{errMsg(t.error)}</p>}
    </div>
  );
}

function Conditions({ partner, onSaved }: { partner: PartnerRow; onSaved: () => void }) {
  const c = (partner.config.cambio ?? {}) as any;
  const [f, setF] = useState({ spreadPct: c.spreadPct ? String(c.spreadPct) : "", feeBrl: String(c.feeBrl ?? 0), feeForeign: String(c.feeForeign ?? 0), settlementDays: String(c.settlementDays ?? 1), validityMinutes: String(c.validityMinutes ?? 15), cutoff: c.cutoff ?? "" });
  const [msg, setMsg] = useState(""); const [err, setErr] = useState("");
  const save = trpc.hub.savePartner.useMutation({ onSuccess: () => { setErr(""); setMsg("Condições salvas."); onSaved(); }, onError: (e) => setErr(errMsg(e)) });
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  return (
    <form onSubmit={(e) => { e.preventDefault(); setMsg(""); if (!f.spreadPct.trim()) return setErr("Informe o spread."); save.mutate({ id: partner.id, name: partner.name, kind: partner.kind as any, roles: (partner.roles ?? ["instituicao"]) as any, document: partner.document, email: partner.email, phone: partner.phone, connectorMode: "parametrizado", active: partner.connectorMode === "parametrizado" && partner.active, cambio: { spreadPct: n(f.spreadPct), feeBrl: n(f.feeBrl), feeForeign: n(f.feeForeign), settlementDays: Number(f.settlementDays), validityMinutes: Number(f.validityMinutes), cutoff: f.cutoff || undefined } }); }}>
      <div className="grid3">
        <Field label="Spread sobre a referência (%)"><input inputMode="decimal" value={f.spreadPct} onChange={set("spreadPct")} /></Field>
        <Field label="Tarifa em R$"><input inputMode="decimal" value={f.feeBrl} onChange={set("feeBrl")} /></Field>
        <Field label="Tarifa em moeda estrangeira"><input inputMode="decimal" value={f.feeForeign} onChange={set("feeForeign")} /></Field>
        <Field label="Prazo (D+)"><input inputMode="numeric" value={f.settlementDays} onChange={set("settlementDays")} /></Field>
        <Field label="Validade da simulação (min)"><input inputMode="numeric" value={f.validityMinutes} onChange={set("validityMinutes")} /></Field>
        <Field label="Horário-limite (HH:MM)"><input value={f.cutoff} onChange={set("cutoff")} placeholder="15:30" /></Field>
      </div>
      <button className="btn primary sm" disabled={save.isPending} style={{ marginTop: 8 }}>Salvar condições</button>
      {msg && <p className="small" role="status">{msg}</p>}
      {err && <p className="err" role="alert">{err}</p>}
    </form>
  );
}

function Margin({ id, release, onDone }: { id: number; release: { until: string; reason: string; by: string } | null; onDone: () => void }) {
  const [reason, setReason] = useState(""); const [days, setDays] = useState("1");
  const on = trpc.connectors.releaseMargin.useMutation({ onSuccess: () => { setReason(""); onDone(); } });
  const off = trpc.connectors.revokeMargin.useMutation({ onSuccess: onDone });
  const live = !!release && new Date(release.until).getTime() > Date.now();
  return (
    <details style={{ marginTop: 20 }}>
      <summary className="small">Liberação de margem negativa {live ? "(em vigor)" : ""}</summary>
      <p className="small muted">Por padrão, cotação em que a taxa ao cliente fica abaixo do custo informado é recusada. A liberação vale por prazo curto e fica registrada na auditoria.</p>
      {live && release ? <>
        <p className="banner warn">Até {dt(release.until)}, por {release.by}: {release.reason}</p>
        <button type="button" className="btn sm" onClick={() => off.mutate({ id })}>Encerrar liberação</button>
      </> : <form onSubmit={(e) => { e.preventDefault(); on.mutate({ id, days: Number(days), reason }); }}>
        <div className="grid3"><Field label="Motivo"><input value={reason} onChange={(e) => setReason(e.target.value)} /></Field><Field label="Por quantos dias (1 a 30)"><input inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} /></Field></div>
        <button className="btn sm" disabled={on.isPending} style={{ marginTop: 8 }}>Liberar</button>
        {on.error && <p className="err" role="alert">{errMsg(on.error)}</p>}
      </form>}
    </details>
  );
}

/** Última conexão, último erro e taxa de sucesso de cada instituição com API (30 dias). */
export function ApiHealth() {
  const q = trpc.connectors.health.useQuery(undefined, { refetchInterval: 15000 });
  const [open, setOpen] = useState<number | null>(null);
  const calls = trpc.connectors.calls.useQuery({ id: open! }, { enabled: open != null });
  const rows = q.data ?? [];
  return (
    <div>
      <p className="muted small">Últimos 30 dias, sem contar testes. O registro guarda só protocolo, tempo, status e erro resumido.</p>
      <div className="tablewrap"><table><thead><tr><th>Instituição</th><th>Situação</th><th>Sucesso</th><th>Tempo médio</th><th>Última conexão</th><th>Último erro</th></tr></thead><tbody>
        {rows.map((r) => <tr key={r.id}>
          <td><button type="button" className="linkbtn" onClick={() => setOpen(open === r.id ? null : r.id)}>{r.name}</button><br /><span className="muted small">{r.environment === "producao" ? "Produção" : "Homologação"}</span></td>
          <td>{r.breaker.open ? <span className="pill warn">Pausada até {dt(r.breaker.until!)}</span> : <span className={`pill ${r.active ? "ok" : ""}`}>{r.active ? "Ativa" : "Inativa"}</span>}</td>
          <td className="num">{r.successPct == null ? "Sem chamadas" : `${r.successPct}% de ${r.total}`}</td>
          <td className="num">{r.total ? `${r.avgMs} ms` : "—"}</td>
          <td className="small">{r.lastOkAt ? dt(r.lastOkAt as any) : "Nunca"}</td>
          <td className="small">{r.lastError ? <>{OUTCOME[r.lastError.outcome]}: {r.lastError.error}<br /><span className="muted">{dt(r.lastError.at as any)}</span></> : "Nenhum"}</td></tr>)}
        {rows.length === 0 && <tr><td colSpan={6} className="muted">Nenhuma instituição no modo API.</td></tr>}
      </tbody></table></div>
      {open != null && <div className="card" style={{ marginTop: 16 }}>
        <h3>Últimas chamadas</h3>
        <div className="tablewrap"><table><thead><tr><th>Quando</th><th>Protocolo</th><th>Resultado</th><th>Tempo</th><th>Erro</th></tr></thead><tbody>
          {(calls.data ?? []).map((c) => <tr key={c.id}><td className="small">{dt(c.createdAt as any)}</td><td className="small">{c.protocol}{c.kind === "teste" && <span className="muted"> (teste)</span>}</td><td>{OUTCOME[c.outcome]}{c.httpStatus ? ` · ${c.httpStatus}` : ""}</td><td className="num">{c.durationMs} ms{c.attempts > 1 ? ` · ${c.attempts} tentativas` : ""}</td><td className="small">{c.error ?? ""}</td></tr>)}
          {calls.data?.length === 0 && <tr><td colSpan={5} className="muted">Nenhuma chamada ainda.</td></tr>}
        </tbody></table></div>
      </div>}
    </div>
  );
}
