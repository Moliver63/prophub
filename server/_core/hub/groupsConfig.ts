/**
 * Configuração da API oficial de grupos, editada pelo Master em Painel > Grupos de câmbio.
 * O token é gravado cifrado (AES-256-GCM, chave derivada do JWT_SECRET) e nunca volta para o navegador.
 * As variáveis de ambiente continuam valendo enquanto nada for salvo pela tela.
 */
import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "../../db";
import { env } from "../../env";
import { appSettings } from "../../schema";

const KEY = "whatsapp_groups";
export const GRAPH = "https://graph.facebook.com/v21.0";
export type TestStep = { label: string; ok: boolean; detail: string };
export type TestResult = { at: string; ok: boolean; steps: TestStep[] };
type Stored = { phoneId?: string; tokenEnc?: string; tokenEnd?: string; enabled?: boolean; auto?: boolean; lastTest?: TestResult | null };

const key = () => crypto.createHash("sha256").update(`closing-groups:${env.jwtSecret}`).digest();
function seal(v: string) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([c.update(v, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), data].map((b) => b.toString("base64")).join(".");
}
function open(v: string): string | null {
  try {
    const [iv, tag, data] = v.split(".").map((p) => Buffer.from(p, "base64"));
    const d = crypto.createDecipheriv("aes-256-gcm", key(), iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(data), d.final()]).toString("utf8");
  } catch { return null; }
}

const stored = async (): Promise<Stored> => ((await db.select().from(appSettings).where(eq(appSettings.key, KEY)).limit(1))[0]?.value as Stored) ?? {};
async function write(value: Stored, by: string) {
  await db.insert(appSettings).values({ key: KEY, value, updatedBy: by, updatedAt: new Date() })
    .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedBy: by, updatedAt: new Date() } });
}

export async function groupsConfig() {
  const s = await stored();
  const token = s.tokenEnc ? open(s.tokenEnc) ?? "" : env.whatsappToken;
  const phoneId = s.phoneId || env.whatsappPhoneId;
  const enabled = s.enabled ?? env.whatsappGroups;
  return { token, phoneId, enabled, auto: !!s.auto, ready: enabled && !!token && !!phoneId, lastTest: s.lastTest ?? null, tokenUnreadable: !!s.tokenEnc && !token, tokenEnd: s.tokenEnc ? s.tokenEnd ?? null : env.whatsappToken ? env.whatsappToken.slice(-4) : null };
}

/** O que a tela pode ver: nunca o token. */
export async function publicConfig() {
  const { token, ...c } = await groupsConfig();
  return { ...c, hasToken: !!token };
}

/** Credencial nova invalida o teste anterior e desliga a criação pela API até testar de novo. */
export async function saveCredentials(phoneId: string, token: string | undefined, by: string) {
  const s = await stored();
  await write({ ...s, phoneId, ...(token ? { tokenEnc: seal(token), tokenEnd: token.slice(-4) } : {}), enabled: false, lastTest: null }, by);
}

export async function saveActivation(enabled: boolean, auto: boolean, by: string) {
  const s = await stored();
  await write({ ...s, enabled, auto }, by);
}

export async function removeCredentials(by: string) {
  await write({ enabled: false, auto: false }, by);
}

/** Traduz o erro da Meta para o que a pessoa precisa fazer. */
export function metaHint(code: number | undefined, message: string) {
  if (code === 190) return "O token não vale mais ou foi copiado pela metade. Gere outro (passo 4 do manual) e cole de novo.";
  if (code === 200 || code === 10) return "Falta permissão. Confira no passo 4 se o usuário do sistema tem acesso ao app e à conta do WhatsApp e se as três permissões foram marcadas.";
  if (code === 100) return "A Meta não reconheceu o ID. Use o 'ID do número de telefone' (passo 3), não o número nem o ID da conta.";
  return `A Meta respondeu: ${message.slice(0, 180)}`;
}

async function call(path: string, token: string) {
  const r = await fetch(`${GRAPH}/${path}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j?.error?.message ?? `HTTP ${r.status}`), { code: j?.error?.code as number | undefined });
  return j;
}

/** Só lê dados da Meta: não cria grupo nem envia mensagem. */
export async function testConnection(by: string): Promise<TestResult> {
  const c = await groupsConfig();
  const steps: TestStep[] = [];
  const step = async (label: string, fn: () => Promise<string>) => {
    try { steps.push({ label, ok: true, detail: await fn() }); return true; }
    catch (e: any) { steps.push({ label, ok: false, detail: e?.plain ?? metaHint(e?.code, String(e?.message ?? e)) }); return false; }
  };
  const has = await step("Credenciais", async () => {
    if (!c.token || !c.phoneId) throw Object.assign(new Error(), { plain: c.tokenUnreadable ? "O token salvo não pode mais ser lido (a chave do servidor mudou). Cole o token de novo." : "Salve o ID do número e o token antes de testar." });
    return "ID do número e token preenchidos.";
  });
  if (has && await step("Token e número", async () => {
    const j = await call(`${c.phoneId}?fields=display_phone_number,verified_name`, c.token);
    return `Número ${j.display_phone_number ?? "?"} (${j.verified_name ?? "sem nome aprovado"}).`;
  })) {
    await step("Acesso à API de grupos", async () => {
      try { await call(`${c.phoneId}/groups?limit=1`, c.token); return "A Meta liberou grupos para este número."; }
      catch (e: any) {
        let oba = "";
        try { oba = (await call(`${c.phoneId}?fields=official_business_account`, c.token))?.official_business_account?.oba_status ?? ""; } catch { /* informação extra, opcional */ }
        throw Object.assign(new Error(), { plain: `${metaHint(e?.code, String(e?.message))} A API de grupos exige Conta Comercial Oficial (passo 2)${oba ? `. Situação atual do pedido na Meta: ${oba}` : ""}.` });
      }
    });
  }
  const result = { at: new Date().toISOString(), ok: steps.every((s) => s.ok), steps };
  const s = await stored();
  await write({ ...s, lastTest: result, ...(result.ok ? {} : { enabled: false }) }, by);
  return result;
}
