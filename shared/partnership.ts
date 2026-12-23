/**
 * Partnership do Grupo Propósito Partners: regras do modelo e leitura das tabelas coladas pelo Master.
 * Fonte das regras: apresentação "Evolução 2S2023 a 2S2026 Partnership Propósito Partners" (uso interno, dez/2026).
 * Regras puras, sem I/O. Nomes, ratings e participações de pessoas NÃO ficam no código: vivem no banco (app_settings "partnership"),
 * colados pelo Master na tela Partnership. Mudou o modelo? Basta editar as constantes abaixo.
 */

export const PARTNERSHIP_SOURCE = "Evolução do Partnership, 2S2023 a 2S2026 (apresentação interna de dez/2026)";

/** Divisão da comissão por operação, por linha de negócio. Cada linha soma 100. */
export const COMMISSION_SPLITS = [
  { key: "produtos", label: "Câmbio, derivativos, crédito, seguros, investimentos e consórcios", originator: 35, manager: 30, firm: 35 },
  { key: "consultoria", label: "Consultoria e M&A", originator: 20, manager: 45, firm: 35 },
] as const;

/** Distribuição de dividendos e reserva de caixa. */
export const DISTRIBUTION = {
  monthly: "Distribuição mensal desproporcional ao originador e ao gestor de cada operação.",
  fixedPay: "Pró-labore ou remuneração fixa apenas para sócios que não geram receita diretamente.",
  semiannual: { months: ["janeiro", "julho"], byResult: 50, byEquity: 50 },
  netOfTax: true,
  reserveMonths: 6,
  reserveNote: "O dividendo semestral respeita reserva de 6 meses de custo fixo, já prevendo investimentos (Capex).",
} as const;

/** Pesos do scorecard semestral. */
export const SCORECARD_WEIGHTS = [
  { key: "own", label: "Entrega da própria área", weight: 50 },
  { key: "others", label: "Entrega às demais áreas", weight: 30 },
  { key: "peers", label: "Avaliação qualitativa dos pares", weight: 20 },
] as const;

/** Nota ponderada (0 a 1 ou mais) a partir das três partes. Parte sem valor deixa a nota sem cálculo. */
export function weightedScore(parts: { own?: number | null; others?: number | null; peers?: number | null }): number | null {
  let total = 0;
  for (const w of SCORECARD_WEIGHTS) {
    const v = parts[w.key];
    if (typeof v !== "number" || !Number.isFinite(v)) return null;
    total += (v * w.weight) / 100;
  }
  return Math.round(total * 10_000) / 10_000;
}

export type Rating = 1 | 2 | 3 | 4 | 5 | 6;
export const RATINGS: { rating: Rating; label: string; action: string }[] = [
  { rating: 1, label: "Alta performance, acima de 100% em todas as linhas", action: "Recorrência pode habilitar o aumento de participação" },
  { rating: 2, label: "Alta performance, com alguma área a desenvolver", action: "Recorrência pode habilitar o aumento de participação" },
  { rating: 3, label: "Entrega a meta proposta", action: "Acompanhamento. Cerca de 60% dos sócios devem estar aqui; se não, o orçamento foi mal dimensionado" },
  { rating: 4, label: "Baixa performance", action: "Plano de recuperação. Quatro semestres seguidos viram rating 5" },
  { rating: 5, label: "Baixa performance recorrente", action: "Início do processo de redução e saída" },
  { rating: 6, label: "Sócio novo", action: "Sem avaliação nos primeiros 6 meses" },
];
export const ratingInfo = (r: number) => RATINGS.find((x) => x.rating === r) ?? null;

/** Ciclo anual de governança. */
export const GOVERNANCE = [
  { step: "Planejamento anual", what: "Na primeira quinzena de dezembro, os sócios revisam os resultados do ano e pactuam o orçamento seguinte." },
  { step: "Apuração mensal", what: "Registrar quem originou e quem geriu cada operação e calcular o repasse previsto." },
  { step: "Fechamento semestral", what: "Aplicar o scorecard, revisar a cobertura de caixa e avaliar o encaminhamento de cada rating." },
  { step: "Deliberação societária", what: "Registrar aprovações e formalizar transferências ou ajustes de participação." },
] as const;

/* ---------- Tabelas coladas pelo Master ---------- */

export type RatingTable = { semesters: string[]; partners: { name: string; ratings: (Rating | null)[] }[] };
export type CapitalTable = { columns: string[]; rows: { holder: string; values: (number | null)[] }[] };
export type PartnershipData = { ratings?: RatingTable & { updatedAt?: string; updatedBy?: string }; capital?: CapitalTable & { updatedAt?: string; updatedBy?: string } };
type Parsed<T> = { ok: true; value: T; warnings: string[] } | { ok: false; error: string };

