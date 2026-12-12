/**
 * CPF e CNPJ: normalização e dígitos verificadores.
 * CNPJ alfanumérico (Receita Federal, a partir de julho de 2026): 12 posições com letras ou números
 * e 2 dígitos verificadores numéricos. O cálculo usa o código ASCII menos 48 de cada posição,
 * o que dá o mesmo resultado do CNPJ só com números.
 */
export type DocKind = "CPF" | "CNPJ";

/** Só letras e números, em maiúsculas. "12.345.678/0001-95" → "12345678000195". */
export const docKey = (v: unknown) => String(v ?? "").toUpperCase().replace(/[^0-9A-Z]/g, "");

function cpfValid(d: string) {
  if (!/^\d{11}$/.test(d) || /^(\d)\1{10}$/.test(d)) return false;
  const dv = (len: number) => { let s = 0; for (let i = 0; i < len; i++) s += Number(d[i]) * (len + 1 - i); const r = (s * 10) % 11; return r === 10 ? 0 : r; };
  return dv(9) === Number(d[9]) && dv(10) === Number(d[10]);
}

function cnpjValid(d: string) {
  if (!/^[0-9A-Z]{12}\d{2}$/.test(d) || /^(\d)\1{13}$/.test(d)) return false;
  const val = (c: string) => c.charCodeAt(0) - 48;
  const dv = (len: number) => {
    const w = len === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    let s = 0; for (let i = 0; i < len; i++) s += val(d[i]) * w[i];
    const r = s % 11; return r < 2 ? 0 : 11 - r;
  };
  return dv(12) === Number(d[12]) && dv(13) === Number(d[13]);
}

/** Documento válido devolve a chave e o tipo; inválido ou vazio devolve null. */
export function parseDoc(v: unknown): { key: string; kind: DocKind } | null {
  const k = docKey(v);
  if (k.length === 11 && cpfValid(k)) return { key: k, kind: "CPF" };
  if (k.length === 14 && cnpjValid(k)) return { key: k, kind: "CNPJ" };
  return null;
}

/** Mensagem para quem digitou: vazio é aceito (cadastro provisório); preenchido precisa ser válido. */
export function docError(v: unknown): string | null {
  const k = docKey(v);
  if (!k) return null;
  if (parseDoc(k)) return null;
  if (k.length === 11) return "CPF inválido. Confira os números.";
  if (k.length === 14) return "CNPJ inválido. Confira os números.";
  return "Informe um CPF (11 dígitos) ou um CNPJ (14 posições).";
}

/** Exibição: 123.456.789-09 ou 12.345.678/0001-95 (também para CNPJ alfanumérico). */
export function formatDoc(v: unknown): string {
  const p = parseDoc(v); if (!p) return String(v ?? "");
  const k = p.key;
  return p.kind === "CPF" ? `${k.slice(0, 3)}.${k.slice(3, 6)}.${k.slice(6, 9)}-${k.slice(9)}` : `${k.slice(0, 2)}.${k.slice(2, 5)}.${k.slice(5, 8)}/${k.slice(8, 12)}-${k.slice(12)}`;
}
