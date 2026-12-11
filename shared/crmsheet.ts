/**
 * Importação de planilha (.xlsx) para a Base CRM: colunas esperadas por tipo, mapeamento automático,
 * conversão das linhas e plano de mesclagem. Regra pura, sem I/O.
 */
import { norm } from "./crmview";
import type { CrmRecordInput } from "./crmimport";

export type FieldType = "text" | "number" | "date";
export type FieldSpec = { key: string; label: string; type: FieldType; required?: boolean; aliases: string[] };
export type SheetKind = "client" | "contact" | "cambio" | "other" | "pipe" | "partner";

export const SHEET_KINDS: { kind: SheetKind; label: string; fields: FieldSpec[] }[] = [
  { kind: "client", label: "Base de clientes", fields: [
    { key: "name", label: "Cliente", type: "text", required: true, aliases: ["cliente", "nome", "razao social"] },
    { key: "doc", label: "CPF / CNPJ", type: "text", aliases: ["cpf cnpj", "cpf", "cnpj", "documento"] },
    { key: "group", label: "Grupo econômico", type: "text", aliases: ["grupo economico", "grupo"] },
    { key: "activity", label: "Atuação", type: "text", aliases: ["atuacao"] },
    { key: "commercial", label: "Comercial", type: "text", aliases: ["comercial", "responsavel"] },
    { key: "internal", label: "Interno", type: "text", aliases: ["interno"] },
    { key: "finder", label: "Indicador", type: "text", aliases: ["indicador"] },
    { key: "advisor", label: "Assessor", type: "text", aliases: ["assessor"] },
    { key: "contact", label: "Contato", type: "text", aliases: ["contato"] },
    { key: "phone", label: "Celular", type: "text", aliases: ["celular", "telefone"] },
    { key: "email", label: "E-mail", type: "text", aliases: ["e mail", "email"] },
    { key: "operated", label: "Produto já operado", type: "text", aliases: ["produto ja operado", "operado"] },
    { key: "bank", label: "Banco", type: "text", aliases: ["banco"] },
    { key: "account", label: "Conta", type: "text", aliases: ["conta"] },
    { key: "product", label: "Produto", type: "text", aliases: ["produto"] },
    { key: "iban", label: "IBAN", type: "text", aliases: ["iban"] },
    { key: "status", label: "Status", type: "text", aliases: ["status", "situacao"] },
    { key: "approvedOn", label: "Data de aprovação", type: "text", aliases: ["data aprovacao", "data de aprovacao"] },
    { key: "notes", label: "Observações", type: "text", aliases: ["observacoes de contato comercial", "observacoes", "obs"] },
  ] },
  { kind: "contact", label: "Leads (contatos)", fields: [
    { key: "company", label: "Empresa", type: "text", required: true, aliases: ["empresa", "cliente", "razao social"] },
    { key: "contact", label: "Contato", type: "text", aliases: ["contato", "nome"] },
    { key: "email", label: "E-mail", type: "text", aliases: ["e mail", "email"] },
  ] },
  { kind: "cambio", label: "Câmbios fechados", fields: [
    { key: "date", label: "Data", type: "date", aliases: ["data", "data de fechamento", "status"] },
    { key: "name", label: "Cliente", type: "text", required: true, aliases: ["cliente"] },
    { key: "bank", label: "Banco", type: "text", aliases: ["bancos", "banco"] },
    { key: "origin", label: "Originador", type: "text", aliases: ["originador"] },
    { key: "side", label: "Tipo de operação", type: "text", aliases: ["tipo de operacao", "tipo"] },
    { key: "currency", label: "Moeda", type: "text", aliases: ["moeda"] },
    { key: "quantity", label: "Quantidade", type: "number", aliases: ["quantidade", "qtd"] },
    { key: "rate", label: "Taxa de fechamento", type: "number", aliases: ["tx fechamento", "taxa de fechamento"] },
    { key: "coverage", label: "Taxa de cobertura", type: "number", aliases: ["taxa de cobertura", "tx cobertura"] },
    { key: "total", label: "Total (R$)", type: "number", aliases: ["total"] },
    { key: "net", label: "Receita líquida", type: "number", aliases: ["rentabilidade liquida", "receita liquida", "rentabilidade"] },
  ] },
  { kind: "other", label: "Demais operações", fields: [
    { key: "company", label: "Empresa", type: "text", aliases: ["empresa"] },
    { key: "bank", label: "Banco / parceiro", type: "text", aliases: ["banco", "parceiro"] },
    { key: "date", label: "Data de referência", type: "date", aliases: ["data", "data de referencia"] },
    { key: "origin", label: "Originador", type: "text", aliases: ["originador"] },
    { key: "product", label: "Produto", type: "text", required: true, aliases: ["produto"] },
    { key: "name", label: "Cliente", type: "text", required: true, aliases: ["cliente"] },
    { key: "gross", label: "Receita bruta", type: "number", aliases: ["receita bruta", "bruto"] },
    { key: "quantity", label: "Quantidade", type: "number", aliases: ["quantidade"] },
    { key: "net", label: "Receita líquida", type: "number", aliases: ["receita liquida", "liquido"] },
  ] },
  { kind: "pipe", label: "Pipeline", fields: [
    { key: "area", label: "Área", type: "text", required: true, aliases: ["area"] },
    { key: "name", label: "Cliente", type: "text", required: true, aliases: ["cliente", "nome"] },
    { key: "date", label: "Data de entrada", type: "date", aliases: ["data", "entrada"] },
    { key: "stage", label: "Etapa", type: "text", aliases: ["etapa", "estagio", "status"] },
    { key: "product", label: "Produto", type: "text", aliases: ["produto"] },
    { key: "value", label: "Valor", type: "number", aliases: ["valor"] },
    { key: "partner", label: "Parceiro / instituição", type: "text", aliases: ["parceiro", "instituicao", "banco"] },
    { key: "finder", label: "Indicador", type: "text", aliases: ["indicador"] },
    { key: "origin", label: "Originador", type: "text", aliases: ["originador", "origem"] },
    { key: "owner", label: "Responsável", type: "text", aliases: ["responsavel", "owner"] },
    { key: "details", label: "Andamento", type: "text", aliases: ["andamento", "detalhes", "observacoes"] },
  ] },
  { kind: "partner", label: "Parceiros B2B", fields: [
    { key: "name", label: "Parceiro", type: "text", required: true, aliases: ["parceiro", "nome", "razao social"] },
    { key: "doc", label: "CPF / CNPJ", type: "text", aliases: ["cpf cnpj", "cnpj", "cpf", "documento"] },
    { key: "contract", label: "MOU", type: "text", aliases: ["mou", "contrato"] },
    { key: "commission", label: "Comissão", type: "number", aliases: ["comissao"] },
    { key: "contact", label: "Contato", type: "text", aliases: ["contato"] },
    { key: "origin", label: "Originador", type: "text", aliases: ["originador"] },
    { key: "manager", label: "Gestor", type: "text", aliases: ["gestor"] },
    { key: "phone", label: "Telefone", type: "text", aliases: ["telefone", "celular"] },
    { key: "email", label: "E-mail", type: "text", aliases: ["e mail", "email"] },
    { key: "bank", label: "Banco", type: "text", aliases: ["banco"] },
    { key: "agency", label: "Agência", type: "text", aliases: ["agencia"] },
    { key: "account", label: "Conta", type: "text", aliases: ["conta"] },
    { key: "pix", label: "PIX", type: "text", aliases: ["pix"] },
  ] },
];
export const specOf = (kind: string) => SHEET_KINDS.find((k) => k.kind === kind);

