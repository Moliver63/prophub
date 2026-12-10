/** Recuperação de senha e troca de e-mail pelo Master. Regras puras, sem I/O. */

/** Link pedido pela própria pessoa em "Esqueci minha senha". */
export const RESET_MINUTES_SELF = 60;
/** Link gerado pelo Master em Equipe e acessos (a pessoa pode demorar a receber pelo canal combinado). */
export const RESET_HOURS_ADMIN = 24;

export type ResetState = "valido" | "usado" | "expirado";
export const resetState = (r: { usedAt?: string | Date | null; expiresAt: string | Date }, now = new Date()): ResetState =>
  r.usedAt ? "usado" : new Date(r.expiresAt) <= now ? "expirado" : "valido";

export const RESET_REASON: Record<Exclude<ResetState, "valido">, string> = {
  usado: "Este link já foi usado. Se precisar, peça um novo.",
  expirado: "Este link expirou. Peça um novo em Esqueci minha senha.",
};

/** Mesma resposta exista ou não a conta, para não revelar quem tem cadastro. */
export const RESET_REQUEST_MESSAGE = "Se existir uma conta com esse e-mail ou usuário, enviamos um link para criar uma nova senha. Confira também a caixa de spam.";

/** Mostra só o começo do e-mail na tela de redefinição: confirma a conta sem expor o endereço inteiro a quem tem o link. */
export function maskEmail(email: string): string {
  const [user, domain] = email.split("@");
  if (!domain || !user) return email;
  const keep = user.length <= 2 ? user.slice(0, 1) : user.slice(0, 2);
  return `${keep}${"*".repeat(Math.max(1, user.length - keep.length))}@${domain}`;
}

/** Master troca o e-mail de login de outra pessoa (ou o próprio). Cliente fica de fora: as demandas dele são ligadas ao e-mail de contato. */
export function canAdminChangeEmail(target: { role: string; email: string }, newEmail: string): string | null {
  if (target.role === "cliente") return "E-mail de cliente não muda por aqui: as demandas dele são ligadas ao e-mail de contato.";
  if (newEmail.trim().toLowerCase() === target.email.toLowerCase()) return "Esse já é o e-mail de login da pessoa.";
  return null;
}
