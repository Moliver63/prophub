/**
 * "Falta fazer" do Master: o que precisa ser preenchido ou decidido para o câmbio operar. Regras puras.
 * Item novo: acrescente o fato em PendingFacts, a linha em buildPending e o teste.
 */
import { FX_PURPOSES } from "./products";

const norm = (s: unknown) => String(s ?? "").trim().toLowerCase();
export interface PendingItem { key: string; title: string; detail: string; link: string; action: string; blocks: boolean }
export interface PendingFacts {
  taxRequired: boolean; rates: { purpose: string; direction: string }[];
  requests: { protocol: string; purpose?: string | null; direction?: string | null }[];
  activeInstitutions: number;
  approvalRequired: boolean; clientsWithoutApproval: number;
  instructionsToConfirm: number; provisionalReferences: number; customsOverdue: number; closingsWithoutCommissionRule: number;
}

/** Finalidade do formulário sem regra ativa em nenhum sentido (nem toda finalidade usa envio e recebimento). */
export function missingPurposes(rates: PendingFacts["rates"]): string[] {
  const has = new Set(rates.map((r) => norm(r.purpose)));
  return FX_PURPOSES.filter((p) => !has.has(norm(p)));
}
/** Pedidos de cotação abertos que a trava do IOF/IR segura: sem regra para a finalidade no sentido do pedido. */
export function stuckRequests(f: Pick<PendingFacts, "rates" | "requests">) {
  const has = new Set(f.rates.map((r) => `${norm(r.purpose)}|${r.direction}`));
  return f.requests.filter((q) => !has.has(`${norm(q.purpose)}|${q.direction}`));
}

const n = (c: number, one: string, many: string) => `${c} ${c === 1 ? one : many}`;

export function buildPending(f: PendingFacts): PendingItem[] {
  const out: PendingItem[] = [];
  const add = (key: string, blocks: boolean, title: string, detail: string, link: string, action: string) => out.push({ key, title, detail, link, action, blocks });
  const miss = missingPurposes(f.rates), stuck = stuckRequests(f);
  if (f.taxRequired && (miss.length || stuck.length))
    add("aliquotas", true, "Cadastrar as alíquotas de IOF e IR",
      `${miss.length ? `Sem alíquota: ${miss.join(", ")}. ` : ""}${stuck.length ? `${n(stuck.length, "pedido de cotação espera", "pedidos de cotação esperam")} por isso. ` : ""}Sem a alíquota da finalidade, a proposta não sai e o fechamento fica bloqueado. Confira os valores com o responsável fiscal.`, "/admin/aliquotas", "Cadastrar alíquotas");
  if (!f.activeInstitutions) add("instituicoes", true, "Ativar uma instituição de câmbio", "Nenhuma instituição está ativa. Sem isso, a equipe não consegue escolher a origem da cotação.", "/admin/parceiros", "Abrir instituições");
  if (f.approvalRequired && f.clientsWithoutApproval) add("cadastro_banco", true, "Registrar o cadastro do cliente no banco", `${n(f.clientsWithoutApproval, "cliente com pedido ou operação aberta ainda não tem", "clientes com pedido ou operação aberta ainda não têm")} cadastro aprovado em nenhuma instituição. O fechamento fica bloqueado.`, "/admin/cambio", "Abrir pedidos");
  if (f.instructionsToConfirm) add("instrucoes", true, "Confirmar instruções bancárias", `${n(f.instructionsToConfirm, "instrução espera", "instruções esperam")} a confirmação de um Master diferente de quem registrou.`, "/admin/cambio", "Abrir pedidos");
  if (f.provisionalReferences) add("referencia_banco", false, "Informar o número da contratação no banco", `${n(f.provisionalReferences, "operação fechada está", "operações fechadas estão")} com referência provisória.`, "/admin/cambio", "Abrir operações");
  if (f.customsOverdue) add("aduaneiro", false, "Resolver DI, DUIMP ou DU-E vencida", `${n(f.customsOverdue, "pendência passou", "pendências passaram")} do prazo.`, "/admin/cambio", "Ver pendências");
  if (f.closingsWithoutCommissionRule) add("comissao", false, "Cadastrar a regra de comissão", `${n(f.closingsWithoutCommissionRule, "fechamento ficou", "fechamentos ficaram")} sem comissão por falta de regra.`, "/admin/aliquotas", "Cadastrar regra");
  return out;
}

export interface ReminderState { lastSentAt?: string; keys?: string[] }
const DAY = 86_400_000;
/** E-mail: na primeira vez; quando surge um item novo (no máximo um por dia); e a cada 7 dias enquanto algo faltar. */
export function reminderDue(keys: string[], last: ReminderState, now = new Date()): boolean {
  if (!keys.length) return false;
  const t = last.lastSentAt ? new Date(last.lastSentAt).getTime() : NaN;
  if (!Number.isFinite(t)) return true;
  const age = now.getTime() - t;
  return age >= 7 * DAY || (age >= DAY && keys.some((k) => !(last.keys ?? []).includes(k)));
}
