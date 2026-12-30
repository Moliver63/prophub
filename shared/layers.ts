/**
 * Navegação por camadas: pessoa > família > produto (pedido do Rodrigo, 30/12/2026).
 * Regras puras, sem I/O. Só entram em uso com o interruptor ligado (Admin > Manutenção). Testes em layers.test.ts.
 * Mudar o que cada pessoa vê é mudar FAMILIES: nenhuma tela tem lista própria.
 */
import { ALL_SERVICES, SERVICE_BY_KEY, type FieldDef, type Profile, type ServiceKey } from "./catalog";
import { norm } from "./crmview";
import { parseDocument } from "./document";

/** Interruptores do Master. Guardados em app_settings (chave "layers"); ver server/_core/layers.ts. */
export interface LayerSettings { on: boolean; implementos: boolean }
/** Nomes das versões do Hub: a 1.2 é a das camadas; desligá-la devolve as telas da 1.1. */
export const VERSION_BEFORE = "1.1";
export const VERSION_LAYERS = "1.2";
export const IMPLEMENTOS = "Implementos";
/** Só aceita verdadeiro ou falso de fato; qualquer outra coisa conta como não salvo. */
export function normalizeLayers(v: unknown): Partial<LayerSettings> {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>; const out: Partial<LayerSettings> = {};
  if (typeof o.on === "boolean") out.on = o.on; if (typeof o.implementos === "boolean") out.implementos = o.implementos;
  return out;
}

export type FamilyKey = "credito" | "cambio" | "consorcio" | "derivativos" | "seguros" | "ma" | "fidc";
export interface Family { key: FamilyKey; label: string; short: string; products: Partial<Record<Profile, ServiceKey[]>> }

export const FAMILIES: Family[] = [
  { key: "credito", label: "Crédito", short: "Com garantia, pessoal ou para a empresa.", products: {
    PF: ["auto_equity", "home_equity", "credito_imobiliario", "credito_pessoal", "credito"],
    PJ: ["desconto_duplicatas", "capital_giro", "giro_estoque_imobiliario", "home_equity", "credito"],
  } },
  { key: "cambio", label: "Câmbio", short: "Enviar ou receber dinheiro do exterior.", products: { PF: ["cambio"], PJ: ["cambio"] } },
  { key: "consorcio", label: "Consórcio", short: "Carta de crédito para bens e serviços.", products: { PF: ["consorcio"], PJ: ["consorcio"] } },
  { key: "derivativos", label: "Derivativos", short: "Proteção cambial e de taxas.", products: { PF: ["derivativos"], PJ: ["derivativos"] } },
  { key: "seguros", label: "Seguros", short: "Coberturas e renovação.", products: { PF: ["seguros"], PJ: ["seguros"] } },
  { key: "ma", label: "M&A", short: "Fusões, aquisições e avaliação.", products: { PJ: ["ma"] } },
  { key: "fidc", label: "FIDC", short: "Estruturas com recebíveis.", products: { PJ: ["fidc"] } },
];
export const FAMILY_BY_KEY = Object.fromEntries(FAMILIES.map((f) => [f.key, f])) as Record<FamilyKey, Family>;
export const PERSON_LABEL: Record<Profile, string> = { PF: "Pessoa física", PJ: "Pessoa jurídica" };

/** Nas camadas o "Crédito" de hoje vira a saída para quem não achou a linha. O código e o nome no pedido não mudam. */
const LAYER_TEXT: Partial<Record<ServiceKey, { label: string; short: string }>> = { credito: { label: "Outras linhas de crédito", short: "Não achou a sua? Conte o que você precisa." } };
export const layerText = (k: ServiceKey) => LAYER_TEXT[k] ?? { label: SERVICE_BY_KEY[k].label, short: SERVICE_BY_KEY[k].short };

export const familiesFor = (p: Profile) => FAMILIES.filter((f) => (f.products[p]?.length ?? 0) > 0);
export const productsFor = (p: Profile, family: FamilyKey) => FAMILY_BY_KEY[family].products[p] ?? [];
export const isLayered = (p: Profile, s: ServiceKey) => familiesFor(p).some((f) => f.products[p]!.includes(s));

/** Família de um código. */
export function familyOf(s: ServiceKey): FamilyKey {
  return FAMILIES.find((f) => f.key === s || Object.values(f.products).some((l) => l!.includes(s)))!.key;
}