/** Para cada campo, o índice da coluna cujo título bate com um apelido (ou -1). Cada coluna serve a um campo só. */
export function autoMap(kind: SheetKind, headers: unknown[]): Record<string, number> {
  const spec = specOf(kind)!; const heads = headers.map((h) => norm(h)); const used = new Set<number>(); const out: Record<string, number> = {};
  for (const f of spec.fields) {
    let idx = -1;
    for (const a of [norm(f.label), ...f.aliases.map(norm)]) { const i = heads.findIndex((h, j) => h === a && !used.has(j)); if (i >= 0) { idx = i; break; } }
    out[f.key] = idx; if (idx >= 0) used.add(idx);
  }
  return out;
}

const txt = (v: unknown) => (v == null ? null : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).trim() || null);
export function toNumber(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (v == null) return null;
  let s = String(v).trim().replace(/^R\$\s*/, "").replace(/\s/g, ""); if (!s) return null;
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", "."); // 1.234,50
  const n = Number(s); return Number.isFinite(n) ? n : null;
}
/** Data como "AAAA-MM-DD". Aceita Date do Excel, ISO e dd/mm/aaaa. Texto que não é data (PIPE, FECHADO) passa como está. */
export function toDate(v: unknown): string | null {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString().slice(0, 10);
  const s = txt(v); if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(s);
  if (m) { const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]); const d = new Date(Date.UTC(y, Number(m[2]) - 1, Number(m[1]))); if (d.getUTCMonth() === Number(m[2]) - 1) return d.toISOString().slice(0, 10); return null; }
  return s;
}

