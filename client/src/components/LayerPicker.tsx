import { useEffect, useRef, type ReactNode } from "react";
import type { Profile, ServiceKey } from "@shared/catalog";
import { cleanDocument, maskDocument, parseDocument } from "@shared/document";
import { Field } from "./ui";
import { FAMILY_BY_KEY, PERSON_LABEL, familiesFor, layerText, productsFor, type FamilyKey } from "@shared/layers";

/** Começo do pedido: CPF ou CNPJ. A pessoa sai do número, como nos bancos. */
function DocumentStep({ value, onChange, onDone }: { value: string; onChange: (v: string) => void; onDone: () => void }) {
  const ok = parseDocument(value); const full = [11, 14].includes(cleanDocument(value).length);
  return <div className="stack"><Field label="CPF ou CNPJ de quem vai contratar *" hint="Com o CPF abrimos as opções para pessoa física; com o CNPJ, para empresas.">
    <input value={value} onChange={(e) => onChange(maskDocument(e.target.value))} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); onDone(); } }} placeholder="000.000.000-00" autoComplete="off" autoCapitalize="characters" spellCheck={false} /></Field>
    <p className="small" role="status" style={{ margin: 0, minHeight: 24 }}>{ok ? <span className="pill ok">{PERSON_LABEL[ok.person]}</span> : full ? <span className="muted">Confira o número: ele ainda não fecha.</span> : null}</p></div>;
}

/** Pergunta PF ou PJ, sem nada marcado de início. Usada na consulta de câmbio, em que o cliente já tem cadastro. */
export function PersonChoice({ value, onChange }: { value: Profile | null; onChange: (p: Profile) => void }) {
  return (
    <div><p className="lab" style={{ marginBottom: 8 }}>A operação é para</p>
      <div className="grid2" role="radiogroup" aria-label="Pessoa física ou jurídica">
        {(["PF", "PJ"] as const).map((p) => <button key={p} type="button" role="radio" aria-checked={value === p} className={`layer-opt ${value === p ? "on" : ""}`} onClick={() => onChange(p)}><b>{PERSON_LABEL[p]}</b><span className="small muted">{p === "PF" ? "Em nome de uma pessoa, com CPF." : "Em nome de uma empresa, com CNPJ."}</span></button>)}
      </div></div>
  );
}

interface Props {
  doc: string; onDoc: (v: string) => void; onDocDone: () => void;
  person: Profile | null; onPerson: (p: Profile | null) => void;
  family: FamilyKey | null; onFamily: (f: FamilyKey | null) => void;
  services: ServiceKey[]; onServices: (s: ServiceKey[]) => void;
  categories: string[]; category: string; onCategory: (c: string) => void;
}

/** Pessoa > família > produto. Cada tela mostra só a próxima escolha; a trilha no alto volta uma camada. */
export function LayerPicker({ doc, onDoc, onDocDone, person, onPerson, family, onFamily, services, onServices, categories, category, onCategory }: Props) {
  const title = useRef<HTMLHeadingElement>(null); const first = useRef(true);
  // a escolha feita some da tela: o foco vai para o título da camada nova
  useEffect(() => { if (first.current) { first.current = false; return; } title.current?.focus(); }, [person, family]);
  const drop = (k: ServiceKey) => onServices(services.filter((x) => x !== k));
  const toggle = (k: ServiceKey) => (services.includes(k) ? drop(k) : onServices([...services, k]));
  const openFamily = (f: FamilyKey) => {
    const only = productsFor(person!, f);
    if (only.length === 1 && !services.includes(only[0])) onServices([...services, only[0]]); // família de um produto só já entra marcada
    onFamily(f);
  };
  const head = (t: string, sub?: string) => <div><h2 className="layer-title" tabIndex={-1} ref={title}>{t}</h2>{sub && <p className="muted small" style={{ margin: "4px 0 0" }}>{sub}</p>}</div>;

  let body: ReactNode;
  if (!person) body = <DocumentStep value={doc} onChange={onDoc} onDone={onDocDone} />;
  else if (!family) body = <>{head("O que você precisa?")}
    <div className="grid2">{familiesFor(person).map((f) => <button key={f.key} type="button" className="layer-opt" onClick={() => openFamily(f.key)}><b>{f.label}</b><span className="small muted">{f.short}</span></button>)}</div></>;
  else if (family === "consorcio") body = <>{head("Qual é o bem ou serviço?")}
    <div className="grid2" role="radiogroup" aria-label="Categoria do consórcio">{categories.map((c) => <button key={c} type="button" role="radio" aria-checked={category === c} className={`layer-opt ${category === c ? "on" : ""}`} onClick={() => { if (!services.includes("consorcio")) onServices([...services, "consorcio"]); onCategory(c); }}><b>{c}</b></button>)}</div></>;
  else if (productsFor(person, family).length === 1) body = head(FAMILY_BY_KEY[family].label, "Já está no seu pedido. Continue para informar os detalhes ou adicione outro serviço.");
  else body = <>{head(`Qual ${FAMILY_BY_KEY[family].label.toLowerCase()}?`, "Marque um ou mais.")}
    <div className="grid2">{productsFor(person, family).map((k) => { const s = layerText(k); return (
      <label key={k} className={`check ${services.includes(k) ? "on" : ""}`}><input type="checkbox" checked={services.includes(k)} onChange={() => toggle(k)} /><span><b>{s.label}</b><br /><span className="small muted">{s.short}</span></span></label>); })}</div></>;

  return (
    <div className="stack">
      {person && <nav className="layer-trail" aria-label="Suas escolhas">
        <button type="button" className="linkbtn" onClick={() => { onPerson(null); }}>{PERSON_LABEL[person]}</button>
        {family && <><span aria-hidden="true">›</span><button type="button" className="linkbtn" onClick={() => onFamily(null)}>{FAMILY_BY_KEY[family].label}</button></>}
        <span className="small muted">Toque para trocar</span>
      </nav>}
      {body}
      {services.length > 0 && <div className="layer-picked"><p className="lab" style={{ margin: 0 }}>No seu pedido</p>
        <ul>{services.map((k) => <li key={k}><span>{layerText(k).label}{k === "consorcio" && category ? `: ${category}` : ""}</span><button type="button" className="linkbtn" aria-label={`Tirar ${layerText(k).label}`} onClick={() => { drop(k); if (person && family && productsFor(person, family).length === 1 && productsFor(person, family)[0] === k) onFamily(null); }}>Tirar</button></li>)}</ul>
        {family && <button type="button" className="btn sm" onClick={() => onFamily(null)}>Adicionar outro serviço</button>}</div>}
    </div>
  );
}
