import { useState } from "react";
import { Link, useLocation } from "wouter";
import { trpc, errMsg } from "../lib/trpc";
import { Field } from "../components/ui";
import { Logo } from "../components/ui";

export default function Login() {
  const [, go] = useLocation();
  const utils = trpc.useUtils();
  const login = trpc.auth.login.useMutation();
  const reg = trpc.auth.register.useMutation();
  const [mode, setMode] = useState<"in" | "up">("in");
  const [f, setF] = useState({ name: "", email: "", password: "", phone: "" });
  const [err, setErr] = useState("");
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr("");
    try {
      const r = mode === "in" ? await login.mutateAsync({ email: f.email, password: f.password }) : await reg.mutateAsync(f);
      await utils.auth.me.invalidate();
      go(["master", "analista"].includes(r.role) ? "/admin" : r.role === "indicador" ? "/portal" : "/hub");
    } catch (e) { setErr(errMsg(e)); }
  };
  return (
    <div className="login">
      <div>
        <Link href="/" style={{ display: "block", marginBottom: 24 }}><Logo /></Link>
        <form className="card" onSubmit={submit}>
          <h1 style={{ fontSize: 22, marginBottom: 4 }}>{mode === "in" ? "Entrar" : "Criar conta"}</h1>
          <p className="muted small">{mode === "in" ? "Clientes, indicadores e equipe usam a mesma entrada." : "Para acompanhar suas demandas em um só lugar."}</p>
          <div className="stack">
            {mode === "up" && <Field label="Nome completo"><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoComplete="name" /></Field>}
            <Field label="E-mail"><input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} autoComplete="email" /></Field>
            <Field label="Senha" hint={mode === "up" ? "Mínimo de 8 caracteres." : undefined}><input type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} autoComplete={mode === "in" ? "current-password" : "new-password"} /></Field>
          </div>
          {err && <p className="err" role="alert">{err}</p>}
          <button className="btn primary" style={{ width: "100%", marginTop: 20 }} disabled={login.isPending || reg.isPending}>{mode === "in" ? "Entrar" : "Criar conta"}</button>
          <p className="small" style={{ textAlign: "center", margin: "16px 0 0" }}><button type="button" className="linkbtn" onClick={() => { setMode(mode === "in" ? "up" : "in"); setErr(""); }}>{mode === "in" ? "Ainda não tenho conta" : "Já tenho conta"}</button></p>
        </form>
      </div>
    </div>
  );
}
