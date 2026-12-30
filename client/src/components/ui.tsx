import { useState, type ReactNode } from "react";
import type { FieldDef } from "@shared/catalog";
import { maskCnpj, maskCpf, maskMoney, maskPhone } from "../lib/mask";
import { brand, demo } from "@shared/brand";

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
  const k = f.key.toLowerCase();
  const mask = f.type === "money" ? maskMoney : /cnpj/.test(k) ? maskCnpj : /(^|_)cpf/.test(k) ? maskCpf : /(tel|fone|phone|whats)/.test(k) ? maskPhone : null;
  return <Field label={label} hint={f.hint}><input id={id} inputMode={f.type === "money" || mask ? "numeric" : undefined} placeholder={f.type === "money" ? "0,00" : undefined} value={value} onChange={(e) => onChange(mask ? mask(e.target.value) : e.target.value)} /></Field>;
}

const STATUS: Record<string, [string, string]> = { pendente: ["Pendente", "warn"], recebido: ["Recebido", ""], em_analise: ["Em análise", ""], conferido: ["Conferido", "ok"], dispensado: ["Dispensado pelo banco", "ok"], recusado: ["Recusado", "bad"] };
export const DocPill = ({ status }: { status: string }) => { const [t, c] = STATUS[status] ?? [status, ""]; return <span className={`pill ${c}`}>{t}</span>; };

export function useToast() {
  const [msg, setMsg] = useState("");
  const show = (m: string) => { setMsg(m); setTimeout(() => setMsg(""), 3200); };
  return { node: msg ? <div className="toast" role="status">{msg}</div> : null, show };
}

export const Logo = ({ className = "logo", dark = false }: { className?: string; dark?: boolean }) => demo ? (demo.logo ? <img className={className} src={demo.logo} alt={brand.company} /> : <span className={`${className} logo-text${dark ? " dark" : ""}`}>{brand.company}</span>) : <img className={className} src={dark ? "/logo-dark.png" : "/logo-white.png"} alt={brand.company} width={brand.logo.width} height={brand.logo.height} decoding="async" />;

export const Mark = ({ className = "mark", dark = false }: { className?: string; dark?: boolean }) => <img className={className} src={dark ? "/mark-dark.png" : "/mark-white.png"} alt="" width={256} height={256} decoding="async" />;

/** Botão com estado de carregamento: bloqueia clique duplo e avisa leitores de tela. */
export function Button({ loading, children, className = "", disabled, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { loading?: boolean }) {
  return <button {...rest} className={`btn ${className}`} disabled={disabled || loading} aria-busy={loading || undefined}>{loading && <span className="spin" aria-hidden="true" />}{children}</button>;
}

export const Skeleton = ({ h = 16, w = "100%", style }: { h?: number; w?: number | string; style?: React.CSSProperties }) => <span className="skel" style={{ height: h, width: w, ...style }} aria-hidden="true" />;

export const GoogleG = () => <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true" focusable="false"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" /><path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.7 7l7.3 5.7c4.3-4 6.8-9.9 6.8-17.2z" /><path fill="#FBBC05" d="M10.5 28.7a14.5 14.5 0 0 1 0-9.4l-7.9-6.1a24 24 0 0 0 0 21.6l7.9-6.1z" /><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.3-5.7c-2 1.4-4.6 2.3-8.6 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z" /></svg>;
