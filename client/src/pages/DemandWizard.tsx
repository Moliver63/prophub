import { emailError, phoneError, REQUIRE_PHONE } from "@shared/contact";
import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { trpc, errMsg } from "../lib/trpc";
import { Field, DynamicField, Button } from "../components/ui";
import { maskPhone } from "../lib/mask";
import { Turnstile } from "../components/Turnstile";
import { SERVICES, SERVICE_BY_KEY, KYC_PJ_SECTIONS, FIDC_FIELDS, buildChecklist, extraFieldsFor, needsFidc, needsKycPj, type Profile, type ServiceKey } from "@shared/catalog";

import { documentError, parseDocument } from "@shared/document";
import { LayerPicker } from "../components/LayerPicker";
import { useLayers } from "../lib/layers";
import { isLayered, openFromLink, withCategories, type FamilyKey } from "@shared/layers";

const qs = () => new URLSearchParams(location.search);

export default function DemandWizard() {
  const me = trpc.auth.me.useQuery();
  const create = trpc.public.createDemand.useMutation();
  const [profile, setProfile] = useState<Profile>("PJ");
  const [services, setServices] = useState<ServiceKey[]>([]);
  const [details, setDetails] = useState<Record<string, Record<string, string>>>({});
  const [kyc, setKyc] = useState<Record<string, string>>({});
  const [fidc, setFidc] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState("");
  const [c, setC] = useState({ name: "", role: "", email: "", phone: "", who: "" });
  const [step, setStep] = useState(0);
  const [token, setToken] = useState("");
  const [done, setDone] = useState<{ protocol: string } | null>(null);
  const [error, setError] = useState("");
  // Camadas: com o interruptor desligado nada daqui aparece nem muda o formulário.
  const layers = useLayers();
  const [person, setPerson] = useState<Profile | null>(null);
  const [doc, setDoc] = useState("");
  const [family, setFamily] = useState<FamilyKey | null>(null);
  const [link, setLink] = useState<ServiceKey | null>(null);
  useEffect(() => {
    if (!layers.on) return;
    const s = qs().get("servico") as ServiceKey | null;
    setLink(s && SERVICE_BY_KEY[s] ? s : null); setServices([]);
  }, [layers.on]);
  const choosePerson = (p: Profile | null) => {
    setPerson(p); setFamily(null); setError("");
    if (!p) return;
    setProfile(p);
    const open = link ? openFromLink(p, link) : { family: null, services: [] as ServiceKey[] };
    setServices((cur) => [...new Set([...cur.filter((k) => isLayered(p, k)), ...open.services])]);
    setFamily(open.family); setLink(null);
  };

  useEffect(() => {
    const s = qs().get("servico") as ServiceKey | null;
    if (s && SERVICES.some((x) => x.key === s)) setServices([s]);
    const r = qs().get("ref"); if (r) sessionStorage.setItem("ph_ref", r);
  }, []);
  useEffect(() => { if (me.data) setC((x) => ({ ...x, name: x.name || me.data!.name, email: x.email || me.data!.email })); }, [me.data]);

  const available = SERVICES.filter((s) => s.profiles.includes(profile));
  useEffect(() => { setServices((cur) => cur.filter((k) => SERVICE_BY_KEY[k].profiles.includes(profile))); }, [profile]);

  const kycOn = needsKycPj(profile, services), fidcOn = needsFidc(profile, services);
  const checklist = useMemo(() => buildChecklist(profile, services), [profile, services]);
  const extras = extraFieldsFor(profile, services).map((x) => (layers.on && x.service === "consorcio" ? { ...x, fields: withCategories(x.fields, layers.categories) } : x));
  const steps = ["Perfil e serviços", "Detalhes", ...(kycOn || fidcOn ? ["Cadastro da empresa"] : []), "Contato", "Revisão"];
  const last = steps.length - 1;
  const name = steps[step];

  const toggle = (k: ServiceKey) => setServices((s) => (s.includes(k) ? s.filter((x) => x !== k) : [...s, k]));
  const setDetail = (svc: string, key: string, v: string) => setDetails((d) => ({ ...d, [svc]: { ...d[svc], [key]: v } }));

  const missing = (): string | null => {
    if (layers.on && name === "Perfil e serviços") {
      if (!person) return documentError(doc);
      if (services.includes("consorcio") && !details.consorcio?.categoria) return "Escolha a categoria do consórcio.";
    }
    if (name === "Perfil e serviços" && services.length === 0) return "Escolha ao menos uma demanda.";
    if (name === "Detalhes") for (const { service, fields } of extras) for (const f of fields) if (f.required && !(details[service]?.[f.key] ?? "").trim()) return `Preencha: ${f.label}`;
    if (name === "Contato") {
      if (c.name.trim().length < 2) return "Informe seu nome.";
      return emailError(c.email) ?? phoneError(c.phone);
    }
    return null;
  };
  const next = () => { const m = missing(); if (m && !(layers.on && step === 0 && !person && parseDocument(doc))) return setError(m);
    if (layers.on && step === 0 && !person) return choosePerson(parseDocument(doc)!.person); // primeira camada: o documento diz a pessoa
    setError(""); setStep((s) => Math.min(s + 1, last)); window.scrollTo({ top: 0 }); };

  const submit = async () => {
    setError("");
    try {
      const r = await create.mutateAsync({ ...(layers.on ? { document: doc } : {}), profile, services, details: layers.on ? Object.fromEntries(Object.entries(details).filter(([k]) => services.includes(k as ServiceKey))) : details, kyc: kycOn ? kyc : undefined, fidc: fidcOn ? fidc : undefined, notes, contactName: c.name, contactRole: c.role || undefined, contactEmail: c.email, contactPhone: c.phone || undefined, companyOrPerson: c.who || kyc.razao_social || undefined, ref: sessionStorage.getItem("ph_ref") || undefined, turnstile: token || undefined });
      sessionStorage.setItem("ph_last", JSON.stringify({ protocol: r.protocol, email: c.email }));
      setDone({ protocol: r.protocol });
    } catch (e) { setError(errMsg(e)); }
  };

  if (done) return (
    <div className="narrow page-head">
      <span className="eyebrow">Demanda registrada</span>
      <h1 className="page-title" style={{ margin: "10px 0 16px" }}>Recebemos o seu pedido.</h1>
      <div className="card">
        <p className="muted" style={{ marginBottom: 6 }}>Seu protocolo</p>
        <p className="display" style={{ fontSize: 44, margin: "0 0 12px" }}>{done.protocol}</p>
        <p>Enviamos o link de acompanhamento para <b>{c.email}</b>. O próximo passo é anexar os {checklist.filter((i) => i.required).length} documentos obrigatórios do seu checklist.</p>
        <div className="row"><Link href={`/acompanhar?protocolo=${done.protocol}`} className="btn primary">Enviar documentos agora</Link><Link href="/" className="btn">Voltar ao início</Link></div>
      </div>
    </div>
  );

  return (
    <div className="narrow" style={{ padding: "48px 0 0" }}>
      <span className="eyebrow">Nova demanda</span>
      <h1 className="page-title" style={{ margin: "10px 0 28px" }}>Conte o que você precisa.</h1>
      <ol className="wiz-steps">{steps.map((s, i) => <li key={s} aria-current={i === step ? "step" : undefined} className={i === step ? "on" : i < step ? "done" : ""}>{i + 1}. {s}</li>)}</ol>

      {layers.on && name === "Perfil e serviços" && (
        <div className="stack">
          <LayerPicker doc={doc} onDoc={(v) => { setDoc(v); setError(""); }} onDocDone={() => next()} person={person} onPerson={choosePerson} family={family} onFamily={setFamily} services={services} onServices={setServices}
            categories={layers.categories} category={details.consorcio?.categoria ?? ""} onCategory={(c) => setDetail("consorcio", "categoria", c)} />
          {services.length > 0 && <p className="small muted">Seu checklist terá <b>{checklist.length}</b> documentos ({checklist.filter((i) => i.required).length} obrigatórios). Você envia depois, no acompanhamento.</p>}
        </div>
      )}

      {!layers.on && name === "Perfil e serviços" && (
        <div className="stack">
          <div><p className="lab" style={{ marginBottom: 8 }}>Você é</p>
            <div className="seg" role="radiogroup" aria-label="Tipo de perfil"><button type="button" role="radio" aria-checked={profile === "PJ"} className={profile === "PJ" ? "on" : ""} onClick={() => setProfile("PJ")}>Pessoa jurídica</button><button type="button" role="radio" aria-checked={profile === "PF"} className={profile === "PF" ? "on" : ""} onClick={() => setProfile("PF")}>Pessoa física</button></div></div>
          <div><p className="lab" style={{ marginBottom: 8 }}>O que você precisa? Marque quantas quiser.</p>
            <div className="grid2">{available.map((s) => (
              <label key={s.key} className={`check ${services.includes(s.key) ? "on" : ""}`}>
                <input type="checkbox" checked={services.includes(s.key)} onChange={() => toggle(s.key)} />
                <span><b>{s.label}</b><br /><span className="small muted">{s.profileLabels?.[profile] ?? s.short}</span></span>
              </label>))}</div></div>
          {services.length > 0 && <p className="small muted">Seu checklist terá <b>{checklist.length}</b> documentos ({checklist.filter((i) => i.required).length} obrigatórios). Você envia depois, no acompanhamento.</p>}
        </div>
      )}

      {name === "Detalhes" && (
        <div className="stack">
          {extras.length === 0 && <p className="muted">Nada específico a preencher para as demandas escolhidas. Se quiser, descreva o contexto abaixo.</p>}
          {extras.map(({ service, fields }) => (
            <div className="card" key={service}><h3>{SERVICE_BY_KEY[service].label}</h3>
              <div className="grid2">{fields.map((f) => <DynamicField key={f.key} f={f} value={details[service]?.[f.key] ?? ""} onChange={(v) => setDetail(service, f.key, v)} />)}</div></div>))}
          <Field label="Observações gerais"><textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Prazos, contexto, instituições já consultadas." /></Field>
        </div>
      )}

      {name === "Cadastro da empresa" && (
        <div className="stack">
          <p className="muted">Este é o KYC da empresa. Preencha o que souber agora; nossa equipe pede o restante durante a análise.</p>
          {kycOn && KYC_PJ_SECTIONS.map((sec) => (
            <div className="card" key={sec.key}><h3>{sec.title}</h3>
              <div className="grid2">{sec.fields.filter((f) => !(layers.on && f.key === "cnpj")).map((f) => <DynamicField key={f.key} f={f} value={kyc[f.key] ?? ""} onChange={(v) => setKyc((k) => ({ ...k, [f.key]: v }))} />)}</div></div>))}
          {fidcOn && <div className="card"><h3>Questionário FIDC</h3><div className="grid2">{FIDC_FIELDS.map((f) => <DynamicField key={f.key} f={f} value={fidc[f.key] ?? ""} onChange={(v) => setFidc((k) => ({ ...k, [f.key]: v }))} />)}</div></div>}
        </div>
      )}

      {name === "Contato" && (
        <div className="card"><div className="grid2">
          <Field label="Nome completo *"><input value={c.name} onChange={(e) => setC({ ...c, name: e.target.value })} autoComplete="name" /></Field>
          <Field label="Cargo ou função"><input value={c.role} onChange={(e) => setC({ ...c, role: e.target.value })} /></Field>
          <Field label="E-mail *"><input type="email" value={c.email} onChange={(e) => setC({ ...c, email: e.target.value })} autoComplete="email" onBlur={() => setC((x) => ({ ...x, email: x.email.trim() }))} /></Field>
          <Field label={REQUIRE_PHONE ? "WhatsApp ou telefone *" : "WhatsApp ou telefone"}><input type="tel" inputMode="tel" value={c.phone} onChange={(e) => setC({ ...c, phone: maskPhone(e.target.value) })} autoComplete="tel" /></Field>
          <Field label={profile === "PJ" ? "Razão social" : "Nome do titular, se diferente"} className="full"><input value={c.who} onChange={(e) => setC({ ...c, who: e.target.value })} /></Field>
        </div></div>
      )}

      {name === "Revisão" && (
        <div className="stack">
          <div className="card"><h3>Resumo</h3>
            <p style={{ margin: 0 }}><b>{profile === "PJ" ? "Pessoa jurídica" : "Pessoa física"}</b> · {services.map((s) => SERVICE_BY_KEY[s].label).join(", ")}</p>
            <p className="muted" style={{ margin: "6px 0 0" }}>{c.name} · {c.email}{c.phone ? ` · ${c.phone}` : ""}</p>{layers.on && <p className="muted" style={{ margin: "6px 0 0" }}>{profile === "PJ" ? "CNPJ" : "CPF"} {doc}</p>}</div>
          <div className="card"><h3>Documentos que você vai enviar</h3>
            <ul style={{ margin: 0, paddingLeft: 18 }}>{checklist.map((i) => <li key={i.id} className={i.required ? "" : "muted"}>{i.label}{i.required ? "" : " (opcional)"}</li>)}</ul></div>
          <Turnstile onToken={setToken} />
          <p className="small muted">Ao enviar, você concorda com os <Link href="/termos-de-uso">Termos de Uso</Link> e com o tratamento dos dados para análise da operação, conforme a <Link href="/politica-de-privacidade">Política de Privacidade</Link> e a LGPD.</p>
        </div>
      )}

      {error && <p className="err" role="alert">{error}</p>}
      <div className="actionbar">
        <button className="btn" disabled={step === 0} onClick={() => { setStep(step - 1); setError(""); window.scrollTo({ top: 0 }); }}>Voltar</button>
        {step < last ? <button className="btn primary" onClick={next}>Continuar</button> : <Button className="primary lg" loading={create.isPending} onClick={submit}>{create.isPending ? "Enviando…" : "Enviar demanda"}</Button>}
      </div>
    </div>
  );
}