/** Link antigo (?servico=...): abre a família e já marca o produto, quando ele existe para a pessoa. */
export function openFromLink(p: Profile, s: ServiceKey): { family: FamilyKey | null; services: ServiceKey[] } {
  const family = familyOf(s);
  if (!productsFor(p, family).length) return { family: null, services: [] };
  // o link "Crédito" leva à família: quem chega por ele ainda vai escolher a linha
  return { family, services: isLayered(p, s) && s !== "credito" ? [s] : [] };
}

/* ---------- consórcio ---------- */
/** Categorias atuais mais as configuradas, sem repetir e sem apagar nenhuma. As novas entram antes de "Serviço". */
export function consorcioCategories(extras: string[]): string[] {
  const base = SERVICE_BY_KEY.consorcio.extraFields!.PF!.find((f) => f.key === "categoria")!.options!;
  const add = extras.filter((x, i) => !base.some((b) => norm(b) === norm(x)) && extras.findIndex((y) => norm(y) === norm(x)) === i);
  const at = base.indexOf("Serviço");
  return at < 0 ? [...base, ...add] : [...base.slice(0, at), ...add, ...base.slice(at)];
}
export const withCategories = (fields: FieldDef[], options: string[]): FieldDef[] => fields.map((f) => (f.key === "categoria" ? { ...f, options } : f));

/* ---------- câmbio: nova consulta do Hub ---------- */
/**
 * Campos PF/PJ que a demanda já tem e a consulta não perguntava. Ficam de fora os que a consulta já pergunta
 * (sentido, finalidade, moeda e valor) e a conta bancária, que no Hub tem cadastro próprio com acesso só do Master.
 * Nenhum é obrigatório aqui: a exigência na hora da cotação depende do parecer do Eduardo.
 */
const FX_SKIP = new Set(["sentido", "finalidade_real", "moeda_volume", "banco"]);
export const fxFields = (p: Profile): FieldDef[] => SERVICE_BY_KEY.cambio.extraFields![p]!.filter((f) => !FX_SKIP.has(f.key)).map((f) => ({ ...f, required: false }));
export function cleanFxDetails(p: Profile, details?: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of fxFields(p)) { const v = (details?.[f.key] ?? "").trim(); if (v) out[f.key] = v; }
  return out;
}

/* ---------- Pipeline: camadas a partir do texto da Base CRM ---------- */
export type PipeFamily = FamilyKey | "outros";
export const pipeFamilyLabel = (f: PipeFamily) => (f === "outros" ? "Outras áreas" : FAMILY_BY_KEY[f].label);
export interface PipeItem { family: PipeFamily; product: string }
export interface PipeLayer { person: Profile | null; items: PipeItem[] }

const BY_LABEL = new Map(ALL_SERVICES.map((s) => [norm(s.label), s.key]));
const item = (s: ServiceKey): PipeItem => ({ family: familyOf(s), product: SERVICE_BY_KEY[s].label });

/** Pessoa pelo CPF ou CNPJ, só com os números: 11 é PF, 14 é PJ. CNPJ com letras também é PJ. O resto não classifica. */
export function docPerson(doc: unknown): Profile | null {
  const n = String(doc ?? "").replace(/\D/g, "").length;
  return n === 11 ? "PF" : n === 14 ? "PJ" : parseDocument(doc)?.person ?? null;
}
/**
 * Pessoa de cada cartão do Pipeline. Usa o documento do próprio pedido; se não houver, o do cliente de mesmo nome
 * nos cadastros (mesmo nome com CPF e com CNPJ não serve). Sem documento, vale o que a pessoa marcou no pedido. Devolve só PF ou PJ, nunca o documento.
 */
export function peopleByDoc(cards: { id: number; name?: unknown; doc?: unknown; marked?: unknown }[], clients: { name?: unknown; doc?: unknown }[]): Record<number, Profile> {
  const byName = new Map<string, Profile | "ambos">();
  for (const c of clients) {
    const p = docPerson(c.doc), k = norm(c.name); if (!p || !k) continue;
    const cur = byName.get(k); byName.set(k, cur && cur !== p ? "ambos" : p);
  }
  const out: Record<number, Profile> = {};
  for (const c of cards) { const n = byName.get(norm(c.name)); const p = docPerson(c.doc) ?? (n === "ambos" ? null : n) ?? c.marked; if (p === "PF" || p === "PJ") out[c.id] = p; }
  return out;
}

