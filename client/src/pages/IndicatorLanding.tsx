import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { trpc, errMsg } from "../lib/trpc";
import { Field } from "../components/ui";
import { Turnstile } from "../components/Turnstile";
import { maskDoc, maskPhone } from "../lib/mask";
import { Button } from "../components/ui";

export default function IndicatorLanding() {
  const [, go] = useLocation();
  const utils = trpc.useUtils();
  const apply = trpc.indicator.submitApplication.useMutation();
  const [f, setF] = useState({ name: "", email: "", password: "", phone: "", legalName: "", document: "", address: "", pixKey: "", signerName: "" });
  const [ok, setOk] = useState(false);
  const [token, setToken] = useState("");
  const [err, setErr] = useState("");
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const g = trpc.auth.google.useQuery();
  const viaGoogle = new URLSearchParams(location.search).get("google") === "1" && g.data?.pending?.kind === "signup";
  useEffect(() => { if (viaGoogle && g.data?.pending) setF((x) => ({ ...x, name: x.name || g.data!.pending!.name, email: g.data!.pending!.email })); }, [viaGoogle, g.data]);
  const preview = trpc.indicator.contractPreview.useQuery({ legalName: f.legalName, document: f.document, address: f.address, pixKey: f.pixKey, commissionPct: 0 });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr("");
    if (!ok) return setErr("Marque o aceite do contrato para continuar.");
    try { await apply.mutateAsync({ ...f, password: viaGoogle ? undefined : f.password, viaGoogle: viaGoogle || undefined, phone: f.phone || undefined, address: f.address || undefined, accept: true, turnstile: token || undefined }); await utils.auth.me.invalidate(); go("/portal"); }
    catch (e) { setErr(errMsg(e)); }
  };
  return (
    <>
      <section className="hero" style={{ padding: "72px 0 56px" }}>
        <div className="wrap" style={{ position: "relative", zIndex: 1 }}>
          <span className="eyebrow">Programa de indicadores</span>
          <h1 className="display" style={{ fontSize: "clamp(40px,5.6vw,72px)", maxWidth: "16ch", margin: "14px 0 18px" }}>Indique operações. Receba sobre o resultado líquido.</h1>
          <p className="lead" style={{ margin: 0 }}>Você indica o cliente, nós cuidamos da pesquisa de mercado, da documentação e do encaminhamento. A comissão é um percentual combinado do resultado líquido de cada fechamento.</p>
        </div>
      </section>
      <section className="wrap section" style={{ paddingTop: 56 }}>
        <div className="steps" style={{ marginBottom: 56 }}>
          <div className="step"><h3>Cadastro e contrato digital</h3><p className="muted">Você preenche os dados, lê o contrato completo e aceita online. Guardamos data, hora, IP e a impressão digital do texto aceito.</p></div>
          <div className="step"><h3>Aprovação e percentual</h3><p className="muted">Nossa equipe confere o cadastro, define o percentual e assina a contraparte. Você recebe o seu link por e-mail.</p></div>
          <div className="step"><h3>Extrato transparente</h3><p className="muted">Cada demanda aberta pelo seu link aparece no painel, com etapa, fechamento, resultado líquido e comissão.</p></div>
        </div>
        <form className="narrow" style={{ margin: 0, width: "min(820px,100%)" }} onSubmit={submit}>
          <h2 className="display" style={{ fontSize: 40, marginBottom: 20 }}>Cadastre-se</h2>
          <div className="card"><h3>Seus dados de acesso</h3><div className="grid2">
            <Field label="Nome completo"><input value={f.name} onChange={set("name")} autoComplete="name" /></Field>
            <Field label="Telefone"><input type="tel" inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: maskPhone(e.target.value) })} autoComplete="tel" /></Field>
            <Field label="E-mail" hint={viaGoogle ? "E-mail confirmado pelo Google." : undefined}><input type="email" value={f.email} onChange={set("email")} autoComplete="email" readOnly={viaGoogle} /></Field>
            {!viaGoogle && <Field label="Senha" hint="Mínimo de 10 caracteres."><input type="password" value={f.password} onChange={set("password")} autoComplete="new-password" /></Field>}</div></div>
          <div className="card"><h3>Parte contratante (PARTE1)</h3><div className="grid2">
            <Field label="Razão social ou nome completo"><input value={f.legalName} onChange={set("legalName")} /></Field>
            <Field label="CNPJ ou CPF"><input inputMode="numeric" value={f.document} onChange={(e) => setF({ ...f, document: maskDoc(e.target.value) })} /></Field>
            <Field label="Endereço completo" className="full"><input value={f.address} onChange={set("address")} /></Field>
            <Field label="Chave PIX para recebimento" className="full" hint="O contrato prevê pagamento por PIX, em conta PJ, na chave informada aqui."><input value={f.pixKey} onChange={set("pixKey")} /></Field></div></div>
          <div className="card"><h3>Contrato</h3>
            <p className="small muted">O percentual da sua comissão é definido na aprovação e fica registrado no seu painel. O texto abaixo é o que você aceita.</p>
            <div className="contract" tabIndex={0} role="region" aria-label="Texto do contrato">{preview.data?.text}</div>
            <label className="check" style={{ marginTop: 14 }}><input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} /><span>Li e aceito o contrato (versão {preview.data?.version}).</span></label>
            <div style={{ marginTop: 14 }}><Field label="Digite seu nome completo para assinar"><input value={f.signerName} onChange={set("signerName")} /></Field></div></div>
          <Turnstile onToken={setToken} />
          {err && <p className="err" role="alert">{err}</p>}
          <div className="actionbar"><Button className="primary lg" loading={apply.isPending}>{apply.isPending ? "Enviando…" : "Aceitar e enviar cadastro"}</Button></div>
        </form>
      </section>
    </>
  );
}
