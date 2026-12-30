/** CPF e CNPJ: limpeza, conferência dos dígitos e formato. Regras puras. Testes em document.test.ts. */
import type { Profile } from "./catalog";

/** Só letras e números, em maiúsculas. O CNPJ emitido desde julho de 2026 pode ter letras nas 12 primeiras posições. */
export const cleanDocument = (v: unknown) => String(v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

/** Módulo 11 com pesos de 2 a `max`, da direita para a esquerda. Letra vale o código do caractere menos 48. */
function digit(s: string, max: number) {
  let w = 2, sum = 0;
  for (let i = s.length - 1; i >= 0; i--) { sum += (s.charCodeAt(i) - 48) * w; w = w === max ? 2 : w + 1; }
  const r = sum % 11; return String(r < 2 ? 0 : 11 - r);
}
const checks = (body: string, max: number) => { const a = digit(body, max); return a + digit(body + a, max); };

/** Pessoa e documento formatado, ou null se não for um CPF nem um CNPJ válido. */
export function parseDocument(v: unknown): { person: Profile; formatted: string } | null {
  const s = cleanDocument(v);
  if (/^(.)\1*$/.test(s)) return null; // todos iguais passam na conta, mas não existem
  if (/^\d{11}$/.test(s)) return checks(s.slice(0, 9), 12) === s.slice(9) ? { person: "PF", formatted: maskDocument(s) } : null;
  if (/^[A-Z0-9]{12}\d{2}$/.test(s)) return checks(s.slice(0, 12), 9) === s.slice(12) ? { person: "PJ", formatted: maskDocument(s) } : null;
  return null;
}
export function documentError(v: unknown): string | null {
  const s = cleanDocument(v);
  if (!s) return "Informe o CPF ou o CNPJ.";
  if (parseDocument(s)) return null;
  return s.length === 11 || s.length === 14 ? "Esse número não confere. Revise o CPF ou o CNPJ." : "Número incompleto: o CPF tem 11 números e o CNPJ tem 14 posições.";
}
/** Formato enquanto a pessoa digita: até 11 números é CPF; com letra ou mais de 11, CNPJ. */
export function maskDocument(v: unknown): string {
  const s = cleanDocument(v).slice(0, 14);
  if (/^\d{0,11}$/.test(s)) return s.replace(/^(\d{3})(\d)/, "$1.$2").replace(/^(\d{3}\.\d{3})(\d)/, "$1.$2").replace(/^(\d{3}\.\d{3}\.\d{3})(\d)/, "$1-$2");
  return [s.slice(0, 2), s.slice(2, 5), s.slice(5, 8)].filter(Boolean).join(".") + (s.length > 8 ? "/" + s.slice(8, 12) : "") + (s.length > 12 ? "-" + s.slice(12) : "");
}
