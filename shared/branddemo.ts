/**
 * Demonstração de white label (Admin > Manutenção > White label).
 * O Master digita nome, cores e logo de um interessado e o site público abre com essa marca, só na aba dele.
 * Fica em sessionStorage: some ao fechar a aba, não vai ao servidor e não muda nada para os clientes.
 * Não cria empresa: a instalação de verdade é outra (docs/WHITE_LABEL.md).
 */
import type { BrandData } from "./brand";

export interface DemoInput { company: string; short: string; gender: "f" | "m"; main: string; button: string; logo: string }
export const DEMO_KEY = "ph_demo_marca";
export const DEMO_LOGO_MAX = 400_000;
const HEX = /^#[0-9a-f]{6}$/i;
const LOGO = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;

const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lum = (h: string) => { const [r, g, b] = rgb(h).map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
/** Contraste da cor com texto branco. O mínimo para leitura é 4,5. */
export const contrastWhite = (h: string) => 1.05 / (lum(h) + 0.05);
/** Mistura a cor com outra: 0 mantém, 1 troca. */
export const mix = (h: string, to: string, t: number) => { const a = rgb(h), b = rgb(to); return `#${a.map((v, i) => Math.round(v + (b[i] - v) * t).toString(16).padStart(2, "0")).join("")}`; };

/** Motivo de recusa, ou null. */
export function demoProblem(d: DemoInput): string | null {
  if (!d.company?.trim() || !d.short?.trim()) return "Informe o nome da empresa e o nome curto.";
  if (d.company.length > 60 || d.short.length > 24) return "Nome longo demais: até 60 letras no nome e 24 no nome curto.";
  if (!HEX.test(d.main) || !HEX.test(d.button)) return "Escolha as duas cores.";
  if (contrastWhite(d.main) < 4.5) return "A cor principal está clara demais: o texto branco não dá leitura. Escolha um tom mais escuro.";
  if (contrastWhite(d.button) < 4.5) return "A cor dos botões está clara demais: o texto branco não dá leitura. Escolha um tom mais escuro.";
  if (d.logo && (d.logo.length > DEMO_LOGO_MAX || !LOGO.test(d.logo))) return "O logo precisa ser PNG, JPG ou WebP de até 290 KB.";
  return null;
}

export function demoBrand(d: DemoInput): BrandData {
  const company = d.company.trim(), short = d.short.trim(), W = "#ffffff", K = "#000000";
  return {
    id: "demonstracao", company, short, hub: `${short} Hub`, slogan: "", gender: d.gender === "m" ? "m" : "f",
    city: "Cidade da empresa", state: "UF", address: "endereço da empresa",
    entities: [{ name: company.toUpperCase(), cnpj: "00.000.000/0000-00" }], signatories: [{ name: "Representante da empresa", role: null }], payers: company,
    website: null, mailFrom: "", masterEmail: "", color: d.main,
    theme: {
      "--navy-950": mix(d.main, K, 0.35), "--navy-900": d.main, "--navy-800": mix(d.main, W, 0.08), "--navy-700": mix(d.main, W, 0.16), "--hero-glow": mix(d.main, W, 0.22),
      "--blue": d.button, "--blue-600": mix(d.button, K, 0.18), "--blue-50": mix(d.button, W, 0.9), "--focus": d.button,
    },
    logo: { width: 1, height: 1 }, quotePdf: null, partnership: false, whiteLabelDemo: false, legalReviewed: false,
  };
}

/** Lê a demonstração desta aba. Dado estranho é ignorado e vale a marca instalada. */
export function readDemo(): DemoInput | null {
  try {
    if (typeof window === "undefined") return null;
    const raw = window.sessionStorage.getItem(DEMO_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as DemoInput;
    return demoProblem(d) ? null : d;
  } catch { return null; }
}

const PAGES = ["/", "/demanda", "/acompanhar", "/indicador", "/termos-de-uso", "/politica-de-privacidade", "/politica-de-uso"];
/** Só o site público abre com a marca de demonstração. Painel, hub e login mostrariam dados reais. */
export const demoOpens = (path: string) => PAGES.includes(path.split("?")[0]);

const READS = ["public.config", "public.modules", "public.ptaxOn", "public.ptaxPanel", "public.ticker"];
/** O que fazer com cada chamada ao servidor durante a demonstração. */
export function demoAnswer(type: string, path: string): "passa" | "vazio" | "recusa" {
  if (type === "query" && READS.includes(path)) return "passa";
  if (type === "query" && path === "auth.me") return "vazio";
  return "recusa";
}
