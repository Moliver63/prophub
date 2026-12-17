/**
 * Grupo de WhatsApp do fechamento de câmbio (cliente e assessor).
 *
 * Caminho 1: API oficial de grupos da Meta (WHATSAPP_GROUPS_ENABLED=1, conta OBA). A entrada é só por
 * link de convite e a criação é assíncrona: pollGroups busca o link depois.
 * Caminho 2 (padrão e alternativa de qualquer falha): a equipe cria o grupo no celular e cola o link no painel.
 *
 * Nada aqui derruba a liquidação, e nenhuma mensagem leva valor, taxa, margem, custo ou comissão.
 */
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { db } from "../../db";
import { closingGroups, closings, demands, hubClients, inquiries, users } from "../../schema";
import { router, staffProcedure, masterProcedure, audit } from "../trpc";
import { GRAPH, groupsConfig, publicConfig, saveCredentials, saveActivation, removeCredentials, testConnection } from "./groupsConfig";
import { sendMail, mailLayout } from "../integrations/notify";
import { normalizePhoneBR } from "../../../shared/contact";
import { INVITE_LINK_RE, groupSubject, groupDescription, inviteMessage, isFxProduct } from "../../../shared/fxgroup";

type Group = typeof closingGroups.$inferSelect;
type Participant = Group["participants"][number];
const WAIT_LIMIT_MS = 30 * 60_000;

const phone = (v?: string | null) => (v ? normalizePhoneBR(v) : null);
const byId = async (id: number) => (await db.select().from(closingGroups).where(eq(closingGroups.id, id)).limit(1))[0];
const byClosing = async (closingId: number) => (await db.select().from(closingGroups).where(eq(closingGroups.closingId, closingId)).limit(1))[0];
const patch = (id: number, data: Partial<Group>) => db.update(closingGroups).set({ ...data, updatedAt: new Date() }).where(eq(closingGroups.id, id));

async function resolve(c: typeof closings.$inferSelect) {
  let reference = `F${c.id}`, advisorId: number | null = null;
  let client: Participant = { role: "cliente", name: c.clientName, phone: null, email: null };
  if (c.inquiryId) {
    const [r] = await db.select({ protocol: inquiries.protocol, cli: hubClients }).from(inquiries).innerJoin(hubClients, eq(hubClients.id, inquiries.clientId)).where(eq(inquiries.id, c.inquiryId)).limit(1);
    if (r) { reference = r.protocol; advisorId = r.cli.advisorId; client = { role: "cliente", name: r.cli.name, phone: phone(r.cli.phone), email: r.cli.email }; }
  } else if (c.demandId) {
    const [d] = await db.select().from(demands).where(eq(demands.id, c.demandId)).limit(1);
    if (d) { reference = d.protocol; advisorId = d.assessorId; client = { role: "cliente", name: d.contactName, phone: phone(d.contactPhone), email: d.contactEmail }; }
  }
  const [a] = advisorId ? await db.select().from(users).where(eq(users.id, advisorId)).limit(1) : [];
  const advisor: Participant = a ? { role: "assessor", name: a.name, phone: phone(a.phone), email: a.email } : { role: "assessor", name: "", phone: null, email: null };
  return { reference, participants: [client, advisor] };
}

async function graph(path: string, body?: unknown): Promise<any> {
  const { token } = await groupsConfig();
  const r = await fetch(`${GRAPH}/${path}`, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(10_000),
  });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.error?.message ?? `HTTP ${r.status}`);
  return j;
}

/** Procura o grupo pelo nome (único por fechamento), percorrendo as páginas da Meta. */
async function findGroup(subject: string): Promise<string | null> {
  const { phoneId } = await groupsConfig();
  let after = "";
  for (let page = 0; page < 10; page++) {
    const j = await graph(`${phoneId}/groups?limit=100${after ? `&after=${encodeURIComponent(after)}` : ""}`);
    const hit = (j?.data?.groups ?? []).find((g: any) => g.subject === subject);
    if (hit) return hit.id;
    after = j?.paging?.cursors?.after ?? "";
    if (!after || !j?.paging?.next) return null;
  }
  return null;
}

async function requestByApi(g: Group) {
  try {
    // um pedido anterior que estourou o tempo pode ter criado o grupo: procura antes de pedir outro
    if (!(await findGroup(g.subject))) await graph(`${(await groupsConfig()).phoneId}/groups`, { messaging_product: "whatsapp", subject: g.subject, description: groupDescription(g.reference) });
    await patch(g.id, { status: "criando", provider: "api", note: null, requestedAt: new Date() });
  } catch (e) {
    await patch(g.id, { status: "manual", provider: "manual", note: `API oficial não criou o grupo: ${String((e as Error).message).slice(0, 200)}` });
  }
}

