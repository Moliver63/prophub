/**
 * Marca da instalação. Cada empresa tem a própria instalação (banco, domínio e marca), com este mesmo código.
 * A variável BRAND escolhe a pasta em brands/<id>. Sem ela, vale "proposito".
 * Marca pedida e não encontrada, ou com dado faltando, derruba a montagem e a subida: nunca cai na marca de outra empresa.
 * No navegador entra só a marca escolhida (vite.config.ts troca __BRAND__), nunca a lista das outras.
 */
import { demoBrand, readDemo } from "./branddemo";

export interface BrandData {
  id: string; company: string; short: string; hub: string; slogan: string; gender: "f" | "m"; city: string; state: string; address: string;
  entities: { name: string; cnpj: string }[]; signatories: { name: string; role: string | null }[];
  /** quem paga o indicador, na cláusula 3.3 do contrato */
  payers: string;
  website: string | null; mailFrom: string; masterEmail: string;
  /** cor do topo dos e-mails, do app instalado e da barra do navegador */
  color: string;
  /** variáveis de cor de client/src/styles.css que mudam nesta marca */
  theme: Record<string, string>;
  logo: { width: number; height: number };
  /** PDF do padrão de integração anexado ao e-mail de parceiros */
  quotePdf: { file: string; name: string } | null;
  /** tela Partnership: regras internas de sócios da Propósito */
  partnership: boolean;
  /** cartão White label em Manutenção, para demonstrar o sistema com a marca de um interessado */
  whiteLabelDemo: boolean;
  /** textos legais e contrato revisados pelo jurídico da empresa. Falso: o cadastro de indicador não aceita contrato. */
  legalReviewed: boolean;
}

const HEX = /^#[0-9a-f]{6}$/i;
/** Lista o que falta ou está errado. Vazia: pode usar. */
export function brandProblems(b: any, id: string): string[] {
  const out: string[] = [];
  if (!b || typeof b !== "object") return ["arquivo inválido"];
  if (b.id !== id) out.push(`id deve ser "${id}"`);
  for (const k of ["company", "short", "hub", "slogan", "city", "state", "address", "payers", "mailFrom", "masterEmail"]) if (typeof b[k] !== "string" || !b[k].trim()) out.push(`${k} vazio`);
  for (const k of ["company", "short", "hub", "slogan", "city", "address", "payers"]) if (/[<>"`]/.test(String(b[k] ?? ""))) out.push(`${k} com caractere não permitido`);
  if (b.gender !== "f" && b.gender !== "m") out.push('gender deve ser "f" ou "m"');
  if (!Array.isArray(b.entities) || !b.entities.length || b.entities.some((e: any) => !e?.name || !/^\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}$/.test(e?.cnpj ?? ""))) out.push("entities precisa de nome e CNPJ");
  if (!Array.isArray(b.signatories) || !b.signatories.length || b.signatories.some((s: any) => !s?.name)) out.push("signatories vazio");
  if (!HEX.test(b.color ?? "")) out.push("color deve ser #rrggbb");
  if (!b.theme || Object.entries(b.theme).some(([k, v]) => !/^--[a-z0-9-]+$/.test(k) || !HEX.test(String(v)))) out.push("theme aceita só variáveis --nome com cor #rrggbb");
  if (!(b.logo?.width > 0 && b.logo?.height > 0)) out.push("logo sem largura e altura");
  if (b.website !== null && !/^https:\/\/[^\s"<>]+$/.test(b.website ?? "")) out.push("website deve ser https ou null");
  if (b.quotePdf !== null && !(b.quotePdf?.file && b.quotePdf?.name)) out.push("quotePdf incompleto (use null se não tiver)");
  for (const k of ["partnership", "whiteLabelDemo", "legalReviewed"]) if (typeof b[k] !== "boolean") out.push(`${k} deve ser true ou false`);
  return out;
}

/** Lê do disco. Só no servidor, nos testes e na montagem. */
export function readBrand(id: string): BrandData {
  if (!/^[a-z0-9-]{2,40}$/.test(id)) throw new Error("BRAND inválida: use letras minúsculas, números e hífen.");
  const fs = (globalThis as any).process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const file = `brands/${id}/brand.json`;
  if (!fs.existsSync(file)) throw new Error(`Marca "${id}" não encontrada em ${file}.`);
  const b = JSON.parse(fs.readFileSync(file, "utf8"));
  const bad = brandProblems(b, id);
  if (bad.length) throw new Error(`Marca "${id}" incompleta: ${bad.join("; ")}.`);
  return b;
}

/** Junta os dados com as formas prontas para as frases ("da Propósito", "do Modelo"). */
export function brandWords(b: BrandData) {
  const f = b.gender === "f";
  return {
    ...b,
    site: `${b.hub} Financeiro`, SHORT: b.short.toUpperCase(), COMPANY: b.company.toUpperCase(), cityUf: `${b.city}, ${b.state}`,
    a: f ? "a" : "o", A: f ? "A" : "O", da: f ? "da" : "do", pela: f ? "pela" : "pelo", Pela: f ? "Pela" : "Pelo", crase: f ? "à" : "ao",
  };
}

declare const __BRAND__: BrandData | undefined;
const installed: BrandData = typeof __BRAND__ !== "undefined" ? __BRAND__ : readBrand(process.env.BRAND || "proposito");
/** Demonstração de white label: só nesta aba do navegador do Master. No servidor é sempre null. */
export const demo = readDemo();
export const brand = brandWords(demo ? demoBrand(demo) : installed);
