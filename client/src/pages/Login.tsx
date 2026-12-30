import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { useModules } from "../lib/modules";
import { trpc, errMsg } from "../lib/trpc";
import { Field, Logo, Button, GoogleG } from "../components/ui";
import { homeOf } from "../lib/areas";
import { GOOGLE_ERRORS } from "@shared/oauth";
import { ROLE_LABEL } from "@shared/staff";
import { brand } from "@shared/brand";

export default function Login() {
  const [, go] = useLocation();
  const utils = trpc.useUtils();
  const login = trpc.auth.login.useMutation();
  const reg = trpc.auth.register.useMutation();
  const confirm = trpc.auth.confirmGoogleLink.useMutation();
  const signup = trpc.auth.completeGoogleSignup.useMutation();
  const inviteG = trpc.auth.acceptInviteGoogle.useMutation();
  const g = trpc.auth.google.useQuery();
  const [mode, setMode] = useState<"in" | "up">("in");
  const mods = useModules();
  const canSignup = mods.show("site_cadastro") && !mods.settings.maintenance.on;
  const [f, setF] = useState({ name: "", email: "", password: "", phone: "" });
  const [err, setErr] = useState("");
  const [sent, setSent] = useState("");
  const [gphone, setGphone] = useState("");
  const qs = new URLSearchParams(location.search);
  const gErr = qs.get("google_erro");
  useEffect(() => { if (gErr) setErr(GOOGLE_ERRORS[gErr] ?? GOOGLE_ERRORS.falha); }, [gErr]);
  const pending = g.data?.pending ?? null;
  const dest = (role: string, approved = true) => homeOf({ role, approved }, mods.show("site_hub_cliente"));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr("");
    try {
      if (pending?.kind === "link") {
        const r = await confirm.mutateAsync({ password: f.password });
        await utils.auth.me.invalidate(); return go(r.home);
      }
      if (mode === "up") { const r = await reg.mutateAsync(f); setSent(r.message); return; }
      const r = await login.mutateAsync({ identifier: f.email, password: f.password });
      await utils.auth.me.invalidate();
      go(dest(r.role, r.approved));
    } catch (e) { setErr(errMsg(e)); }
  };
  const finishSignup = async () => {
    setErr("");
    try { const r = await signup.mutateAsync({ phone: gphone || undefined }); await utils.auth.me.invalidate(); go(r.home); }
    catch (e) { setErr(errMsg(e)); }
  };
  const finishInvite = async () => {
    setErr("");
    try { const r = await inviteG.mutateAsync(); await utils.auth.me.invalidate(); go(r.home); } catch (e) { setErr(errMsg(e)); }
  };
  const cancelGoogle = async () => { setErr(""); await fetch("/api/auth/google/cancelar", { method: "POST" }).catch(() => {}); await utils.auth.google.invalidate(); go("/entrar"); };
  const busy = login.isPending || reg.isPending || confirm.isPending;
  const me = trpc.auth.me.useQuery();
  const out = trpc.auth.logout.useMutation({ onSuccess: () => utils.invalidate() });

  return (
    <div className="login">
      <div>
        <Link href="/" className="back" aria-label="Voltar à página inicial"><Logo /></Link>
        {me.data && !pending && (
          <div className="card">
            <h1 style={{ fontSize: 22, marginBottom: 4 }}>Você já entrou</h1>
            <p className="muted small">Conectado como <b>{me.data.email}</b>.</p>
            <Link href={dest(me.data.role, me.data.approved)} className="btn primary block" style={{ marginTop: 16 }}>Ir para a minha área</Link>
            <Button className="block" style={{ marginTop: 10 }} type="button" loading={out.isPending} onClick={() => out.mutate()}>Sair e entrar com outra conta</Button>
          </div>
        )}
        {!(me.data && !pending) && <>

        {pending?.kind === "link" && (
          <form className="card" onSubmit={submit}>
            <h1 style={{ fontSize: 22, marginBottom: 4 }}>Vincular o Google</h1>
            <p className="muted small">Já existe uma conta do Hub com <b>{pending.email}</b>. Confirme a senha dessa conta para vincular o Google. Seu perfil e suas permissões continuam os mesmos.</p>
            <Field label="Senha da conta existente"><input type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} autoComplete="current-password" autoFocus /></Field>
            {err && <p className="err" role="alert">{err}</p>}
            <Button className="primary block" style={{ marginTop: 20 }} loading={busy}>Confirmar e entrar</Button>
            <p className="small" style={{ textAlign: "center", margin: "12px 0 0" }}><button type="button" className="linkbtn" onClick={cancelGoogle}>Cancelar</button></p>
          </form>
        )}

        {pending?.kind === "signup" && pending.inviteRole && (
          <div className="card">
            <h1 style={{ fontSize: 22, marginBottom: 4 }}>Convite da equipe</h1>
            <p className="muted small">Google identificou <b>{pending.email}</b> e há um convite ativo para esse e-mail com o perfil <b>{ROLE_LABEL[pending.inviteRole]}</b>.</p>
            {err && <p className="err" role="alert">{err}</p>}
            <Button className="primary block" style={{ marginTop: 16 }} loading={inviteG.isPending} onClick={finishInvite} type="button">Aceitar convite e entrar</Button>
            <p className="small" style={{ textAlign: "center", margin: "12px 0 0" }}><button type="button" className="linkbtn" onClick={cancelGoogle}>Cancelar</button></p>
          </div>
        )}

        {pending?.kind === "signup" && !pending.inviteRole && (
          <div className="card">
            <h1 style={{ fontSize: 22, marginBottom: 4 }}>Primeiro acesso</h1>
            <p className="muted small">Google identificou <b>{pending.name}</b> ({pending.email}). Não há conta do Hub com esse e-mail. Como você quer usar a plataforma?</p>
            <div className="stack">
              <div className="choice"><b>Sou cliente</b><span className="small muted">Abro demandas e acompanho minhas operações.</span>
                <Field label="Telefone (opcional)"><input type="tel" inputMode="tel" value={gphone} onChange={(e) => setGphone(e.target.value)} autoComplete="tel" /></Field>
                <Button className="primary block" loading={signup.isPending} onClick={finishSignup} type="button">Criar minha conta de cliente</Button></div>
              <div className="choice"><b>Quero ser indicador</b><span className="small muted">Indico clientes e recebo comissão. O cadastro exige contrato e aprovação da equipe.</span>
                <Link href="/indicador?google=1" className="btn block">Continuar como indicador</Link></div>
              <p className="small muted legal-note">Ao continuar, você concorda com os <Link href="/termos-de-uso">Termos de Uso</Link> e com a <Link href="/politica-de-privacidade">Política de Privacidade</Link>.</p>
              <p className="small muted" style={{ margin: 0 }}>Assessores, parceiros e equipe entram por convite {brand.da} {brand.short}. Se você já recebeu acesso, volte, entre com e-mail e senha e vincule o Google em Minha conta.</p>
            </div>
            {err && <p className="err" role="alert">{err}</p>}
            <p className="small" style={{ textAlign: "center", margin: "12px 0 0" }}><button type="button" className="linkbtn" onClick={cancelGoogle}>Cancelar</button></p>
          </div>
        )}

        {!pending && sent && (
          <div className="card" role="status">
            <h1 style={{ fontSize: 22, marginBottom: 4 }}>Confira seu e-mail</h1>
            <p className="muted small">{sent}</p>
            <p className="muted small">Enviamos para <b>{f.email}</b>. Se não chegar em alguns minutos, olhe a caixa de spam.</p>
            <Button className="block" style={{ marginTop: 16 }} type="button" onClick={() => { setSent(""); setMode("in"); setF({ ...f, password: "" }); }}>Voltar para entrar</Button>
          </div>
        )}
        {!pending && !sent && (
          <form className="card" onSubmit={submit}>
            <h1 style={{ fontSize: 22, marginBottom: 4 }}>{mode === "in" ? "Entrar" : "Criar conta"}</h1>
            <p className="muted small">{mode === "in" ? "Clientes, parceiros, indicadores e equipe usam a mesma entrada." : "Para acompanhar suas demandas em um só lugar."}</p>
            {g.data?.enabled && (<>
              <a className="btn block gbtn" href="/api/auth/google"><GoogleG />Entrar com Google</a>
              <div className="or" role="separator"><span>ou use e-mail e senha</span></div>
            </>)}
            <div className="stack">
              {mode === "up" && <Field label="Nome completo"><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoComplete="name" /></Field>}
              <Field label={mode === "in" ? "E-mail ou usuário" : "E-mail"}><input type={mode === "in" ? "text" : "email"} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} autoComplete={mode === "in" ? "username" : "email"} autoCapitalize="none" spellCheck={false} /></Field>
              <Field label="Senha" hint={mode === "up" ? "Mínimo de 10 caracteres." : undefined}><input type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} autoComplete={mode === "in" ? "current-password" : "new-password"} /></Field>
            </div>
            {err && <p className="err" role="alert">{err}</p>}
            <Button className="primary block" style={{ marginTop: 20 }} loading={busy}>{mode === "in" ? "Entrar" : "Criar conta"}</Button>
            <p className="small muted legal-note">Ao continuar, você concorda com os <Link href="/termos-de-uso">Termos de Uso</Link> e com a <Link href="/politica-de-privacidade">Política de Privacidade</Link>.</p>
            {mode === "in" && <p className="small" style={{ textAlign: "center", margin: "16px 0 0" }}><Link href="/esqueci-senha">Esqueci minha senha</Link></p>}
            {(canSignup || mode === "up") && <p className="small" style={{ textAlign: "center", margin: mode === "in" ? "4px 0 0" : "16px 0 0" }}><button type="button" className="linkbtn" onClick={() => { setMode(mode === "in" ? "up" : "in"); setErr(""); }}>{mode === "in" ? "Ainda não tenho conta" : "Já tenho conta"}</button></p>}
            {mods.show("site_acompanhar") && !mods.settings.maintenance.on && <p className="small" style={{ textAlign: "center", margin: "4px 0 0" }}><Link href="/acompanhar">Acompanhar demanda com protocolo e e-mail</Link></p>}
          </form>
        )}
        </>}
      </div>
    </div>
  );
}
