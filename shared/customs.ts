/**
 * Controle interno de DI, DUIMP e DU-E (manual operacional de câmbio v001, item 10).
 * Documento aduaneiro, pendência documental e vínculo N:N com saldo. Lançamento manual do número:
 * sem integração com o Portal Único. Regra pura, sem I/O.
 *
 * O manual não afirma vinculação automática no Siscomex (dispensada pelo BCB em 2011): é controle
 * interno, conforme a exigência de cada banco. A liquidação não encerra a pendência documental.
 */

export const DOC_TYPES = ["DI", "DUIMP", "DUE"] as const;
export type CustomsDocType = (typeof DOC_TYPES)[number];
export const DOC_TYPE_LABEL: Record<CustomsDocType, string> = { DI: "DI", DUIMP: "DUIMP", DUE: "DU-E" };

/** Estados de pendência do manual (10.3). */
export const PENDENCY_STATUS = [
  "nao_aplicavel", "a_emitir", "a_receber", "recebido_em_validacao", "divergente", "a_enviar_banco",
  "enviado_aguardando_retorno", "aceito_pelo_banco", "retificacao", "dispensado_com_evidencia",
] as const;
export type PendencyStatus = (typeof PENDENCY_STATUS)[number];
export const PENDENCY_LABEL: Record<PendencyStatus | "vencido", string> = {
  nao_aplicavel: "Não aplicável", a_emitir: "A emitir", a_receber: "A receber", recebido_em_validacao: "Recebido, em validação",
  divergente: "Divergente", a_enviar_banco: "A enviar ao banco", enviado_aguardando_retorno: "Enviado, aguardando retorno",
  aceito_pelo_banco: "Entrega confirmada pelo banco", retificacao: "Em retificação", dispensado_com_evidencia: "Dispensado com evidência",
  vencido: "Vencido",
};
/** Estados que encerram a pendência. */
export const PENDENCY_CLOSED: readonly PendencyStatus[] = ["aceito_pelo_banco", "dispensado_com_evidencia", "nao_aplicavel"];
/** Para baixar a pendência é preciso evidência (protocolo do banco ou documento da dispensa). */
export const NEEDS_EVIDENCE: readonly PendencyStatus[] = ["aceito_pelo_banco", "dispensado_com_evidencia", "nao_aplicavel"];
export const CRITICALITY = ["baixa", "media", "alta"] as const;
export const CRITICALITY_LABEL: Record<(typeof CRITICALITY)[number], string> = { baixa: "Baixa", media: "Média", alta: "Alta" };

/** Dias até o vencimento: negativo = vencido. Sem prazo, null. */
export function daysToDue(due: string | null | undefined, today = new Date()): number | null {
  if (!due) return null;
  const d = Date.parse(due.slice(0, 10) + "T00:00:00Z"); if (!Number.isFinite(d)) return null;
  const t = Date.parse(today.toISOString().slice(0, 10) + "T00:00:00Z");
  return Math.round((d - t) / 86_400_000);
}

/** Estado exibido: aberto e com prazo passado vira "vencido" (sem gravar; o estado de trabalho fica). */
export function shownStatus(p: { status: string; dueDate?: string | null }, today = new Date()): PendencyStatus | "vencido" {
  const st = p.status as PendencyStatus;
  if (PENDENCY_CLOSED.includes(st)) return st;
  const d = daysToDue(p.dueDate ?? null, today);
  return d != null && d < 0 ? "vencido" : st;
}

/** Faixa de urgência para destaque na tela: vencido, até 7 dias, em dia, sem prazo, encerrado. */
export function urgency(p: { status: string; dueDate?: string | null }, today = new Date()): "encerrada" | "vencida" | "proxima" | "em_dia" | "sem_prazo" {
  if (PENDENCY_CLOSED.includes(p.status as PendencyStatus)) return "encerrada";
  const d = daysToDue(p.dueDate ?? null, today);
  if (d == null) return "sem_prazo";
  if (d < 0) return "vencida";
  return d <= 7 ? "proxima" : "em_dia";
}

/**
 * Pendência esperada a partir da natureza do câmbio (comércio exterior de bens, códigos 12xxx).
 * Importação (remessa): DI ou DUIMP; antecipado = a emitir, posterior = a receber.
 * Exportação (ingresso): DU-E; antecipado = a emitir, posterior = a receber. Outros códigos: sem pendência automática.
 */
