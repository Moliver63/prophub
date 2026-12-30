import { useState } from "react";
import { Link, useLocation } from "wouter";
import { trpc, errMsg } from "../lib/trpc";
import { Field, Logo, Button, GoogleG } from "../components/ui";
import { ROLE_LABEL, ROLE_HELP, type StaffRole } from "@shared/staff";
import { brand } from "@shared/brand";

export default function Invite({ token }: { token: string }) {
  const [, go] = useLocation();
  const utils = trpc.useUtils();
  const info = trpc.auth.inviteInfo.useQuery({ token });
  const g = trpc.auth.google.useQuery();
  const accept = trpc.auth.acceptInvite.useMutation();
  const [f, setF] = useState({ name: "", password: "" });
  const [err, setErr] = useState("");
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr("");
    try { const r = await accept.mutateAsync({ token, ...f }); await utils.auth.me.invalidate(); go(r.home); } catch (x) { setErr(errMsg(x)); }
  };
  return (
    <div className="login"><div>
      <Link href="/" className="back" aria-label="Página inicial"><Logo /></Link>
      <div className="card">
        {info.isLoading && <p className="muted">Conferindo o convite…</p>}
        {info.data && !info.data.valid && <><h1 style={{ fontSize: 22 }}>Convite indisponível</h1><p className="muted">{info.data.reason}</p><Link href="/entrar" className="btn">Ir para o login</Link></>}
        {info.data?.valid && (
          <form onSubmit={submit}>
            <h1 style={{ fontSize: 22, marginBottom: 4 }}>Aceitar convite</h1>
            <p className="muted small">Você foi convidado para o {brand.hub} como <b>{ROLE_LABEL[info.data.role]}</b>. {ROLE_HELP[info.data.role as StaffRole]}</p>
            <p className="small" style={{ margin: "0 0 12px" }}>E-mail do convite: <b>{info.data.email}</b></p>
            {g.data?.enabled && <><a className="btn block gbtn" href="/api/auth/google"><GoogleG />Aceitar com Google</a><p className="small muted" style={{ margin: "8px 0 0" }}>Use a conta Google de {info.data.email}.</p><div className="or" role="separator"><span>ou crie uma senha</span></div></>}
            <div className="stack">
              <Field label="Seu nome completo"><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoComplete="name" required /></Field>
              <Field label="Senha" hint="Mínimo de 10 caracteres."><input type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} autoComplete="new-password" minLength={10} required /></Field>
            </div>
            {err && <p className="err" role="alert">{err}</p>}
            <p className="small muted legal-note">Ao continuar, você concorda com os <Link href="/termos-de-uso">Termos de Uso</Link> e com a <Link href="/politica-de-privacidade">Política de Privacidade</Link>.</p>
            <Button className="primary block" style={{ marginTop: 20 }} loading={accept.isPending}>Aceitar e entrar</Button>
          </form>
        )}
      </div>
    </div></div>
  );
}
