import { z } from "zod";
import { and, eq, inArray, sql } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { db } from "../db";
import { env } from "../env";
import { appSettings, hubClients, users } from "../schema";
import { router, masterProcedure, audit } from "./trpc";
import { sendMail, mailLayout } from "./integrations/notify";
import { HIERARCHY_PRESETS, HIERARCHY_ROLES, LINK_TARGET_ROLES, ROTATION_AVAILABLE, canBeLinked, canReceiveClients, normalizeSettings, ranking, validateOrder, type HierarchyRole, type HierarchySettings } from "../../shared/hierarchy";
import { ROLE_SHORT } from "../../shared/staff";
import { brand } from "../../shared/brand";

/**
 * Hierarquia dos perfis (mapa a partir do Master) e vínculo cliente → assessor. Só o Master vê e muda.
 * A ordem e o modo de vínculo ficam em app_settings "hierarquia". O vínculo usa a coluna que já existia
 * (hub_clients.advisor_id), a mesma que dá ao assessor acesso à carteira. Nenhuma tabela nova.
 */
const KEY = "hierarquia";
const esc = (x: string) => x.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c] as string));

export async function loadHierarchy(): Promise<HierarchySettings> {
  const [row] = await db.select().from(appSettings).where(eq(appSettings.key, KEY)).limit(1);
  return normalizeSettings(row?.value);
}
async function storeHierarchy(value: HierarchySettings, by: string) {
  await db.insert(appSettings).values({ key: KEY, value, updatedBy: by, updatedAt: new Date() })
    .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedBy: by, updatedAt: new Date() } });
}

/** Assessores que podem receber clientes agora. */
export async function eligibleAdvisors() {
  return db.select({ id: users.id, name: users.name, email: users.email }).from(users)
    .where(and(inArray(users.role, [...LINK_TARGET_ROLES]), eq(users.active, true), eq(users.approved, true))).orderBy(users.name);
}

/**
 * Vincula (ou desvincula, com advisorId null) a conta de um cliente a um assessor. Vale para todos os cadastros
 * do hub dessa conta. Sem cadastro no hub ainda, cria um (o mesmo que o hub criaria no primeiro acesso).
 * Cadastro feito pela equipe com o mesmo e-mail e ainda sem conta recebe o vínculo, sem trocar de dono.
 */
export async function linkUserToAdvisor(userId: number, advisorId: number | null, actor: string) {
  const [u] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  const why = canBeLinked(u); if (why) throw new TRPCError({ code: "BAD_REQUEST", message: why });
  const advisor = advisorId == null ? null : (await db.select().from(users).where(eq(users.id, advisorId)).limit(1))[0];
  if (advisorId != null) { const w = canReceiveClients(advisor); if (w) throw new TRPCError({ code: "BAD_REQUEST", message: w }); }
  let rows = await db.select().from(hubClients).where(eq(hubClients.userId, u!.id));
  if (!rows.length) rows = await db.select().from(hubClients).where(sql`${hubClients.userId} is null and lower(${hubClients.email}) = ${u!.email.toLowerCase()}`);
  const before = [...new Set(rows.map((r) => r.advisorId ?? null))];
  if (rows.length) await db.update(hubClients).set({ advisorId }).where(inArray(hubClients.id, rows.map((r) => r.id)));
  else if (advisorId != null) await db.insert(hubClients).values({ userId: u!.id, type: "PF", name: u!.name, email: u!.email, phone: u!.phone, advisorId });
  const changed = !(before.length === 1 && before[0] === advisorId) && !(before.length === 0 && advisorId == null);
  if (!changed) return { changed: false };
  await audit(actor, advisorId == null ? "client.advisor.unlink" : "client.advisor.link", "user", u!.id, { de: before.length ? before : null, para: advisorId });
  if (advisor) await notifyAdvisor(advisor, u!.name);
  return { changed: true };
}

async function notifyAdvisor(a: { email: string; name: string }, clientName: string) {
  const link = `${env.appUrl.replace(/\/$/, "")}/hub`;
  await sendMail(a.email, "Novo cliente na sua carteira", mailLayout("Novo cliente na sua carteira", `<p>Olá, ${esc(a.name.split(" ")[0])}. O Master vinculou <b>${esc(clientName)}</b> à sua carteira no ${brand.hub}.</p><p><a href="${link}">Abrir a área do assessor</a></p>`)).catch(() => null);
}

