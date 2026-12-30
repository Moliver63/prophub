import { and, desc, eq } from "drizzle-orm";
import { db } from "../db";
import { appSettings, auditLog } from "../schema";
import { env } from "../env";
import { IMPLEMENTOS, normalizeLayers, type LayerSettings } from "../../shared/layers";

const KEY = "layers";
const TTL = 30_000;
/** Guarda só o que está salvo. O valor inicial (variáveis de ambiente) é lido na hora. */
let cache: { at: number; saved: Partial<LayerSettings> } | null = null;

/** Valor inicial, usado enquanto o Master não mexe no interruptor: desligado, a não ser que FEATURE_CAMADAS=1. */
const initial = (): LayerSettings => ({ on: env.featureCamadas, implementos: env.consorcioExtras.some((x) => x.toLowerCase() === IMPLEMENTOS.toLowerCase()) });

/** Interruptores das camadas. O que o Master salvou prevalece. Banco fora do ar: camadas desligadas, o site segue como antes. */
export async function getLayerSettings(): Promise<LayerSettings> {
  if (!cache || Date.now() - cache.at >= TTL) {
    try {
      const [row] = await db.select().from(appSettings).where(eq(appSettings.key, KEY)).limit(1);
      cache = { at: Date.now(), saved: normalizeLayers(row?.value) };
    } catch { return { ...initial(), on: false }; }
  }
  return { ...initial(), ...cache.saved };
}

/** Categorias a mais no Consórcio: as da variável (menos Implementos) e Implementos conforme o interruptor. */
export function categoryExtras(s: LayerSettings): string[] {
  if (!s.on) return [];
  return [...(s.implementos ? [IMPLEMENTOS] : []), ...env.consorcioExtras.filter((x) => x.toLowerCase() !== IMPLEMENTOS.toLowerCase())];
}

/** Grava um interruptor e o registro de quem mudou na mesma transação. Sem mudança, não grava nada. */
export async function saveLayerSetting(field: keyof LayerSettings, value: boolean, by: string) {
  await db.transaction(async (tx) => {
    const [row] = await tx.select().from(appSettings).where(eq(appSettings.key, KEY)).for("update").limit(1);
    const saved = normalizeLayers(row?.value); const cur = { ...initial(), ...saved };
    if (saved[field] === value) return;
    const next = { ...saved, [field]: value }; const at = new Date();
    await tx.insert(appSettings).values({ key: KEY, value: next, updatedBy: by, updatedAt: at })
      .onConflictDoUpdate({ target: appSettings.key, set: { value: next, updatedBy: by, updatedAt: at } });
    if (cur[field] !== value) await tx.insert(auditLog).values({ actor: by, action: `admin.layers.${field === "on" ? "camadas" : "implementos"}.${value ? "on" : "off"}`, entity: "layers", entityId: field, meta: { de: cur[field] ? "ligado" : "desligado", para: value ? "ligado" : "desligado" } });
  });
  cache = null;
  return getLayerSettings();
}

/** Estado atual e as últimas mudanças de cada interruptor, para a tela do Master. */
export async function layerPanel() {
  const settings = await getLayerSettings();
  const last = async (field: string) => (await db.select({ actor: auditLog.actor, action: auditLog.action, at: auditLog.createdAt }).from(auditLog)
    .where(and(eq(auditLog.entity, "layers"), eq(auditLog.entityId, field))).orderBy(desc(auditLog.id)).limit(5)).map((r) => ({ by: r.actor, on: r.action.endsWith(".on"), at: r.at.toISOString() }));
  return { settings, history: { on: await last("on"), implementos: await last("implementos") } };
}