/** Envia o convite por e-mail a quem ainda não recebeu. */
async function emailInvites(id: number) {
  const g = await byId(id);
  if (!g?.inviteLink || g.status !== "criado") return;
  const participants: Participant[] = [];
  for (const p of g.participants) {
    if (p.email && !p.emailedAt) {
      const r = await sendMail(p.email, `Grupo de WhatsApp do seu câmbio (${g.reference})`, mailLayout("Convite para o grupo", `<p>${esc(inviteMessage(p.name, g.reference, g.inviteLink))}</p><p><a href="${esc(g.inviteLink)}">Entrar no grupo</a></p>`));
      participants.push({ ...p, emailedAt: r.ok ? new Date().toISOString() : null, simulated: !!("dev" in r && r.dev) });
    } else participants.push(p);
  }
  await patch(id, { participants });
}
const esc = (v: string) => v.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

/** Chamado quando um fechamento é gravado. Só o primeiro a inserir o registro cria o grupo. */
export async function ensureClosingGroup(closingId: number, actor: string): Promise<Group | null> {
  try {
    const [c] = await db.select().from(closings).where(eq(closings.id, closingId)).limit(1);
    if (!c || c.reversedAt || !isFxProduct(c.product)) return null;
    const { reference, participants } = await resolve(c);
    const [g] = await db.insert(closingGroups).values({
      closingId, status: "manual", reference, subject: groupSubject(reference), participants, createdBy: actor,
    }).onConflictDoNothing().returning();
    if (!g) return (await byClosing(closingId)) ?? null;
    const cfg = await groupsConfig();
    if (cfg.ready && cfg.auto) {
      const [lock] = await db.update(closingGroups).set({ status: "criando", requestedAt: new Date() }).where(and(eq(closingGroups.id, g.id), eq(closingGroups.status, "manual"))).returning();
      if (lock) await requestByApi(lock);
    }
    await audit(actor, "group.prepare", "closing", closingId, { groupId: g.id });
    return (await byId(g.id)) ?? null;
  } catch (e) {
    console.error(`[grupos] fechamento ${closingId}:`, (e as Error)?.message ?? e);
    return null;
  }
}

export async function groupOnReversal(closingId: number) {
  const g = await byClosing(closingId);
  if (!g) return;
  await patch(g.id, g.status === "criado" ? { note: "Fechamento estornado: avise os participantes e encerre o grupo no WhatsApp." } : { status: "cancelado", note: "Fechamento estornado." });
}

/** Grupos pedidos à API: pega o link quando a Meta termina. Passado o limite, vira criação manual. */
export async function pollGroups() {
  const pending = await db.select().from(closingGroups).where(eq(closingGroups.status, "criando")).limit(20);
  for (const g of pending) {
    try {
      const id = await findGroup(g.subject);
      if (id) {
        const { invite_link } = await graph(`${id}/invite_link`);
        if (INVITE_LINK_RE.test(invite_link ?? "")) {
          const upd = await db.update(closingGroups).set({ status: "criado", externalId: id, inviteLink: invite_link, updatedAt: new Date() }).where(and(eq(closingGroups.id, g.id), eq(closingGroups.status, "criando"))).returning({ id: closingGroups.id });
          if (upd.length) await emailInvites(g.id);
          continue;
        }
      }
      throw new Error("a Meta ainda não devolveu o grupo");
    } catch (e) {
      if (Date.now() - new Date(g.requestedAt ?? g.createdAt).getTime() > WAIT_LIMIT_MS) await patch(g.id, { status: "manual", provider: "manual", note: `API oficial não concluiu: ${String((e as Error).message).slice(0, 200)}` });
    }
  }
}

async function required(id: number) {
  const g = await byId(id);
  if (!g) throw new TRPCError({ code: "NOT_FOUND", message: "Grupo não encontrado." });
  if (g.status === "cancelado") throw new TRPCError({ code: "BAD_REQUEST", message: "O fechamento foi estornado." });
  return g;
}