export const hierarchyRouter = router({
  /** Assessores que podem receber clientes (usado na aprovação de cadastros). */
  advisors: masterProcedure.query(() => eligibleAdvisors()),
  /** Mapa da hierarquia: níveis do Master para baixo, quem está em cada um e os clientes com e sem assessor. */
  map: masterProcedure.query(async () => {
    const settings = await loadHierarchy();
    const people = await db.select({ id: users.id, name: users.name, email: users.email, role: users.role, active: users.active, approved: users.approved, createdAt: users.createdAt }).from(users)
      .where(inArray(users.role, [...HIERARCHY_ROLES])).orderBy(users.name).limit(2000);
    const hc = await db.select({ id: hubClients.id, userId: hubClients.userId, advisorId: hubClients.advisorId, name: hubClients.name, email: hubClients.email, createdAt: hubClients.createdAt }).from(hubClients).limit(5000);
    const nameOf = new Map(people.map((p) => [p.id, p.name]));
    const carteira = new Map<number, number>();
    for (const c of hc) if (c.advisorId) carteira.set(c.advisorId, (carteira.get(c.advisorId) ?? 0) + 1);
    const byUser = new Map<number, typeof hc>();
    for (const c of hc) if (c.userId) byUser.set(c.userId, [...(byUser.get(c.userId) ?? []), c]);
    const byEmail = new Map<string, typeof hc>();
    for (const c of hc) if (!c.userId) byEmail.set(c.email.toLowerCase(), [...(byEmail.get(c.email.toLowerCase()) ?? []), c]);
    // Clientes com conta: o assessor vem dos cadastros do hub dessa conta.
    const accounts = people.filter((p) => p.role === "cliente" && p.active).map((p) => {
      const rows = byUser.get(p.id) ?? byEmail.get(p.email.toLowerCase()) ?? [];
      const advisorIds = [...new Set(rows.map((r) => r.advisorId).filter((x): x is number => !!x))];
      return { kind: "conta" as const, userId: p.id, hubClientId: null, name: p.name, email: p.email, approved: p.approved, createdAt: p.createdAt.toISOString(), advisorId: advisorIds.length === 1 ? advisorIds[0] : null, advisorName: advisorIds.length === 1 ? nameOf.get(advisorIds[0]) ?? null : null, mixed: advisorIds.length > 1 };
    });
    const accountEmails = new Set(people.filter((p) => p.role === "cliente").map((p) => p.email.toLowerCase()));
    // Cadastros feitos pela equipe que ainda não têm conta.
    const loose = hc.filter((c) => !c.userId && !accountEmails.has(c.email.toLowerCase())).map((c) => ({ kind: "cadastro" as const, userId: null, hubClientId: c.id, name: c.name, email: c.email, approved: true, createdAt: c.createdAt.toISOString(), advisorId: c.advisorId, advisorName: c.advisorId ? nameOf.get(c.advisorId) ?? null : null, mixed: false }));
    const clients = [...accounts, ...loose].sort((a, b) => (a.advisorId ? 1 : 0) - (b.advisorId ? 1 : 0) || b.createdAt.localeCompare(a.createdAt));
    const levels = ranking(settings.order).map((lv) => {
      const inLevel = people.filter((p) => p.role === lv.role);
      const shown = lv.role === "cliente" || lv.role === "indicador" ? [] : inLevel.map((p) => ({ id: p.id, name: p.name, email: p.email, active: p.active, carteira: carteira.get(p.id) ?? 0 }));
      return { ...lv, total: lv.role === "cliente" ? clients.length : inLevel.filter((p) => p.active).length, people: shown };
    });
    return {
      order: settings.order, levels, mode: settings.assign.mode, rotationAvailable: ROTATION_AVAILABLE,
      presets: Object.entries(HIERARCHY_PRESETS).map(([key, p]) => ({ key, label: p.label, order: p.order })),
      advisors: await eligibleAdvisors(), clients: clients.slice(0, 1000), withoutAdvisor: clients.filter((c) => !c.advisorId).length,
    };
  }),
  /** O Master define a ordem abaixo dele. */
  setOrder: masterProcedure.input(z.object({ order: z.array(z.string().max(20)).max(20) })).mutation(async ({ input, ctx }) => {
    const why = validateOrder(input.order); if (why) throw new TRPCError({ code: "BAD_REQUEST", message: why });
    const cur = await loadHierarchy();
    await storeHierarchy({ ...cur, order: input.order as HierarchyRole[] }, ctx.user.email);
    await audit(ctx.user.email, "admin.hierarchy.order", "settings", KEY, { de: cur.order.map((r) => ROLE_SHORT[r]).join(" > "), para: input.order.map((r) => ROLE_SHORT[r]).join(" > ") });
    return { ok: true };
  }),
  /** Vínculo manual feito pelo Master. Conta de cliente (userId) ou cadastro da equipe sem conta (hubClientId). */
  link: masterProcedure.input(z.object({ userId: z.number().int().positive().optional(), hubClientId: z.number().int().positive().optional(), advisorId: z.number().int().positive().nullable() })).mutation(async ({ input, ctx }) => {
    if (!!input.userId === !!input.hubClientId) throw new TRPCError({ code: "BAD_REQUEST", message: "Informe o cliente." });
    if (input.userId) return linkUserToAdvisor(input.userId, input.advisorId, ctx.user.email);
    const [c] = await db.select().from(hubClients).where(eq(hubClients.id, input.hubClientId!)).limit(1);
    if (!c) throw new TRPCError({ code: "NOT_FOUND", message: "Cadastro não encontrado." });
    const advisor = input.advisorId == null ? null : (await db.select().from(users).where(eq(users.id, input.advisorId)).limit(1))[0];
    if (input.advisorId != null) { const w = canReceiveClients(advisor); if (w) throw new TRPCError({ code: "BAD_REQUEST", message: w }); }
    if ((c.advisorId ?? null) === input.advisorId) return { changed: false };
    await db.update(hubClients).set({ advisorId: input.advisorId }).where(eq(hubClients.id, c.id));
    await audit(ctx.user.email, input.advisorId == null ? "client.advisor.unlink" : "client.advisor.link", "hub_client", c.id, { de: c.advisorId, para: input.advisorId });
    if (advisor) await notifyAdvisor(advisor, c.name);
    return { changed: true };
  }),
});
