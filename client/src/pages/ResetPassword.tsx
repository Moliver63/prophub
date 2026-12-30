import { useState } from "react";
import { Link, useLocation } from "wouter";
import { trpc, errMsg } from "../lib/trpc";
import { Field, Logo, Button } from "../components/ui";
import { PASSWORD_MIN } from "@shared/staff";
import { brand } from "@shared/brand";

/** /esqueci-senha: pede o link por e-mail ou usuário. */
export function ForgotPassword() {
  const ask = trpc.auth.requestPasswordReset.useMutation();
  const [id, setId] = useState("");
  const [sent, setSent] = useState("");
  const [err, setErr] = useState("");
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr("");
    try { const r = await ask.mutateAsync({ identifier: id.trim() }); setSent(r.message); } catch (x) { setErr(errMsg(x)); }
  };
  return (
    <div className="login"><div>
      <Link href="/" className="back" aria-label="Página inicial"><Logo /></Link>
      <div className="card">
        {sent ? <>
          <h1 style={{ fontSize: 22, marginBottom: 4 }}>Confira seu e-mail</h1>
          <p className="muted" role="status">{sent}</p>
          <p className="muted small">O link vale por pouco tempo e só funciona uma vez. Se não chegar, fale com a equipe {brand.short}: o administrador pode gerar um link para você.</p>
          <Link href="/entrar" className="btn block" style={{ marginTop: 16 }}>Voltar para o login</Link>
        </> : <form onSubmit={submit}>
          <h1 style={{ fontSize: 22, marginBottom: 4 }}>Esqueci minha senha</h1>
          <p className="muted small">Informe o e-mail ou o usuário da sua conta. Mandamos um link para você criar uma senha nova.</p>
          <div className="stack">
            <Field label="E-mail ou usuário"><input value={id} onChange={(e) => setId(e.target.value)} autoComplete="username" autoFocus required minLength={3} /></Field>
          </div>
          {err && <p className="err" role="alert">{err}</p>}
          <Button className="primary block" style={{ marginTop: 20 }} loading={ask.isPending}>Enviar link</Button>
          <p className="small" style={{ textAlign: "center", margin: "16px 0 0" }}><Link href="/entrar">Lembrei a senha</Link></p>
        </form>}
      </div>
    </div></div>
  );
}

/** /redefinir-senha/:token: cria a senha nova e já entra. */
export default function ResetPassword({ token }: { token: string }) {
  const [, go] = useLocation();
  const utils = trpc.useUtils();
  const info = trpc.auth.resetInfo.useQuery({ token }, { retry: false });
  const reset = trpc.auth.resetPassword.useMutation();
  const [f, setF] = useState({ password: "", confirm: "" });
  const [err, setErr] = useState("");
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr("");
    if (f.password !== f.confirm) { setErr("As duas senhas não são iguais."); return; }
    try { const r = await reset.mutateAsync({ token, password: f.password }); await utils.auth.me.invalidate(); go(r.home); } catch (x) { setErr(errMsg(x)); }
  };
  return (
    <div className="login"><div>
      <Link href="/" className="back" aria-label="Página inicial"><Logo /></Link>
      <div className="card">
        {info.isLoading && <p className="muted">Conferindo o link…</p>}
        {info.data && !info.data.valid && <><h1 style={{ fontSize: 22 }}>Link indisponível</h1><p className="muted">{info.data.reason}</p><Link href="/esqueci-senha" className="btn">Pedir um novo link</Link></>}
        {info.data?.valid && (
          <form onSubmit={submit}>
            <h1 style={{ fontSize: 22, marginBottom: 4 }}>Criar nova senha</h1>
            <p className="small muted" style={{ margin: "0 0 12px" }}>Conta: <b>{info.data.email}</b>{info.data.username && <> · usuário <b>{info.data.username}</b></>}</p>
            <div className="stack">
              <Field label="Nova senha" hint={`Mínimo de ${PASSWORD_MIN} caracteres.`}><input type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} autoComplete="new-password" minLength={PASSWORD_MIN} required autoFocus /></Field>
              <Field label="Repita a nova senha"><input type="password" value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} autoComplete="new-password" minLength={PASSWORD_MIN} required /></Field>
            </div>
            {err && <p className="err" role="alert">{err}</p>}
            <Button className="primary block" style={{ marginTop: 20 }} loading={reset.isPending}>Salvar e entrar</Button>
          </form>
        )}
      </div>
    </div></div>
  );
}

/** /confirmar-email/:token: confirma o e-mail do cadastro próprio e já entra na conta. */
export function ConfirmEmail({ token }: { token: string }) {
  const [, go] = useLocation();
  const utils = trpc.useUtils();
  const verify = trpc.auth.verifyEmail.useMutation();
  const [state, setState] = useState<"idle" | "ok" | "err">("idle");
  const [msg, setMsg] = useState("");
  const run = async () => {
    try { const r = await verify.mutateAsync({ token }); await utils.auth.me.invalidate(); setState("ok"); setTimeout(() => go(r.home), 1200); }
    catch (x) { setState("err"); setMsg(errMsg(x)); }
  };
  return (
    <div className="login"><div>
      <Link href="/" className="back" aria-label="Página inicial"><Logo /></Link>
      <div className="card">
        <h1 style={{ fontSize: 22, marginBottom: 4 }}>Confirmar e-mail</h1>
        {state === "idle" && <>
          <p className="muted small">Confirme que este e-mail é seu para ativar a conta no {brand.hub}.</p>
          <Button className="primary block" style={{ marginTop: 16 }} loading={verify.isPending} onClick={run} type="button">Confirmar meu e-mail</Button>
        </>}
        {state === "ok" && <p className="okmsg" role="status">E-mail confirmado. Abrindo a sua área…</p>}
        {state === "err" && <>
          <p className="err" role="alert">{msg}</p>
          <Link href="/entrar" className="btn block" style={{ marginTop: 16 }}>Ir para o login</Link>
        </>}
      </div>
    </div></div>
  );
}
