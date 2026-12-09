import { initTRPC, TRPCError } from "@trpc/server";
import type { CreateExpressContextOptions } from "@trpc/server/adapters/express";
import { userFromRequest } from "./auth";
import { db } from "../db";
import { auditLog } from "../schema";

export async function createContext({ req, res }: CreateExpressContextOptions) {
  return { req, res, user: await userFromRequest(req) };
}
type Ctx = Awaited<ReturnType<typeof createContext>>;
const t = initTRPC.context<Ctx>().create();

export const router = t.router;
export const publicProcedure = t.procedure;
export const authed = t.procedure.use(({ ctx, next }) => {
  if (!ctx.user) throw new TRPCError({ code: "UNAUTHORIZED", message: "Entre para continuar." });
  return next({ ctx: { ...ctx, user: ctx.user } });
});
export const staffProcedure = authed.use(({ ctx, next }) => {
  if (!["master", "analista"].includes(ctx.user.role)) throw new TRPCError({ code: "FORBIDDEN", message: "Acesso restrito à equipe." });
  return next();
});
export const masterProcedure = authed.use(({ ctx, next }) => {
  if (ctx.user.role !== "master") throw new TRPCError({ code: "FORBIDDEN", message: "Acesso restrito ao Master." });
  return next();
});

export async function audit(actor: string, action: string, entity?: string, entityId?: string | number, meta?: Record<string, unknown>) {
  try { await db.insert(auditLog).values({ actor, action, entity, entityId: entityId != null ? String(entityId) : undefined, meta }); } catch { /* auditoria nunca derruba a operação */ }
}