export function expectedPendency(natureCode: string | null | undefined, direction: string): { expected: "DI_DUIMP" | "DUE"; status: PendencyStatus; reason: string } | null {
  const c = String(natureCode ?? "").trim();
  if (!/^12\d{3}$/.test(c)) return null;
  const advance = ["12407", "12414", "12421", "12108", "12115"].includes(c);
  if (direction === "saida") return { expected: "DI_DUIMP", status: advance ? "a_emitir" : "a_receber", reason: advance ? "Importação com pagamento antecipado: a declaração ainda vai existir." : "Importação: confirmar a declaração com o cliente ou o despachante." };
  if (direction === "entrada") return { expected: "DUE", status: advance ? "a_emitir" : "a_receber", reason: advance ? "Exportação com recebimento antecipado: DU-E e averbação ainda virão." : "Exportação: coletar DU-E, averbação, invoice e conhecimento." };
  return null;
}
export const EXPECTED_LABEL = { DI_DUIMP: "DI ou DUIMP", DUE: "DU-E" } as const;

/** Número da declaração: só letras, números e separadores comuns; tamanho razoável. Sem inventar formato oficial. */
export function docNumberError(type: string, n: string): string | null {
  if (!(DOC_TYPES as readonly string[]).includes(type)) return "Tipo de documento: DI, DUIMP ou DU-E.";
  const t = n.trim();
  if (t.length < 5 || t.length > 40) return "Informe o número da declaração como consta no documento.";
  if (!/^[A-Za-z0-9./-]+$/.test(t)) return "O número só aceita letras, números, ponto, barra e hífen.";
  return null;
}
export const normalizeDocNumber = (n: string) => n.trim().toUpperCase();

/**
 * Regra de saldo do manual: valor elegível do documento − alocações ativas, na mesma moeda.
 * Alocação positiva, não passa do saldo, sem duplicidade operação + documento + parcela.
 * Em moedas diferentes, converter só com critério aprovado (nota obrigatória) e alocar na moeda do documento.
 */
export function allocationError(a: { amount: number; currency: string; installment: number; fxNote?: string | null },
  doc: { eligibleAmount: number; currency: string; status: string },
  active: { amount: number; inquiryId: number; installment: number }[], inquiryId: number, opCurrency: string): string | null {
  if (doc.status === "cancelado") return "Documento cancelado não recebe vínculo.";
  if (!(a.amount > 0)) return "O valor vinculado precisa ser maior que zero.";
  if (!Number.isInteger(a.installment) || a.installment < 1) return "A parcela começa em 1.";
  if (a.currency.toUpperCase() !== doc.currency.toUpperCase()) return `Vincule na moeda do documento (${doc.currency}).`;
  if (opCurrency.toUpperCase() !== doc.currency.toUpperCase() && !(a.fxNote ?? "").trim()) return `O câmbio é em ${opCurrency} e o documento em ${doc.currency}: registre o critério de conversão aprovado.`;
  if (active.some((x) => x.inquiryId === inquiryId && x.installment === a.installment)) return "Esta parcela desta operação já está vinculada a este documento.";
  const used = active.reduce((s, x) => s + x.amount, 0);
  const balance = Math.round((doc.eligibleAmount - used) * 100) / 100;
  if (a.amount > balance + 0.004) return `O valor passa do saldo do documento (${doc.currency} ${balance.toFixed(2)} disponíveis).`;
  return null;
}

export function balanceOf(eligible: number, active: { amount: number }[]) {
  return Math.round((eligible - active.reduce((s, x) => s + x.amount, 0)) * 100) / 100;
}

/** Baixa de pendência exige evidência; os demais estados aceitam observação livre. */
export function pendencyChangeError(to: string, evidence: string | null | undefined): string | null {
  if (!(PENDENCY_STATUS as readonly string[]).includes(to)) return "Estado de pendência inválido.";
  if (NEEDS_EVIDENCE.includes(to as PendencyStatus) && (evidence ?? "").trim().length < 5)
    return "Para baixar a pendência, registre a evidência (protocolo e aceite do banco, ou o documento da dispensa).";
  return null;
}
