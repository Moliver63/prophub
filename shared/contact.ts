/** Validação de contato (e-mail e WhatsApp/telefone BR), compartilhada entre navegador e servidor. */

/** Se true, WhatsApp/telefone passa a ser obrigatório no formulário de demanda. */
export const REQUIRE_PHONE = false;

const EMAIL_RE = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;
const FAKE_DOMAINS = new Set(["teste.com", "test.com", "exemplo.com", "example.com", "example.org", "email.com", "mailinator.com", "yopmail.com", "tempmail.com", "10minutemail.com", "guerrillamail.com", "trashmail.com"]);

export function normalizeEmail(v: string) { return v.trim().toLowerCase(); }

export function emailError(raw: string): string | null {
  const v = normalizeEmail(raw);
  if (!v) return "Informe um e-mail.";
  if (v.length > 160 || !EMAIL_RE.test(v) || v.includes("..")) return "Informe um e-mail válido, como nome@empresa.com.br.";
  const [local, domain] = v.split("@");
  if (local.length > 64) return "Informe um e-mail válido, como nome@empresa.com.br.";
  const tld = domain.split(".").pop() ?? "";
  if (tld.length < 2 || /^\d+$/.test(tld)) return "Informe um e-mail válido, como nome@empresa.com.br.";
  if (FAKE_DOMAINS.has(domain)) return "Use um e-mail real, que você acesse. Enviaremos o acompanhamento para ele.";
  return null;
}

/** DDDs em uso no Brasil. */
const DDD = new Set("11 12 13 14 15 16 17 18 19 21 22 24 27 28 31 32 33 34 35 37 38 41 42 43 44 45 46 47 48 49 51 53 54 55 61 62 63 64 65 66 67 68 69 71 73 74 75 77 79 81 82 83 84 85 86 87 88 89 91 92 93 94 95 96 97 98 99".split(" "));

/** Retorna os dígitos (com DDD) se for celular ou fixo brasileiro plausível; senão null. Aceita +55. */
export function normalizePhoneBR(raw: string): string | null {
  let n = raw.replace(/\D/g, "");
  if (n.startsWith("55") && (n.length === 12 || n.length === 13)) n = n.slice(2);
  if (n.length !== 10 && n.length !== 11) return null;
  if (!DDD.has(n.slice(0, 2))) return null;
  const rest = n.slice(2);
  if (/^(\d)\1+$/.test(rest)) return null;                 // 99999-9999 repetido
  if (n.length === 11) return rest[0] === "9" ? n : null;   // celular começa com 9
  return /^[2-5]/.test(rest) ? n : null;                    // fixo começa com 2 a 5
}

export function phoneError(raw: string | undefined | null, required = REQUIRE_PHONE): string | null {
  const v = (raw ?? "").trim();
  if (!v) return required ? "Informe seu WhatsApp ou telefone com DDD." : null;
  return normalizePhoneBR(v) ? null : "Informe um WhatsApp ou telefone válido, com DDD. Ex.: (51) 99999-1234.";
}
