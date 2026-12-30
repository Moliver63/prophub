import { brand } from "./brand";
/**
 * Perfis do Hub. A chave interna "analista" continua no banco e no código (contas, convites e auditoria antigos
 * seguem valendo sem migração); na tela ela se chama Assistente desde 23/12/2026.
 * Sócio copia as permissões do Assistente e Correspondente copia as do Assessor (pedido de 23/12/2026).
 */
export const STAFF_ROLES = ["master", "socio", "analista", "assessor", "correspondente"] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];
/** Entram no painel da equipe (/admin). */
export const TEAM_ROLES = ["master", "socio", "analista"] as const;
/** Atendem só a própria carteira no hub, sem painel da equipe. */
export const PORTFOLIO_ROLES = ["assessor", "correspondente"] as const;
/** Podem receber a liberação de importar a Base CRM (o Master sempre pode). */
export const IMPORT_ROLES = ["analista", "socio"] as const;
export const isTeamRole = (role: string | null | undefined) => !!role && (TEAM_ROLES as readonly string[]).includes(role);
export const isPortfolioRole = (role: string | null | undefined) => !!role && (PORTFOLIO_ROLES as readonly string[]).includes(role);
export const isStaffRole = (role: string | null | undefined) => !!role && (STAFF_ROLES as readonly string[]).includes(role);
export const isImportRole = (role: string | null | undefined) => !!role && (IMPORT_ROLES as readonly string[]).includes(role);
export const ROLE_LABEL: Record<string, string> = { master: "Master (administrador)", socio: "Sócio", analista: "Assistente", assessor: "Assessor", correspondente: "Correspondente", indicador: "Indicador", cliente: "Cliente" };
/** Nome curto, para crachás e listas. */
export const ROLE_SHORT: Record<string, string> = { ...ROLE_LABEL, master: "Master" };
export const ROLE_HELP: Record<StaffRole, string> = {
  master: "Acesso total: equipe, integrações, parceiros, comissões e configurações.",
  socio: "Mesmo acesso do Assistente: opera o painel. Não gerencia equipe nem integrações.",
  analista: "Opera demandas, documentos, câmbio e fechamentos. Não gerencia equipe nem integrações.",
  assessor: "Atende apenas os clientes da própria carteira no hub. Não acessa o painel da equipe.",
  correspondente: "Mesmo acesso do Assessor: atende apenas a própria carteira no hub. Não acessa o painel da equipe.",
};
export const INVITE_DAYS = 7;
export type InviteState = "pendente" | "aceito" | "expirado" | "revogado";
export const inviteState = (i: { acceptedAt?: string | Date | null; revokedAt?: string | Date | null; expiresAt: string | Date }, now = new Date()): InviteState =>
  i.acceptedAt ? "aceito" : i.revokedAt ? "revogado" : new Date(i.expiresAt) <= now ? "expirado" : "pendente";
/** Regras de mudança de perfil: nunca a si mesmo; indicador e cliente não viram equipe por aqui. */
export function canChangeRole(actorId: number, target: { id: number; role: string }, to: string): string | null {
  if (actorId === target.id) return "Você não pode alterar o próprio perfil.";
  if (!(STAFF_ROLES as readonly string[]).includes(to)) return "Perfil inválido.";
  if (target.role === "indicador") return "Indicadores têm cadastro e contrato próprios. Não é possível mudar o perfil por aqui.";
  if (target.role === to) return "A pessoa já tem esse perfil.";
  return null;
}

/** Importar dados na Base CRM: Master sempre; Assistente ou Sócio só com a liberação do Master e conta ativa. */
export const canImportCrm = (u: { role: string; canImport?: boolean | null; active?: boolean | null }) =>
  u.role === "master" || (isImportRole(u.role) && !!u.canImport && u.active !== false);

/** Perfis que o Master pode escolher ao aprovar um cadastro. Master nunca sai de uma aprovação: só por convite ou por Mudar perfil. */
export const APPROVAL_ROLES = ["cliente", "assessor", "correspondente", "analista", "socio"] as const;
export type ApprovalRole = (typeof APPROVAL_ROLES)[number];
export const REJECT_REASON_MAX = 300;
export const PASSWORD_MIN = 10;

export type AccountState = "aguardando" | "ativo" | "recusado" | "desativado";
/** Situação de uma conta para a tela de Equipe e acessos e para o login. Recusado = desativado na recusa; desativado = desativado depois de ter acesso. */
export function accountState(u: { role: string; active: boolean; approved: boolean; rejectedAt?: string | Date | null }): AccountState {
  if (!u.active) return u.rejectedAt ? "recusado" : "desativado";
  if (u.role === "cliente" && !u.approved) return "aguardando";
  return "ativo";
}
/** Mensagem do login para conta inativa. Só é mostrada depois que a senha confere, então não revela contas a quem não é dono. */
export function inactiveLoginMessage(u: { rejectedAt?: string | Date | null; rejectReason?: string | null }): string {
  if (u.rejectedAt) return `Seu cadastro não foi aprovado.${u.rejectReason ? ` Motivo informado: ${u.rejectReason}.` : ""} Se acha que houve engano, fale com a equipe ${brand.short}.`;
  return `Esta conta está desativada. Fale com a equipe ${brand.short}.`;
}
/** Só cadastro de cliente que ainda aguarda decisão pode ser aprovado ou recusado. */
export function canDecide(u: { role: string; active: boolean; approved: boolean }): string | null {
  if (u.role !== "cliente") return "Só cadastros de cliente passam por aprovação.";
  if (u.approved) return "Esse cadastro já está aprovado.";
  if (!u.active) return "Esse cadastro está desativado. Reconsidere a recusa antes de decidir.";
  return null;
}
/** Reconsiderar vale só para cadastro recusado que nunca foi aprovado. */
export function canReconsider(u: { role: string; active: boolean; approved: boolean; rejectedAt?: string | Date | null }): string | null {
  if (u.role !== "cliente" || u.approved || u.active || !u.rejectedAt) return "Só um cadastro recusado e ainda não aprovado pode ser reconsiderado.";
  return null;
}
