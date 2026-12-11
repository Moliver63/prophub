export const brl = (n: number | null | undefined) => (n == null ? "—" : new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(n));
export const num = (n: number, d = 2) => new Intl.NumberFormat("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d }).format(n);
/** Valor em moeda estrangeira: dólar e demais usam 1,234.56; real usa 1.234,56. */
export const fx = (n: number, currency = "BRL", d = 2) =>
  currency === "BRL" ? num(n, d) : new Intl.NumberFormat("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }).format(n);
const clean = (s: string) => String(s).trim().replace(/[^\d.,-]/g, "");
/** Aceita 1.234,56 e 1,234.56. Com os dois separadores, o último é o decimal. Com um só, ele é decimal (taxas e percentuais). */
export const parseNum = (s: string) => {
  if (String(s).trim() !== "" && !/\d/.test(String(s))) return NaN;
  let t = clean(s);
  const c = t.lastIndexOf(","), d = t.lastIndexOf(".");
  if (c >= 0 && d >= 0) t = c > d ? t.replace(/\./g, "").replace(",", ".") : t.replace(/,/g, "");
  else if (c >= 0) t = t.split(",").length > 2 ? t.replace(/,/g, "") : t.replace(",", ".");
  else if (d >= 0 && t.split(".").length > 2) t = t.replace(/\./g, "");
  const v = Number(t);
  return Number.isFinite(v) ? v : NaN;
};
/** Valores em dinheiro nunca têm 3 casas: "10.000" ou "10,000" é dez mil, em qualquer moeda. */
export const parseAmount = (s: string) => {
  const t = clean(s);
  return /^-?\d{1,3}([.,]\d{3})+$/.test(t) ? Number(t.replace(/[.,]/g, "")) : parseNum(t);
};
export const dateBR = (d: Date | string | null | undefined) => (d ? new Date(d).toLocaleDateString("pt-BR") : "—");
