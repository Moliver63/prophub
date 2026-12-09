/** Regras de apresentação do CRM de gestão, portadas do CRM de origem. Puras e testadas. */
export const norm = (v: unknown) => String(v ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();
export const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v);

export const PIPE_STAGES = ["Pré-cadastro", "Em análise", "Aprovado", "Formalização", "Finalizado", "Encerrado / declinado"] as const;
export type PipeStage = (typeof PIPE_STAGES)[number];

/** Etapa do workflow a partir do texto livre da planilha (estágio e detalhes). */
export function pipeWorkflowStage(row: { stage?: unknown; details?: unknown; workflowStage?: unknown }): PipeStage {
  if ((PIPE_STAGES as readonly string[]).includes(row.workflowStage as string)) return row.workflowStage as PipeStage;
  const stage = norm(row.stage).replace(/^\d+ /, "");
  const detail = norm(row.details);
  const closed = /^(ENCERRAD[OA]|CANCELAD[OA]|DECLINAD[OA]|PERDID[OA])\b/;
  const done = /^(FECHAD[OA]|LIQUIDAD[OA]|CONCLUID[OA]|FINALIZAD[OA])\b/;
  if (closed.test(stage)) return "Encerrado / declinado";
  if (done.test(stage)) return "Finalizado";
  if (/^(FORMALIZACAO|CONTRATO|INTERESSE FORMALIZADO)\b/.test(stage)) return "Formalização";
  if (/^APROVAD[OA]\b/.test(stage)) return "Aprovado";
  if (/^(NOVO|NOVA|PRE CADASTRO|REDE)$/.test(stage)) return "Pré-cadastro";
  if (closed.test(detail)) return "Encerrado / declinado";
  if (done.test(detail)) return "Finalizado";
  return stage || detail ? "Em análise" : "Pré-cadastro";
}
export const pipePhase = (row: Parameters<typeof pipeWorkflowStage>[0]) => {
  const s = pipeWorkflowStage(row);
  return s === "Finalizado" ? "Fechado" : s === "Encerrado / declinado" ? s : "Aberto / a conferir";
};
export const pipeMatchesStatus = (row: Parameters<typeof pipeWorkflowStage>[0], status: string) => {
  const phase = pipePhase(row);
  if (status === "done") return phase === "Fechado";
  if (status === "closed") return phase === "Encerrado / declinado";
  return status === "all" || phase === "Aberto / a conferir";
};

/** Rating do sócio no scorecard: 4 abaixo de 80%, 3 até 100%, 1 se passou de 100% e as demais áreas também, senão 2. */
export function scorecardRating(score: unknown, otherAreas: unknown): 1 | 2 | 3 | 4 | null {
  if (typeof score !== "number" || !Number.isFinite(score)) return null;
  if (score < 0.8) return 4;
  if (score <= 1) return 3;
  return typeof otherAreas === "number" && otherAreas >= 1 ? 1 : 2;
}

export type GoalYear = { target: number | null; actual: number | null; period?: string; refs?: string[] };
export type GoalArea = { area: string; block: string; years: Record<string, GoalYear> };
/** Atingimento só existe com resultado informado e meta maior que zero. */
export function goalRows(areas: GoalArea[], year: string) {
  return areas.filter((a) => a.years?.[year]).map(({ area, block, years }) => {
    const e = years[year];
    const ok = typeof e.target === "number" && e.target > 0 && typeof e.actual === "number" && Number.isFinite(e.actual);
    return { area, block, ...e, attainment: ok ? e.actual! / e.target! : null, difference: ok ? e.actual! - e.target! : null };
  });
}
export function goalTotals(rows: ReturnType<typeof goalRows>) {
  const target = rows.reduce((s, r) => s + (typeof r.target === "number" ? r.target : 0), 0);
  const actual = rows.reduce((s, r) => s + (typeof r.actual === "number" ? r.actual : 0), 0);
  return { target, actual, attainment: target > 0 ? actual / target : null, difference: actual - target };
}

/** Série mensal: competências de "AAAA-MM" para rótulo "mmm/aa". */
export const monthLabel = (m: string) => { const [y, mo] = m.split("-"); return ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"][Number(mo) - 1] + "/" + y.slice(2); };
export const FINANCE_METRICS = ["Faturamento líquido", "Fluxo de caixa", "Saldo em conta", "Aplicações"] as const;
/** Soma por métrica; "Faturamento líquido" não conta a Holding (ela consolida as demais). */
export function financeAggregate(rows: [string, (number | null)[]][], index: number) {
  const v = rows.filter(([e]) => index !== 0 || e !== "Holding").map(([, r]) => r[index]).filter((x): x is number => typeof x === "number" && Number.isFinite(x));
  return v.length ? v.reduce((s, x) => s + x, 0) : null;
}
