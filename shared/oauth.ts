import { brand } from "./brand";
/** Decisão pura do login com Google. Sem I/O: quem chama busca os dados e executa o resultado. */
export type GoogleProfile = { sub: string; email: string; emailVerified: boolean; name: string };
export type Known = { id: number; active: boolean };

export type Outcome =
  | { kind: "erro"; code: "email_nao_verificado" | "conta_inativa" | "vinculo_outra_conta" | "google_ja_vinculado" }
  | { kind: "entrar"; userId: number }
  | { kind: "vincular_logado"; userId: number }
  | { kind: "confirmar_vinculo"; userId: number }
  | { kind: "primeiro_acesso" };

/**
 * identityOwner: usuário que já tem este Google (subject) vinculado.
 * sessionUser: usuário logado que iniciou a ação "vincular".
 * emailOwner: usuário com o mesmo e-mail do Google, sem vínculo ainda.
 * hasGoogleAlready: o usuário-alvo já tem outro Google vinculado.
 */
export function decideGoogle(i: { profile: GoogleProfile; intent: "login" | "link"; identityOwner?: Known | null; sessionUser?: Known | null; emailOwner?: Known | null; sessionHasGoogle?: boolean }): Outcome {
  if (!i.profile.emailVerified) return { kind: "erro", code: "email_nao_verificado" };
  if (i.identityOwner) {
    if (i.intent === "link" && i.sessionUser && i.sessionUser.id !== i.identityOwner.id) return { kind: "erro", code: "vinculo_outra_conta" };
    if (!i.identityOwner.active) return { kind: "erro", code: "conta_inativa" };
    return { kind: "entrar", userId: i.identityOwner.id };
  }
  if (i.intent === "link") {
    if (!i.sessionUser) return { kind: "erro", code: "conta_inativa" };
    if (i.sessionHasGoogle) return { kind: "erro", code: "google_ja_vinculado" };
    return { kind: "vincular_logado", userId: i.sessionUser.id };
  }
  if (i.emailOwner) {
    if (!i.emailOwner.active) return { kind: "erro", code: "conta_inativa" };
    return { kind: "confirmar_vinculo", userId: i.emailOwner.id };
  }
  return { kind: "primeiro_acesso" };
}

export const GOOGLE_ERRORS: Record<string, string> = {
  email_nao_verificado: "O Google não confirmou este e-mail. Use outra conta Google ou entre com e-mail e senha.",
  conta_inativa: `Esta conta está desativada. Fale com a equipe ${brand.short}.`,
  vinculo_outra_conta: "Este Google já está vinculado a outra conta do Hub.",
  google_ja_vinculado: "Sua conta já tem um Google vinculado. Desvincule antes de trocar.",
  cancelado: "O login com Google foi cancelado.",
  sessao_expirada: "O login expirou. Tente de novo.",
  falha: "Não foi possível entrar com o Google agora. Tente de novo ou use e-mail e senha.",
  nao_configurado: "O login com Google ainda não está ativo neste ambiente.",
};