export const MAX_ROWS = 200;
const EMPTY = new Set(["", "na", "n/a", "-", "—", "–"]);
const SEMESTER = /^([12])s(\d{4})$/i;

/** Texto copiado do Excel, Google Planilhas ou de uma tabela do PowerPoint: colunas por tabulação (ou ponto e vírgula). */
export function splitTable(text: string): string[][] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n").map((l) => l.trimEnd()).filter((l) => l.trim() !== "");
  const sep = lines.some((l) => l.includes("\t")) ? "\t" : ";";
  return lines.map((l) => l.split(sep).map((c) => c.trim()));
}

/** Ratings por sócio e semestre. Cabeçalho: rótulo e semestres no formato 1S2026/2S2026. Célula vazia, NA ou traço = sem registro. */
export function parseRatingTable(text: string): Parsed<RatingTable> {
  const rows = splitTable(text);
  if (rows.length < 2) return { ok: false, error: "Cole o cabeçalho com os semestres e pelo menos uma linha." };
  if (rows.length - 1 > MAX_ROWS) return { ok: false, error: `No máximo ${MAX_ROWS} linhas.` };
  const semesters = rows[0].slice(1).filter((c) => c !== "").map((c) => c.toUpperCase());
  if (!semesters.length) return { ok: false, error: "O cabeçalho não tem semestres." };
  const bad = semesters.find((s) => !SEMESTER.test(s));
  if (bad) return { ok: false, error: `Semestre "${bad}" fora do formato 1S2026 ou 2S2026.` };
  if (new Set(semesters).size !== semesters.length) return { ok: false, error: "Há semestre repetido no cabeçalho." };
  const order = semesters.map(semesterKey);
  if (order.some((k, i) => i > 0 && k <= order[i - 1])) return { ok: false, error: "Os semestres precisam estar em ordem, do mais antigo para o mais novo." };
  const partners: RatingTable["partners"] = [];
  const seen = new Set<string>();
  for (const [i, r] of rows.slice(1).entries()) {
    const name = r[0] ?? "";
    if (!name) return { ok: false, error: `Linha ${i + 2}: falta o nome.` };
    const key = name.toLocaleLowerCase("pt-BR");
    if (seen.has(key)) return { ok: false, error: `Linha ${i + 2}: "${name}" aparece duas vezes.` };
    seen.add(key);
    const ratings: (Rating | null)[] = [];
    for (let j = 0; j < semesters.length; j++) {
      const c = (r[j + 1] ?? "").toLowerCase();
      if (EMPTY.has(c)) { ratings.push(null); continue; }
      const n = Number(c);
      if (!Number.isInteger(n) || n < 1 || n > 6) return { ok: false, error: `Linha ${i + 2}, ${semesters[j]}: "${r[j + 1]}" não é rating de 1 a 6.` };
      ratings.push(n as Rating);
    }
    partners.push({ name: name.slice(0, 120), ratings });
  }
  return { ok: true, value: { semesters, partners }, warnings: [] };
}

/** Composição acionária. Cabeçalho: rótulo e uma coluna por posição (ex.: Posição anterior, Desenho de dez/2026). */
export function parseCapitalTable(text: string): Parsed<CapitalTable> {
  const rows = splitTable(text);
  if (rows.length < 2) return { ok: false, error: "Cole o cabeçalho com as posições e pelo menos uma linha." };
  if (rows.length - 1 > MAX_ROWS) return { ok: false, error: `No máximo ${MAX_ROWS} linhas.` };
  const columns = rows[0].slice(1).filter((c) => c !== "").map((c) => c.slice(0, 60));
  if (!columns.length) return { ok: false, error: "O cabeçalho não tem colunas de posição." };
  const out: CapitalTable["rows"] = [];
  for (const [i, r] of rows.slice(1).entries()) {
    const holder = r[0] ?? "";
    if (!holder) return { ok: false, error: `Linha ${i + 2}: falta o acionista.` };
    if (/^total$/i.test(holder)) continue; // o total é recalculado
    const values: (number | null)[] = [];
    for (let j = 0; j < columns.length; j++) {
      const raw = r[j + 1] ?? "";
      const v = parsePercent(raw);
      if (v === undefined) return { ok: false, error: `Linha ${i + 2}, ${columns[j]}: "${raw}" não é percentual.` };
      values.push(v);
    }
    out.push({ holder: holder.slice(0, 160), values });
  }
  const warnings = columns.flatMap((c, j) => {
    const t = capitalTotal(out, j);
    return Math.abs(t - 100) > 0.005 ? [`${c} soma ${t.toFixed(2).replace(".", ",")}%, não 100%.`] : [];
  });
  return { ok: true, value: { columns, rows: out }, warnings };
}

