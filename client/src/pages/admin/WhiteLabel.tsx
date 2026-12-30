import { useEffect, useState } from "react";
import { Button, Field } from "../../components/ui";
import { DEMO_KEY, demoProblem, type DemoInput } from "@shared/branddemo";

const DRAFT = "ph_demo_rascunho";
const BLANK: DemoInput = { company: "", short: "", gender: "f", main: "#0f3b2e", button: "#1f7a5c", logo: "" };
const draft = (): DemoInput => { try { return { ...BLANK, ...JSON.parse(localStorage.getItem(DRAFT) ?? "{}"), logo: "" }; } catch { return BLANK; } };

/** Mostra o site com a marca de um interessado, só na aba do Master. Não grava nada no servidor. */
export default function WhiteLabel() {
  const [d, setD] = useState(draft); const [err, setErr] = useState("");
  const set = <K extends keyof DemoInput>(k: K, v: DemoInput[K]) => { setErr(""); setD((x) => ({ ...x, [k]: v })); };
  useEffect(() => { if (location.hash === "#white-label") document.getElementById("white-label")?.scrollIntoView({ block: "start" }); }, []);
  const file = (f?: File) => {
    if (!f) return set("logo", "");
    if (!/^image\/(png|jpeg|webp)$/.test(f.type) || f.size > 290_000) { set("logo", ""); return setErr("O logo precisa ser PNG, JPG ou WebP de até 290 KB."); }
    const r = new FileReader(); r.onload = () => set("logo", String(r.result)); r.onerror = () => setErr("Não consegui ler o arquivo."); r.readAsDataURL(f);
  };
  const open = () => {
    const bad = demoProblem(d); if (bad) return setErr(bad);
    try { localStorage.setItem(DRAFT, JSON.stringify({ ...d, logo: "" })); } catch { /* o rascunho é só conveniência */ }
    try { sessionStorage.setItem(DEMO_KEY, JSON.stringify(d)); } catch { return setErr("O navegador bloqueou a demonstração. Saia do modo anônimo e tente de novo."); }
    location.href = "/";
  };
  return <div className="card" id="white-label" style={{ marginTop: 16 }} role="region" aria-label="White label">
    <h3 style={{ marginTop: 0 }}>White label <span className="pill">demonstração</span></h3>
    <p className="muted small" style={{ margin: 0 }}>Mostra o site público com a marca de outra empresa, só nesta aba do seu navegador. Nada muda para os clientes, nada é enviado e o painel não abre, para não expor dados reais.</p>
    <div className="wl-grid">
      <Field label="Nome da empresa"><input value={d.company} maxLength={60} onChange={(e) => set("company", e.target.value)} placeholder="Ex.: Modelo Câmbio" /></Field>
      <Field label="Nome curto" hint="Usado nas frases e no nome do Hub."><input value={d.short} maxLength={24} onChange={(e) => set("short", e.target.value)} placeholder="Ex.: Modelo" /></Field>
      <Field label="Como se fala"><select value={d.gender} onChange={(e) => set("gender", e.target.value as "f" | "m")}><option value="f">a {d.short || "empresa"}</option><option value="m">o {d.short || "grupo"}</option></select></Field>
      <Field label="Logo (opcional)" hint="PNG, JPG ou WebP, em versão para fundo escuro. Sem logo, aparece o nome."><input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => file(e.target.files?.[0])} /></Field>
      <Field label="Cor principal"><input type="color" value={d.main} onChange={(e) => set("main", e.target.value)} /></Field>
      <Field label="Cor dos botões"><input type="color" value={d.button} onChange={(e) => set("button", e.target.value)} /></Field>
    </div>
    {err && <p className="err" role="alert">{err}</p>}
    <div className="row" style={{ marginTop: 12 }}><Button className="primary" onClick={open}>Ver o site com esta marca</Button></div>
    <p className="small muted" style={{ margin: "12px 0 0" }}>Fechou com a empresa? Ela recebe uma instalação própria, com banco de dados, endereço e senhas separados.</p>
  </div>;
}
