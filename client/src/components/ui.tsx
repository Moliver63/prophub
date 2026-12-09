import { useState, type ReactNode } from "react";
import type { FieldDef } from "@shared/catalog";

export function Field({ label, hint, children, className, style }: { label: string; hint?: string; children: ReactNode; className?: string; style?: React.CSSProperties }) {
  return (
    <label className={`field ${className ?? ""}`} style={style}>
      <span className="lab">{label}</span>
      {children}
      {hint && <span className="hint">{hint}</span>}
    </label>
  );
}

export function DynamicField({ f, value, onChange }: { f: FieldDef; value: string; onChange: (v: string) => void }) {
  const label = f.label + (f.required ? " *" : "");
  const id = `f-${f.key}`;
  if (f.type === "textarea") return <Field label={label} hint={f.hint} className="full"><textarea id={id} value={value} onChange={(e) => onChange(e.target.value)} /></Field>;
  if (f.type === "select") return <Field label={label} hint={f.hint}><select id={id} value={value} onChange={(e) => onChange(e.target.value)}><option value="">Selecione</option>{f.options?.map((o) => <option key={o}>{o}</option>)}</select></Field>;
  if (f.type === "yesno") return <Field label={label} hint={f.hint}><select id={id} value={value} onChange={(e) => onChange(e.target.value)}><option value="">Selecione</option><option>Não</option><option>Sim</option></select></Field>;
  return <Field label={label} hint={f.hint}><input id={id} inputMode={f.type === "money" ? "decimal" : undefined} placeholder={f.type === "money" ? "0,00" : undefined} value={value} onChange={(e) => onChange(e.target.value)} /></Field>;
}

const STATUS: Record<string, [string, string]> = { pendente: ["Pendente", "warn"], recebido: ["Recebido", ""], conferido: ["Conferido", "ok"], recusado: ["Recusado", "bad"] };
export const DocPill = ({ status }: { status: string }) => { const [t, c] = STATUS[status] ?? [status, ""]; return <span className={`pill ${c}`}>{t}</span>; };

export function useToast() {
  const [msg, setMsg] = useState("");
  const show = (m: string) => { setMsg(m); setTimeout(() => setMsg(""), 3200); };
  return { node: msg ? <div className="toast" role="status">{msg}</div> : null, show };
}

export const Logo = ({ className = "logo", dark = false }: { className?: string; dark?: boolean }) => <img className={className} src={dark ? "/logo-dark.png" : "/logo-white.png"} alt="Propósito Partners" />;
