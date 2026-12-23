import { useEffect, useState } from "react";
import { VerifyBanner } from "../components/VerifyBanner";
import { Link, useLocation } from "wouter";
import { trpc, errMsg } from "../lib/trpc";
import { Field, Button, GoogleG } from "../components/ui";
import { GOOGLE_ERRORS } from "@shared/oauth";
import { dateBR } from "@shared/format";
import { homeOf } from "../lib/areas";
import { useModules } from "../lib/modules";

const ROLE: Record<string, string> = { master: "Administrador", socio: "Sócio", analista: "Assistente", assessor: "Assessor", correspondente: "Correspondente", indicador: "Indicador", cliente: "Cliente" };

export default function Account() {
  const [, go] = useLocation();
  const utils = trpc.useUtils();
  const me = trpc.auth.me.useQuery();
  const ids = trpc.auth.identities.useQuery(undefined, { enabled: !!me.data });
  const unlink = trpc.auth.unlinkGoogle.useMutation();
  const setPw = trpc.auth.setPassword.useMutation();
  const setUser = trpc.auth.setUsername.useMutation();
  const [un, setUn] = useState("");
  const chEmail = trpc.auth.changeEmail.useMutation();
  const chPw = trpc.auth.changePassword.useMutation();
  const mods = useModules();
  const logout = trpc.auth.logout.useMutation({ onSuccess: async () => { await utils.invalidate(); go("/entrar"); } });
  const [em, setEm] = useState({ email: "", password: "" });
  const [cp, setCp] = useState({ current: "", password: "" });
  const [pw, setPwd] = useState("");
  const [newPw, setNewPw] = useState("");
  const [err, setErr] = useState("");
  const [ok, setOk] = useState("");
  const qs = new URLSearchParams(location.search);
  useEffect(() => { const e = qs.get("google_erro"); if (e) setErr(GOOGLE_ERRORS[e] ?? GOOGLE_ERRORS.falha); if (qs.get("google") === "vinculado") setOk("Google vinculado. Você já pode entrar com ele."); }, []);
  useEffect(() => { if (me.isFetched && !me.data) go("/entrar"); }, [me.isFetched, me.data]);
  if (!me.data) return null;
  const g = ids.data?.google;

  const doUnlink = async (e: React.FormEvent) => { e.preventDefault(); setErr(""); setOk(""); try { await unlink.mutateAsync({ password: pw }); setPwd(""); setOk("Google desvinculado."); await utils.auth.identities.invalidate(); } catch (x) { setErr(errMsg(x)); } };
  const doSetPw = async (e: React.FormEvent) => { e.preventDefault(); setErr(""); setOk(""); try { await setPw.mutateAsync({ password: newPw }); setNewPw(""); setOk("Senha criada. Agora você entra também com e-mail e senha."); await utils.auth.identities.invalidate(); } catch (x) { setErr(errMsg(x)); } };

  const isStaff = ["master", "socio", "analista", "assessor", "correspondente"].includes(me.data.role);
  const doEmail = async (e: React.FormEvent) => { e.preventDefault(); setErr(""); setOk(""); try { const r = await chEmail.mutateAsync(em); setEm({ email: "", password: "" }); setOk(`E-mail de login alterado para ${r.email}.`); await utils.auth.me.invalidate(); } catch (x) { setErr(errMsg(x)); } };
  const doUser = async (e: React.FormEvent) => { e.preventDefault(); setErr(""); setOk(""); try { const r = await setUser.mutateAsync({ username: un }); setUn(""); setOk(`Usuário definido: ${r.username}. Agora você entra com ele ou com o e-mail.`); await utils.auth.me.invalidate(); } catch (x) { setErr(errMsg(x)); } };
  const doChPw = async (e: React.FormEvent) => { e.preventDefault(); setErr(""); setOk(""); try { await chPw.mutateAsync(cp); setCp({ current: "", password: "" }); setOk("Senha alterada."); await utils.auth.me.invalidate(); } catch (x) { setErr(errMsg(x)); } };

  return (
    <div className="narrow page-head">
      <span className="eyebrow">Minha conta</span>
      <h1 className="page-title" style={{ margin: "10px 0 24px" }}>{me.data.name}</h1>
      <VerifyBanner />
      {me.data.mustChangePassword && <div className="card" role="alert" style={{ marginBottom: 16 }}><b>Troque a senha provisória.</b> Sua conta foi criada com uma senha definida pela equipe. Escolha uma nova em Alterar senha, abaixo, para liberar o acesso.</div>}
      <div className="card">
        <h3>Acesso</h3>
        <p style={{ margin: 0 }}><b>{me.data.email}</b>{me.data.username && <span className="muted"> · usuário {me.data.username}</span>}</p>
        <p className="muted small" style={{ margin: "4px 0 0" }}>Perfil: {ROLE[me.data.role] ?? me.data.role}. O perfil e as permissões são definidos pelo Hub e não mudam ao vincular o Google.</p>
      </div>
      {err && <p className="err" role="alert">{err}</p>}
      {ok && <p className="okmsg" role="status">{ok}</p>}
      <div className="card">
        <h3>Login com Google</h3>
        {!ids.data?.enabled && <p className="muted small">O login com Google ainda não está ativo neste ambiente.</p>}
        {ids.data?.enabled && !g && <>
          <p className="muted small">Vincule sua conta Google para entrar sem digitar a senha. Você continua podendo entrar com e-mail e senha.</p>
          <a className="btn gbtn" href="/api/auth/google?intent=link"><GoogleG />Vincular conta Google</a></>}
        {g && <>
          <p style={{ margin: "0 0 4px" }}><span className="pill ok">Vinculado</span> <b>{g.email}</b></p>
          <p className="muted small">Desde {dateBR(g.since)}.</p>
          {ids.data?.passwordSet
            ? <form onSubmit={doUnlink} className="stack"><Field label="Confirme sua senha para desvincular"><input type="password" value={pw} onChange={(e) => setPwd(e.target.value)} autoComplete="current-password" /></Field><Button className="danger" loading={unlink.isPending}>Desvincular Google</Button></form>
            : <p className="muted small">Para poder desvincular, crie uma senha abaixo. Sem ela você perderia o acesso.</p>}
        </>}
      </div>
      {ids.data && !ids.data.passwordSet && (
        <form className="card" onSubmit={doSetPw}>
          <h3>Criar senha</h3>
          <p className="muted small">Sua conta foi criada pelo Google e ainda não tem senha.</p>
          <Field label="Nova senha" hint="Mínimo de 10 caracteres."><input type="password" value={newPw} onChange={(e) => setNewPw(e.target.value)} autoComplete="new-password" /></Field>
          <Button className="primary" style={{ marginTop: 14 }} loading={setPw.isPending}>Salvar senha</Button>
        </form>
      )}
      <form className="card" onSubmit={doUser}>
        <h3>Nome de usuário</h3>
        <p className="muted small">Uma segunda forma de entrar, junto com o e-mail. {me.data.username ? <>Seu usuário atual é <b>{me.data.username}</b>.</> : "Você ainda não definiu um."} Use de 3 a 32 caracteres: letras, números, ponto, hífen e sublinhado.</p>
        <Field label={me.data.username ? "Novo usuário" : "Usuário"}><input value={un} onChange={(e) => setUn(e.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false} required /></Field>
        <Button className="primary" style={{ marginTop: 14 }} loading={setUser.isPending}>Salvar usuário</Button>
      </form>
      {ids.data?.passwordSet && (
        <form className="card" onSubmit={doChPw}>
          <h3>Alterar senha</h3>
          <div className="stack">
            <Field label="Senha atual"><input type="password" value={cp.current} onChange={(e) => setCp({ ...cp, current: e.target.value })} autoComplete="current-password" required /></Field>
            <Field label="Nova senha" hint="Mínimo de 10 caracteres."><input type="password" value={cp.password} onChange={(e) => setCp({ ...cp, password: e.target.value })} autoComplete="new-password" minLength={10} required /></Field>
          </div>
          <Button className="primary" style={{ marginTop: 14 }} loading={chPw.isPending}>Alterar senha</Button>
        </form>
      )}
      {isStaff && ids.data?.passwordSet && (
        <form className="card" onSubmit={doEmail}>
          <h3>E-mail de login</h3>
          <p className="muted small">É o e-mail que você usa para entrar e que recebe os avisos do Hub. O vínculo com o Google continua, mas o login com Google só serve de atalho: a senha segue sendo a base.</p>
          <div className="stack">
            <Field label="Novo e-mail"><input type="email" value={em.email} onChange={(e) => setEm({ ...em, email: e.target.value })} autoComplete="email" required /></Field>
            <Field label="Confirme com a sua senha"><input type="password" value={em.password} onChange={(e) => setEm({ ...em, password: e.target.value })} autoComplete="current-password" required /></Field>
          </div>
          <Button className="primary" style={{ marginTop: 14 }} loading={chEmail.isPending}>Alterar e-mail</Button>
        </form>
      )}
      <p className="row" style={{ marginTop: 24 }}><Link href={homeOf(me.data, mods.show("site_hub_cliente"))} className="btn">Voltar à minha área</Link><button type="button" className="btn" disabled={logout.isPending} onClick={() => logout.mutate()}>Sair</button></p>
    </div>
  );
}