/** Só a equipe (master e analista) vê e opera os grupos. */
export const groupsRouter = router({
  config: masterProcedure.query(() => publicConfig()),
  saveCredentials: masterProcedure.input(z.object({
    phoneId: z.string().trim().regex(/^\d{6,25}$/, "O ID do número tem só dígitos. Copie o 'ID do número de telefone', não o número."),
    token: z.string().trim().min(20, "O token parece incompleto.").max(600).regex(/^\S+$/, "O token não tem espaços.").optional(),
  })).mutation(async ({ input, ctx }) => {
    await saveCredentials(input.phoneId, input.token, ctx.user.email);
    await audit(ctx.user.email, "group.config.credentials", "settings", "whatsapp_groups", { tokenTrocado: !!input.token });
    return { ok: true };
  }),
  testConnection: masterProcedure.mutation(async ({ ctx }) => {
    const r = await testConnection(ctx.user.email);
    await audit(ctx.user.email, "group.config.test", "settings", "whatsapp_groups", { ok: r.ok });
    return r;
  }),
  activate: masterProcedure.input(z.object({ enabled: z.boolean(), auto: z.boolean() })).mutation(async ({ input, ctx }) => {
    if (input.enabled && !(await groupsConfig()).lastTest?.ok) throw new TRPCError({ code: "BAD_REQUEST", message: "Teste a conexão com sucesso antes de ligar." });
    await saveActivation(input.enabled, input.enabled && input.auto, ctx.user.email);
    await audit(ctx.user.email, "group.config.activate", "settings", "whatsapp_groups", input);
    return { ok: true };
  }),
  removeCredentials: masterProcedure.mutation(async ({ ctx }) => {
    await removeCredentials(ctx.user.email);
    await audit(ctx.user.email, "group.config.remove", "settings", "whatsapp_groups");
    return { ok: true };
  }),
  /** Quantos grupos ainda esperam uma ação da equipe (número no menu). */
  pending: staffProcedure.query(async () => (await db.select({ id: closingGroups.id }).from(closingGroups).where(eq(closingGroups.status, "manual"))).length),
  list: staffProcedure.query(async () => {
    const rows = await db.select().from(closingGroups).orderBy(desc(closingGroups.id)).limit(200);
    const without = await db.select({ id: closings.id, clientName: closings.clientName, closedAt: closings.closedAt }).from(closings)
      .leftJoin(closingGroups, eq(closingGroups.closingId, closings.id))
      .where(and(isNull(closingGroups.id), isNull(closings.reversedAt), inArray(sql`lower(trim(${closings.product}))`, ["câmbio", "cambio"])))
      .orderBy(desc(closings.id)).limit(20);
    return {
      apiReady: (await groupsConfig()).ready,
      rows: rows.map((g) => ({ ...g, preview: inviteMessage(g.participants[0]?.name ?? "", g.reference, g.inviteLink ?? "[link do grupo]"), messages: g.participants.map((p) => (g.inviteLink ? inviteMessage(p.name, g.reference, g.inviteLink) : null)) })),
      without,
      description: rows.length ? Object.fromEntries(rows.map((g) => [g.id, groupDescription(g.reference)])) : {},
    };
  }),
  prepare: staffProcedure.input(z.object({ closingId: z.number() })).mutation(async ({ input, ctx }) => {
    const g = await ensureClosingGroup(input.closingId, ctx.user.email);
    if (!g) throw new TRPCError({ code: "BAD_REQUEST", message: "Só fechamento de câmbio ativo tem grupo." });
    return { ok: true };
  }),
  /** Relê cliente e assessor do cadastro, para quando o telefone ou o assessor foi corrigido. */
  refresh: staffProcedure.input(z.object({ id: z.number() })).mutation(async ({ input }) => {
    const g = await required(input.id);
    const [c] = await db.select().from(closings).where(eq(closings.id, g.closingId)).limit(1);
    const fresh = (await resolve(c)).participants.map((p) => {
      const old = g.participants.find((o) => o.role === p.role)!;
      const email = p.email ?? old.email;
      return { ...p, name: p.name || old.name, phone: p.phone ?? old.phone, email, emailedAt: email === old.email ? old.emailedAt : null };
    });
    await patch(g.id, { participants: fresh });
    await emailInvites(g.id);
    return { ok: true };
  }),
  setContact: staffProcedure.input(z.object({ id: z.number(), role: z.enum(["cliente", "assessor"]), name: z.string().trim().min(2).max(160), phone: z.string().max(30) })).mutation(async ({ input, ctx }) => {
    const g = await required(input.id);
    const n = normalizePhoneBR(input.phone);
    if (!n) throw new TRPCError({ code: "BAD_REQUEST", message: "Informe um WhatsApp válido, com DDD." });
    await patch(g.id, { participants: g.participants.map((p) => (p.role === input.role ? { ...p, name: input.name, phone: n } : p)) });
    await audit(ctx.user.email, "group.contact", "closing", g.closingId, { role: input.role });
    return { ok: true };
  }),
  confirm: staffProcedure.input(z.object({ id: z.number() })).mutation(async ({ input, ctx }) => {
    const g = await required(input.id);
    if (!(await groupsConfig()).ready) throw new TRPCError({ code: "BAD_REQUEST", message: "API oficial de grupos desligada." });
    // troca de estado atômica: dois cliques não fazem dois pedidos
    const lock = await db.update(closingGroups).set({ status: "criando", requestedAt: new Date() }).where(and(eq(closingGroups.id, g.id), eq(closingGroups.status, "manual"))).returning();
    if (lock.length) { await requestByApi(lock[0]); await audit(ctx.user.email, "group.confirm", "closing", g.closingId); }
    return { ok: true };
  }),
  /** Grupo criado no celular: a equipe cola o link de convite. */
  setLink: staffProcedure.input(z.object({ id: z.number(), inviteLink: z.string().trim().regex(INVITE_LINK_RE, "Cole o link de convite do grupo (https://chat.whatsapp.com/…).") })).mutation(async ({ input, ctx }) => {
    const g = await required(input.id);
    const changed = g.inviteLink !== input.inviteLink;
    await patch(g.id, { status: "criado", inviteLink: input.inviteLink, note: null, participants: changed ? g.participants.map((p) => ({ ...p, emailedAt: null })) : g.participants });
    await emailInvites(g.id);
    await audit(ctx.user.email, "group.link", "closing", g.closingId);
    return { ok: true };
  }),
});
