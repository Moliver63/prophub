/** Nome de usuário: minúsculas, 3 a 32 caracteres, letras, números, ponto, hífen e sublinhado. Nunca contém @ (assim não se confunde com e-mail). */
export const normalizeUsername = (v: string) => v.trim().toLowerCase();
export function usernameError(raw: string): string | null {
  const v = normalizeUsername(raw);
  if (v.length < 3 || v.length > 32) return "O usuário deve ter de 3 a 32 caracteres.";
  if (!/^[a-z0-9][a-z0-9._-]*$/.test(v)) return "Use só letras, números, ponto, hífen e sublinhado, começando por letra ou número.";
  return null;
}
