import { useEffect, useState } from "react";
import { trpc, errMsg } from "../../lib/trpc";

export default function GroupsConfig() {
  const q = trpc.groups.config.useQuery();
  const utils = trpc.useUtils();
  const [phoneId, setPhoneId] = useState(""), [token, setToken] = useState("");
  const [enabled, setEnabled] = useState(false), [auto, setAuto] = useState(false);
  const [msg, setMsg] = useState(""), [err, setErr] = useState("");
  const c = q.data;
  useEffect(() => { if (c) { setPhoneId(c.phoneId); setEnabled(c.enabled); setAuto(c.auto); } }, [c?.phoneId, c?.enabled, c?.auto]);
  const opts = (ok: string) => ({ onSuccess: () => { setErr(""); setMsg(ok); setToken(""); void utils.groups.invalidate(); }, onError: (e: unknown) => { setMsg(""); setErr(errMsg(e)); } });
  const save = trpc.groups.saveCredentials.useMutation(opts("Credenciais salvas. Agora teste a conexão."));
  const test = trpc.groups.testConnection.useMutation(opts(""));
  const activate = trpc.groups.activate.useMutation(opts("Ativação salva."));
  const remove = trpc.groups.removeCredentials.useMutation(opts("Credenciais apagadas. API desligada."));
  if (q.error) return <p className="err" role="alert">{q.error.message}</p>;
  if (!c) return <p className="muted">Carregando…</p>;
  return (<>
    <div className={`banner ${c.ready ? "ok" : ""}`}><b>{c.ready ? (c.auto ? "Ligada: cria o grupo sozinho ao liquidar." : "Ligada: cria o grupo com um clique seu.") : "Desligada: os grupos são criados no celular."}</b></div>
    {msg && <p className="okmsg" role="status">{msg}</p>}{err && <p className="err" role="alert">{err}</p>}
    <form className="card" onSubmit={(e) => { e.preventDefault(); save.mutate({ phoneId, token: token.trim() || undefined }); }}>
      <h3>1. Credenciais da Meta</h3>
      <label className="gr-field"><span>ID do número de telefone</span><input value={phoneId} onChange={(e) => setPhoneId(e.target.value)} inputMode="numeric" placeholder="Só dígitos (passo 3 do manual)" /></label>
      <label className="gr-field"><span>Token de acesso</span><input type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} placeholder={c.hasToken ? `Salvo (final ${c.tokenEnd}). Preencha só para trocar.` : "Cole o token (passo 4 do manual)"} /></label>
      {c.tokenUnreadable && <p className="err">O token salvo não pode mais ser lido. Cole de novo.</p>}
      <p className="small muted">O token é guardado cifrado e não aparece de novo na tela. Salvar desliga a API até um novo teste.</p>
      <div className="row"><button className="btn primary sm" disabled={!phoneId || save.isPending}>Salvar</button>{c.hasToken && <button type="button" className="btn sm ghost" onClick={() => { if (window.confirm("Apagar as credenciais e desligar a API?")) remove.mutate(); }}>Apagar credenciais</button>}</div>
    </form>
    <div className="card"><h3>2. Testar conexão</h3>
      <button type="button" className="btn sm" disabled={test.isPending} onClick={() => test.mutate()}>{test.isPending ? "Testando…" : "Testar conexão"}</button>
      {c.lastTest ? <ul className="gr-steps">{c.lastTest.steps.map((s) => <li key={s.label}><span className={`pill ${s.ok ? "ok" : "bad"}`}>{s.label}</span><span className="small">{s.detail}</span></li>)}</ul> : <p className="small muted">Ainda não testado com as credenciais atuais.</p>}
    </div>
    <div className="card"><h3>3. Ativar</h3>
      <label className="gr-check"><input type="checkbox" checked={enabled} disabled={!c.lastTest?.ok && !c.enabled} onChange={(e) => setEnabled(e.target.checked)} /> Criar grupos pela API oficial</label>
      <label className="gr-check"><input type="checkbox" checked={enabled && auto} disabled={!enabled} onChange={(e) => setAuto(e.target.checked)} /> Criar sozinho ao liquidar, sem meu clique</label>
      {!c.lastTest?.ok && !c.enabled && <p className="small muted">Libera depois de um teste com os três itens verdes.</p>}
      <button type="button" className="btn primary sm" disabled={activate.isPending} onClick={() => activate.mutate({ enabled, auto: enabled && auto })}>Salvar ativação</button>
    </div>
  </>);
}