export function pipeItems(d: { area?: unknown; product?: unknown }): PipeItem[] {
  const area = norm(d.area); const raw = String(d.product ?? "").trim(); const p = norm(raw);
  // cartão do site: rótulos dos produtos separados por vírgula
  const labels = raw.split(",").map((x) => BY_LABEL.get(norm(x)));
  if (raw && labels.every(Boolean)) return (labels as ServiceKey[]).map(item);
  if (area === "CAMBIO") {
    const out = /\b(SAIDA|ENVIO|REMESSA)\b/.test(p), inn = /\b(ENTRADA|RECEBIMENTO|INGRESSO)\b/.test(p);
    return [{ family: "cambio", product: out && !inn ? "Enviar ao exterior" : inn && !out ? "Receber do exterior" : "Câmbio" }];
  }
  if (area === "CONSORCIO") return [{ family: "consorcio", product: raw && p !== "CONSORCIO" ? raw : "Consórcio" }];
  if (area === "SEGUROS") return [{ family: "seguros", product: raw || "Seguros" }];
  if (area === "M A") return [{ family: "ma", product: raw || "M&A" }];
  if (area === "HOME EQUITY") {
    if (p === "HE" || !p) return [item("home_equity")];
    if (p === "AE") return [item("auto_equity")];
    if (p === "FI") return [item("credito_imobiliario")];
    return [{ family: "credito", product: raw }];
  }
  if (area === "CORPORATE" || area === "CREDITO") {
    const found: PipeItem[] = [];
    if (/DUPLICATA/.test(p)) found.push(item("desconto_duplicatas"));
    if (/\bCAPITAL (DE )?GIRO\b/.test(p)) found.push(item("capital_giro"));
    if (/\bCONSORCIO\b/.test(p)) found.push(item("consorcio"));
    if (/\bDERIVATIVOS?\b/.test(p)) found.push(item("derivativos"));
    if (/\bFIDC\b/.test(p)) found.push(item("fidc"));
    return found.length ? found : [{ family: "credito", product: raw || "Crédito" }];
  }
  return [{ family: "outros", product: String(d.area ?? "").trim() || "Sem área" }];
}
export const pipeLayer = (d: Record<string, any>, person: Profile | null = null): PipeLayer => ({ person, items: pipeItems(d) });

export interface PipePick { person: "" | Profile | "sem"; family: "" | PipeFamily; product: string }
export const NO_PICK: PipePick = { person: "", family: "", product: "" };
const personOk = (l: PipeLayer, person: PipePick["person"]) => !person || (person === "sem" ? l.person === null : l.person === person);
export function matchesPick(l: PipeLayer, k: PipePick): boolean {
  if (!personOk(l, k.person)) return false;
  return !k.family || l.items.some((i) => i.family === k.family && (!k.product || norm(i.product) === k.product));
}
/** Opções e contagens de cada camada, dado o que já foi escolhido nas anteriores. */
export function pipeOptions(all: PipeLayer[], k: PipePick) {
  const people = { all: all.length, PF: 0, PJ: 0, sem: 0 };
  for (const l of all) people[l.person ?? "sem"]++;
  const inPerson = all.filter((l) => personOk(l, k.person));
  const fam = new Map<PipeFamily, number>(); const prod = new Map<string, { label: string; n: number }>();
  for (const l of inPerson) {
    for (const f of new Set(l.items.map((i) => i.family))) fam.set(f, (fam.get(f) ?? 0) + 1);
    if (k.family) for (const [key, label] of new Map(l.items.filter((i) => i.family === k.family).map((i) => [norm(i.product), i.product]))) {
      const cur = prod.get(key); if (cur) cur.n++; else prod.set(key, { label, n: 1 });
    }
  }
  const order: PipeFamily[] = [...FAMILIES.map((f) => f.key), "outros"];
  return {
    people, inPerson: inPerson.length,
    families: order.filter((f) => fam.has(f)).map((f) => ({ key: f, label: pipeFamilyLabel(f), n: fam.get(f)! })),
    products: [...prod].map(([key, v]) => ({ key, ...v })).sort((a, b) => b.n - a.n || a.label.localeCompare(b.label, "pt-BR")),
  };
}
