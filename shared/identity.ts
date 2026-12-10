/**
 * Regras de identidade por e-mail. Um e-mail só serve para ligar a conta a demandas,
 * clientes do hub ou consultas depois que o dono provou que tem acesso a ele.
 */

export type EmailOwner = { email: string; emailVerifiedAt?: Date | string | null };

/** E-mail que pode ser usado para vincular registros, ou null enquanto não confirmado. */
export function linkableEmail(u: EmailOwner): string | null {
  return u.emailVerifiedAt ? u.email.trim().toLowerCase() : null;
}

export type TokenPurpose = "verify" | "reset";

/** Validade dos links enviados por e-mail. */
export const TOKEN_TTL_MS: Record<TokenPurpose, number> = {
  verify: 48 * 3600 * 1000,
  reset: 60 * 60 * 1000,
};

/** Intervalo mínimo entre dois envios do mesmo tipo de link para a mesma conta. */
export const RESEND_GAP_MS = 60 * 1000;

export type TokenRow = { purpose: string; email: string; expiresAt: Date; usedAt?: Date | null };
export type TokenState = "ok" | "usado" | "expirado" | "outro_proposito" | "outro_email";

export function tokenState(t: TokenRow, purpose: TokenPurpose, currentEmail: string, now = new Date()): TokenState {
  if (t.purpose !== purpose) return "outro_proposito";
  if (t.usedAt) return "usado";
  if (t.expiresAt.getTime() <= now.getTime()) return "expirado";
  if (t.email.toLowerCase() !== currentEmail.toLowerCase()) return "outro_email";
  return "ok";
}

export const TOKEN_MESSAGE: Record<Exclude<TokenState, "ok">, string> = {
  usado: "Este link já foi usado. Peça um novo se precisar.",
  expirado: "Este link expirou. Peça um novo.",
  outro_proposito: "Link inválido.",
  outro_email: "O e-mail da conta mudou depois do envio deste link. Peça um novo.",
};

/** Resultado honesto de um envio de e-mail, para a tela não afirmar o que não aconteceu. */
export type MailStatus = "enviado" | "nao_configurado" | "falhou";
export function mailStatus(r: { ok: boolean; dev?: boolean }): MailStatus {
  if (r.dev) return "nao_configurado";
  return r.ok ? "enviado" : "falhou";
}
