export const brl = (n: number | null | undefined) => (n == null ? "—" : new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(n));
export const num = (n: number, d = 2) => new Intl.NumberFormat("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d }).format(n);
export const parseNum = (s: string) => { const v = Number(String(s).trim().replace(/\./g, "").replace(",", ".")); return Number.isFinite(v) ? v : NaN; };
export const dateBR = (d: Date | string | null | undefined) => (d ? new Date(d).toLocaleDateString("pt-BR") : "—");
