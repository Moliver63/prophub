import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { trpc, errMsg } from "../lib/trpc";
import { Field, Logo, Button } from "../components/ui";

const tokenFromUrl = () => new URLSearchParams(location.search).get("token") ?? "";

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="login"><div>
      <Link href="/" className="back" aria-label="Página inicial"><Logo /></Link>
      <div className="card">{children}</div>
    </div></div>
  );
}

/** /confirmar-email?token=… — confirma ao abrir; o link é de uso único. */
export function ConfirmEmail() {
  const verify = trpc.auth.verifyEmail.useMutation();
  const utils = trpc.useUtils();
  const started = useRef(false);
  const token = tokenFromUrl();
  useEffect(() => {
    if (started.current || !token) return;
    started.current = true;
    verify.mutate({ token }, { onSuccess: () => utils.auth.me.invalidate() });
  }, [token]);
  return (
    <Shell>
      <h1 style={{ fontSize: 22, marginBottom: 8 }}>Confirmação de e-mail</h1>
      {!token && <p className="muted">Link incompleto. Abra o link exatamente como chegou no e-mail.</p>}
      {verify.isPending && <p className="muted">Confirmando…</p>}
      {verify.isSuccess && <>
        <p><b>{verify.data.email}</b> confirmado. Suas demandas e consultas ligadas a este e-mail já aparecem na sua área.</p>
        <Link href="/portal" className="btn primary block" style={{ marginTop: 16 }}>Ir para minha área</Link>
      </>}
      {verify.isError && <>
        <p className="err" role="alert">{errMsg(verify.error)}</p>
        <p className="small muted">Entre na sua conta e use “Reenviar e-mail de confirmação”.</p>
        <Link href="/entrar" className="btn block" style={{ marginTop: 12 }}>Entrar</Link>
      </>}
    </Shell>
  );
}

/** /recuperar-senha — pede o link. A resposta não revela se o e-mail tem conta. */
export function ForgotPassword() {
  const req = trpc.auth.requestPasswordReset.useMutation();
  const [email, setEmail] = useState("");
  const [err, setErr] = useState("");
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr("");
    try { await req.mutateAsync({ email: email.trim() }); } catch (x) { setErr(errMsg(x)); }
  };
  return (
    <Shell>
      {req.isSuccess ? <>
        <h1 style={{ fontSize: 22, marginBottom: 8 }}>Confira seu e-mail</h1>
        {req.data.mailConfigured
          ? <p>Se <b>{email}</b> tiver conta no Propósito Hub, o link para criar uma nova senha chega em alguns minutos. Ele vale por 1 hora. Veja também a pasta de spam.</p>
          : <p>O envio de e-mails ainda não está ativo nesta instalação. Fale com a equipe da Propósito para redefinir sua senha.</p>}
        <Link href="/entrar" className="btn block" style={{ marginTop: 16 }}>Voltar ao login</Link>
      </> : (
        <form onSubmit={submit}>
          <h1 style={{ fontSize: 22, marginBottom: 4 }}>Esqueci minha senha</h1>
          <p className="muted small">Informe o e-mail da conta. Enviamos um link para você criar uma senha nova.</p>
          <div className="stack">
            <Field label="E-mail"><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" autoCapitalize="none" spellCheck={false} required autoFocus /></Field>
          </div>
          {err && <p className="err" role="alert">{err}</p>}
          <Button className="primary block" style={{ marginTop: 20 }} loading={req.isPending}>Enviar link</Button>
          <p className="small" style={{ textAlign: "center", margin: "16px 0 0" }}><Link href="/entrar">Lembrei a senha</Link></p>
        </form>
      )}
    </Shell>
  );
}

/** /redefinir-senha?token=… — cria a senha nova; derruba as sessões abertas. */
export function ResetPassword() {
  const reset = trpc.auth.resetPassword.useMutation();
  const token = tokenFromUrl();
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [err, setErr] = useState("");
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr("");
    if (pw !== pw2) return setErr("As duas senhas não são iguais.");
    try { await reset.mutateAsync({ token, password: pw }); } catch (x) { setErr(errMsg(x)); }
  };
  return (
    <Shell>
      {reset.isSuccess ? <>
        <h1 style={{ fontSize: 22, marginBottom: 8 }}>Senha alterada</h1>
        <p>Por segurança, encerramos as sessões abertas em outros aparelhos. Entre com a senha nova.</p>
        <Link href="/entrar" className="btn primary block" style={{ marginTop: 16 }}>Entrar</Link>
      </> : !token ? <>
        <h1 style={{ fontSize: 22, marginBottom: 8 }}>Link incompleto</h1>
        <p className="muted">Abra o link exatamente como chegou no e-mail, ou peça um novo.</p>
        <Link href="/recuperar-senha" className="btn block" style={{ marginTop: 12 }}>Pedir novo link</Link>
      </> : (
        <form onSubmit={submit}>
          <h1 style={{ fontSize: 22, marginBottom: 4 }}>Criar nova senha</h1>
          <div className="stack">
            <Field label="Nova senha" hint="Mínimo de 10 caracteres."><input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" minLength={10} required autoFocus /></Field>
            <Field label="Repita a nova senha"><input type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" minLength={10} required /></Field>
          </div>
          {err && <p className="err" role="alert">{err}{/expirou|usado/.test(err) && <> <Link href="/recuperar-senha">Pedir novo link</Link></>}</p>}
          <Button className="primary block" style={{ marginTop: 20 }} loading={reset.isPending}>Salvar senha</Button>
        </form>
      )}
    </Shell>
  );
}
