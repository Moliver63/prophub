export const STAFF_ROLES = ["master", "analista", "assessor"] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];
export const ROLE_LABEL: Record<string, string> = { master: "Master (administrador)", analista: "Analista", assessor: "Assessor", indicador: "Indicador", cliente: "Cliente" };
export const ROLE_HELP: Record<StaffRole, string> = {
  master: "Acesso total: equipe, integrações, parceiros, comissões e configurações.",
  analista: "Opera demandas, documentos, câmbio e fechamentos. Não gerencia equipe nem integrações.",
  assessor: "Atende apenas os clientes da própria carteira no hub. Não acessa o painel da equipe.",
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

/** Importar dados na Base CRM: Master sempre; analista só com a liberação do Master e conta ativa. */
export const canImportCrm = (u: { role: string; canImport?: boolean | null; active?: boolean | null }) =>
  u.role === "master" || (u.role === "analista" && !!u.canImport && u.active !== false);