/** "69,89%", "0,01% cada", "1.01" → número; vazio ou traço → null; outra coisa → undefined. */
export function parsePercent(raw: string): number | null | undefined {
  const c = raw.trim().toLowerCase().replace(/\s*cada$/, "");
  if (EMPTY.has(c)) return null;
  const m = c.replace("%", "").trim();
  if (!/^\d{1,3}([.,]\d{1,4})?$/.test(m)) return undefined;
  const n = Number(m.replace(",", "."));
  return n >= 0 && n <= 100 ? n : undefined;
}

export const capitalTotal = (rows: CapitalTable["rows"], col: number) =>
  Math.round(rows.reduce((s, r) => s + (r.values[col] ?? 0), 0) * 100) / 100;

/* ---------- Leitura do histórico ---------- */

export const semesterKey = (s: string) => { const m = SEMESTER.exec(s); return m ? Number(m[2]) * 10 + Number(m[1]) : 0; };

export const BANDS = [
  { key: "1-2", label: "1–2 Alta performance", has: (r: Rating) => r <= 2 },
  { key: "3", label: "3 Meta proposta", has: (r: Rating) => r === 3 },
  { key: "4", label: "4 Baixa performance", has: (r: Rating) => r === 4 },
  { key: "5", label: "5 Baixa performance recorrente", has: (r: Rating) => r === 5 },
  { key: "6", label: "6 Sócio novo", has: (r: Rating) => r === 6 },
] as const;

/** Quantos sócios em cada faixa, por semestre, contados a partir da tabela de ratings. */
export function bandCounts(t: RatingTable) {
  return t.semesters.map((semester, j) => {
    const rs = t.partners.map((p) => p.ratings[j]).filter((r): r is Rating => r != null);
    return { semester, total: rs.length, bands: Object.fromEntries(BANDS.map((b) => [b.key, rs.filter(b.has).length])) as Record<string, number> };
  });
}

export type RatingFlag = { kind: "convert5" | "exit" | "growth" | "newcomer" | "late"; text: string };

/**
 * Pontos de atenção de cada sócio pelas regras do scorecard, no semestre mais recente da tabela.
 * Quem não tem registro no semestre mais recente (saiu do partnership) não recebe alerta.
 */
export function partnerFlags(ratings: (Rating | null)[], semesters: string[]): RatingFlag[] {
  const flags: RatingFlag[] = [];
  const last = semesters.length - 1;
  if (last < 0 || ratings[last] == null) return flags;
  const streak = (pred: (r: Rating) => boolean) => { let n = 0; for (let j = last; j >= 0 && ratings[j] != null && pred(ratings[j]!); j--) n++; return n; };
  let longest = 0, run = 0;
  for (let j = 0; j <= last; j++) { run = ratings[j] === 4 ? run + 1 : 0; longest = Math.max(longest, run); }
  const fours = streak((r) => r === 4);
  if (fours >= 4) flags.push({ kind: "convert5", text: `${fours} semestres seguidos em rating 4 até ${semesters[last]}: pela regra, vira rating 5.` });
  else if (longest > 4) flags.push({ kind: "late", text: `Ficou ${longest} semestres seguidos em rating 4; a regra converte em 5 no quarto.` });
  if (ratings[last] === 5) flags.push({ kind: "exit", text: `Rating 5 em ${semesters[last]}: início do processo de redução e saída.` });
  const high = streak((r) => r <= 2);
  if (high >= 2) flags.push({ kind: "growth", text: `${high} semestres seguidos em rating 1 ou 2: elegível à análise de aumento de participação.` });
  const news = streak((r) => r === 6);
  if (news >= 2) flags.push({ kind: "newcomer", text: `${news} semestres seguidos em rating 6: a janela de avaliação inicial é de 6 meses.` });
  return flags;
}

/** Faixa 3 deve concentrar cerca de 60% dos sócios avaliados (sem contar o rating 6). */
export function share3(t: RatingTable, j: number) {
  const rs = t.partners.map((p) => p.ratings[j]).filter((r): r is Rating => r != null && r !== 6);
  return rs.length ? rs.filter((r) => r === 3).length / rs.length : null;
}

/** Leitura segura do que está no banco. */
export function normalizePartnership(raw: unknown): PartnershipData {
  const r = (raw && typeof raw === "object" ? raw : {}) as PartnershipData;
  const out: PartnershipData = {};
  if (r.ratings && Array.isArray(r.ratings.semesters) && Array.isArray(r.ratings.partners)) out.ratings = r.ratings;
  if (r.capital && Array.isArray(r.capital.columns) && Array.isArray(r.capital.rows)) out.capital = r.capital;
  return out;
}
