import { brand } from "./brand";
/** Textos e regras do grupo de WhatsApp do fechamento. Só protocolo e nome: nunca valor, taxa, margem, custo ou comissão. */
export const INVITE_LINK_RE = /^https:\/\/chat\.whatsapp\.com\/[A-Za-z0-9_-]{10,60}$/;
export const isFxProduct = (p: string) => ["câmbio", "cambio"].includes(p.trim().toLowerCase());
export const groupSubject = (reference: string) => `${brand.short} · Câmbio ${reference}`.slice(0, 128);
export const groupDescription = (reference: string) => `Acompanhamento do fechamento de câmbio ${reference} com seu assessor ${brand.da} ${brand.company}.`;
export function inviteMessage(name: string, reference: string, link: string) {
  const first = name.trim().split(/\s+/)[0] ?? "";
  return `Olá${first ? `, ${first}` : ""}. Criamos um grupo para acompanhar o fechamento de câmbio ${reference}. Para entrar: ${link}`;
}
