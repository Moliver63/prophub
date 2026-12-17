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
import { env } from "../../env";
import { closingGroups, closings, demands, hubClients, inquiries, users } from "../../schema";
import { router, staffProcedure, audit } from "../trpc";
import { sendMail, mailLayout } from "../integrations/notify";
import { normalizePhoneBR } from "../../../shared/contact";
import { INVITE_LINK_RE, groupSubject, groupDescription, inviteMessage, isFxProduct } from "../../../shared/fxgroup";

type Group = typeof closingGroups.$inferSelect;
type Participant = Group["participants"][number];
const GRAPH = "https://graph.facebook.com/v21.0";
const WAIT_LIMIT_MS = 30 * 60_000;

const apiReady = () => env.whatsappGroups && !!env.whatsappToken && !!env.whatsappPhoneId;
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
  const r = await fetch(`${GRAPH}/${path}`, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${env.whatsappToken}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(10_000),
  });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.error?.message ?? `HTTP ${r.status}`);
  return j;
}

/** Procura o grupo pelo nome (único por fechamento), percorrendo as páginas da Meta. */
async function findGroup(subject: string): Promise<string | null> {
  let after = "";
  for (let page = 0; page < 10; page++) {
    const j = await graph(`${env.whatsappPhoneId}/groups?limit=100${after ? `&after=${encodeURIComponent(after)}` : ""}`);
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
    if (!(await findGroup(g.subject))) await graph(`${env.whatsappPhoneId}/groups`, { messaging_product: "whatsapp", subject: g.subject, description: groupDescription(g.reference) });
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
      participants.push({ ...p, emailedAt: r.ok ? new Date().toISOString() : null });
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
      note: apiReady() ? null : "API oficial de grupos desligada: crie o grupo no celular e cole o link aqui.",
    }).onConflictDoNothing().returning();
    if (!g) return (await byClosing(closingId)) ?? null;
    if (apiReady()) await requestByApi(g);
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
  list: staffProcedure.query(async () => {
    const rows = await db.select().from(closingGroups).orderBy(desc(closingGroups.id)).limit(200);
    const without = await db.select({ id: closings.id, clientName: closings.clientName, closedAt: closings.closedAt }).from(closings)
      .leftJoin(closingGroups, eq(closingGroups.closingId, closings.id))
      .where(and(isNull(closingGroups.id), isNull(closings.reversedAt), inArray(sql`lower(trim(${closings.product}))`, ["câmbio", "cambio"])))
      .orderBy(desc(closings.id)).limit(20);
    return {
      apiReady: apiReady(),
      rows: rows.map((g) => ({ ...g, messages: g.participants.map((p) => (g.inviteLink ? inviteMessage(p.name, g.reference, g.inviteLink) : null)) })),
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
  retryApi: staffProcedure.input(z.object({ id: z.number() })).mutation(async ({ input, ctx }) => {
    const g = await required(input.id);
    if (!apiReady()) throw new TRPCError({ code: "BAD_REQUEST", message: "API oficial de grupos desligada." });
    // troca de estado atômica: dois cliques não fazem dois pedidos
    const lock = await db.update(closingGroups).set({ status: "criando", requestedAt: new Date() }).where(and(eq(closingGroups.id, g.id), eq(closingGroups.status, "manual"))).returning();
    if (lock.length) { await requestByApi(lock[0]); await audit(ctx.user.email, "group.retry", "closing", g.closingId); }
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