export type SheetError = { row: number; message: string };
/** Converte as linhas (sem o cabeçalho) segundo o mapeamento. `row` nos erros é o número da linha na planilha. */
export function rowsToData(kind: SheetKind, rows: unknown[][], mapping: Record<string, number>, firstRow = 2) {
  const spec = specOf(kind)!; const data: Record<string, any>[] = []; const errors: SheetError[] = [];
  rows.forEach((r, i) => {
    if (r.every((c) => c == null || String(c).trim() === "")) return;
    const d: Record<string, any> = {}; const bad: string[] = [];
    for (const f of spec.fields) {
      const col = mapping[f.key]; const raw = col != null && col >= 0 ? r[col] : null;
      if (f.type === "number") { const n = toNumber(raw); if (raw != null && String(raw).trim() !== "" && n == null) bad.push(`${f.label} não é número`); d[f.key] = n; }
      else if (f.type === "date") d[f.key] = toDate(raw);
      else d[f.key] = txt(raw);
      if (f.required && d[f.key] == null) bad.push(`${f.label} em branco`);
    }
    if (bad.length) errors.push({ row: firstRow + i, message: bad.join("; ") }); else data.push(d);
  });
  return { data, errors };
}

/** Chave de identidade: o que faz duas linhas serem "o mesmo registro" ao mesclar. */
export function identity(kind: string, d: Record<string, any>, ref = ""): string {
  const digits = (v: unknown) => String(v ?? "").replace(/\D/g, "");
  switch (kind) {
    case "client": return digits(d.doc).length >= 11 ? "doc:" + digits(d.doc) : "n:" + norm(d.name);
    case "partner": return digits(d.doc).length >= 11 ? "doc:" + digits(d.doc) : "n:" + norm(d.name);
    case "contact": return d.email ? "e:" + String(d.email).toLowerCase() : "n:" + norm(d.company) + "|" + norm(d.contact);
    case "pipe": return [norm(d.area), norm(d.name), norm(d.product)].join("|");
    case "cambio": return [d.date ?? "", norm(d.name), norm(d.currency), typeof d.quantity === "number" ? d.quantity.toFixed(2) : "", norm(d.bank)].join("|");
    case "other": return [d.date ?? "", norm(d.name), norm(d.product), norm(d.company), norm(d.bank), typeof d.gross === "number" ? d.gross.toFixed(2) : ""].join("|");
    default: return ref;
  }
}

/** manualKeys: campos digitados no sistema (site ou equipe). Se já estão preenchidos, a planilha não os troca. */
type Existing = { id: number; ref: string; data: Record<string, any>; manualKeys?: string[] | null };
const blank = (v: unknown) => v == null || (typeof v === "string" && v.trim() === "");
export type MergePlan = {
  insert: CrmRecordInput[];
  update: { id: number; data: Record<string, any>; name: string | null }[];
  unchanged: number;
};
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
export const nameOf = (kind: string, d: Record<string, any>) => (kind === "contact" ? d.company : d.name) ?? null;

/**
 * Mescla: acha o registro existente pela identidade (com sufixo #n para repetidos), atualiza só os campos que vieram
 * preenchidos e insere o resto. Não apaga nada. Campo digitado no sistema e preenchido não é trocado (o sistema prevalece). `meta` (opcional, paralelo a `incoming`) traz ref e linha de origem,
 * usados quando o tipo não tem identidade pelo conteúdo e para nomear os novos registros.
 */
export function planMerge(kind: string, existing: Existing[], incoming: Record<string, any>[], meta?: { ref: string; line: number | null }[]): MergePlan {
  const bucket = new Map<string, Existing>(); const seen = new Map<string, number>();
  const keyed = (k: string, counter: Map<string, number>) => { const n = (counter.get(k) ?? 0) + 1; counter.set(k, n); return n === 1 ? k : `${k}#${n}`; };
  for (const e of existing) bucket.set(keyed(identity(kind, e.data, e.ref), seen), e);
  const usedRefs = new Set(existing.map((e) => e.ref));
  const inSeen = new Map<string, number>(); const plan: MergePlan = { insert: [], update: [], unchanged: 0 };
  incoming.forEach((d, i) => {
    const k = keyed(identity(kind, d, meta?.[i]?.ref ?? ""), inSeen); const hit = bucket.get(k);
    if (hit) {
      const manual = new Set(hit.manualKeys ?? []);
      const merged = { ...hit.data }; for (const [f, v] of Object.entries(d)) if (v != null && !(manual.has(f) && !blank(merged[f]))) merged[f] = v;
      if (same(merged, hit.data)) plan.unchanged++; else plan.update.push({ id: hit.id, data: merged, name: nameOf(kind, merged) });
    } else {
      const wanted = meta?.[i]?.ref; const ref = wanted && !usedRefs.has(wanted) ? wanted : "m:" + k; usedRefs.add(ref);
      plan.insert.push({ kind, ref, line: meta?.[i]?.line ?? null, name: nameOf(kind, d), data: d });
    }
  });
  return plan;
}
