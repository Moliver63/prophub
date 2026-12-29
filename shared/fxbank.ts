/**
 * Aprovação do cliente por instituição (Gate 1) e instruções bancárias de câmbio.
 * Manual operacional de câmbio v001, itens 3.5 e 4. Regra pura, sem I/O.
 * Nenhum banco, limite ou prazo vem do código: o Master preenche por cliente e instituição.
 */

export const BANK_APPROVAL_STATUS = ["aguardando_documentos", "em_analise_banco", "pendencia_cadastral", "aprovado", "recusado"] as const;
export type BankApprovalStatus = (typeof BANK_APPROVAL_STATUS)[number];
export const BANK_APPROVAL_LABEL: Record<BankApprovalStatus, string> = {
  aguardando_documentos: "Aguardando documentos", em_analise_banco: "Em análise no banco", pendencia_cadastral: "Pendência cadastral", aprovado: "Aprovado", recusado: "Recusado",
};

/** Regras do fechamento, na mão do Master. A do IOF/IR nasce ligada (manual, cenário 11); as outras, desligadas até os cadastros estarem preenchidos. */
export interface FxRules { requireBankApproval: boolean; requireConfirmedInstruction: boolean; requireTaxRule: boolean }
export const FX_RULES_DEFAULT: FxRules = { requireBankApproval: false, requireConfirmedInstruction: false, requireTaxRule: true };
export const normalizeRules = (v: unknown): FxRules => {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  return { requireBankApproval: o.requireBankApproval === true, requireConfirmedInstruction: o.requireConfirmedInstruction === true, requireTaxRule: o.requireTaxRule !== false };
};

/**
 * Trava fiscal (manual, cenário 11): sem alíquota ativa para a finalidade e o sentido, ou com IOF/IR diferente da tabela, não segue.
 * A folga de 0,005 ponto cobre o arredondamento da proposta vinda da API, que informa o IOF em reais.
 */
export function taxRuleError(rule: { iofPct: number; irPct: number } | null, used: { iofPct: number; irPct: number }, purpose?: string | null): string | null {
  const name = (purpose ?? "").trim();
  if (!rule) return name ? `Não há IOF/IR cadastrado e ativo para a finalidade "${name}" neste sentido. O Master cadastra em Alíquotas e comissões.` : "A operação não tem finalidade informada: sem ela não há regra de IOF/IR.";
  if (Math.abs(rule.iofPct - used.iofPct) > 0.005 || rule.irPct !== used.irPct) {
    const f = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
    return `A proposta usa IOF ${f(used.iofPct)}% e IR ${used.irPct}%, mas a tabela da finalidade "${name}" traz IOF ${f(rule.iofPct)}% e IR ${rule.irPct}%. Envie uma nova proposta com a alíquota da tabela.`;
  }
  return null;
}

export interface BankApprovalLike {
  status: string;
  validUntil?: string | Date | null;
  limitAmount?: number | string | null;
  limitCurrency?: string | null;
  representative?: string | null;
}

const dayBR = (d: Date) => d.toLocaleDateString("pt-BR", { timeZone: "UTC" });

/**
 * Gate 1: aprovação vigente na instituição, representante autorizado e operação dentro do limite.
 * Limite em outra moeda não é convertido aqui (o banco define a equivalência): não bloqueia, só a mesma moeda.
 */
export function gate1Error(a: BankApprovalLike | null | undefined, op: { amountForeign: number; currency: string }, now = new Date()): string | null {
  if (!a) return "O cliente não tem cadastro aprovado nesta instituição. Registre a aprovação do banco antes do fechamento.";
  if (a.status !== "aprovado") return `O cadastro do cliente nesta instituição está "${BANK_APPROVAL_LABEL[a.status as BankApprovalStatus] ?? a.status}". O fechamento exige o cadastro aprovado.`;
  if (a.validUntil) {
    const until = new Date(a.validUntil);
    if (Number.isFinite(until.getTime()) && until.getTime() < new Date(now.toISOString().slice(0, 10) + "T00:00:00Z").getTime()) return `A aprovação do cliente nesta instituição venceu em ${dayBR(until)}. Atualize com o banco.`;
  }
  if (!(a.representative ?? "").trim()) return "Registre o representante autorizado do cliente nesta instituição.";
  const limit = a.limitAmount == null || a.limitAmount === "" ? null : Number(a.limitAmount);
  if (limit != null && limit > 0 && (a.limitCurrency ?? "").toUpperCase() === op.currency.toUpperCase() && op.amountForeign > limit)
    return `A operação (${op.currency} ${op.amountForeign}) passa do limite aprovado pelo banco (${op.currency} ${limit}).`;
  return null;
}

export const CHARGES = ["OUR", "SHA", "BEN"] as const;
export type Direction = "saida" | "entrada";

export interface InstructionInput {
  direction: Direction;
  /** remessa: beneficiário no exterior; ingresso: pagador no exterior */
  counterpartyName: string;
  country: string;
  bankName?: string | null;
  /** IBAN ou número da conta */
  account?: string | null;
  swift?: string | null;
  routing?: string | null;
  intermediary?: string | null;
  charges?: string | null;
  /** ingresso: instrução oficial do banco recebedor brasileiro / remessa: observação */
  details?: string | null;
}

const SWIFT_RE = /^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/;

export function instructionError(i: Partial<InstructionInput>): string | null {
  if (i.direction !== "saida" && i.direction !== "entrada") return "Informe se a instrução é de remessa ou de ingresso.";
  if ((i.counterpartyName ?? "").trim().length < 2) return i.direction === "saida" ? "Informe o beneficiário no exterior." : "Informe o pagador no exterior.";
  if ((i.country ?? "").trim().length < 2) return "Informe o país.";
  if (i.swift && !SWIFT_RE.test(i.swift.trim().toUpperCase().replace(/\s/g, ""))) return "O SWIFT/BIC tem 8 ou 11 caracteres (letras e números). Confira o código.";
  if (i.charges && !CHARGES.includes(i.charges as any)) return "Despesas: OUR, SHA ou BEN.";
  if (i.direction === "saida") {
    if ((i.bankName ?? "").trim().length < 2) return "Informe o banco de destino.";
    if ((i.account ?? "").trim().length < 4) return "Informe o IBAN ou a conta do beneficiário.";
    if (!(i.swift ?? "").trim()) return "Informe o SWIFT/BIC do banco de destino.";
  } else if ((i.details ?? "").trim().length < 5) return "Registre a instrução de recebimento emitida pelo banco brasileiro.";
  return null;
}

/** Conta mascarada para quem não é Master (manual: não replicar dados bancários em relatórios). */
export const maskAccount = (s: string | null | undefined) => {
  const t = (s ?? "").replace(/\s/g, "");
  return t.length <= 4 ? (t ? "••••" : "") : `•••• ${t.slice(-4)}`;
};

/**
 * Instrução nova ou trocada só vale depois de confirmada por canal independente, por um Master
 * que não foi quem registrou (quem origina não aprova sozinho a troca de beneficiário).
 */
export function confirmError(createdBy: string, confirmer: { email: string; role: string }, channel: string): string | null {
  if (confirmer.role !== "master") return "Só o Master confirma instruções bancárias.";
  if (createdBy.toLowerCase() === confirmer.email.toLowerCase()) return "Quem registrou a instrução não pode confirmá-la. Peça a outro Master.";
  if (channel.trim().length < 5) return "Registre o canal independente usado na confirmação (ex.: ligação para o telefone já cadastrado do cliente).";
  return null;
}
