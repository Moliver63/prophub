import { initTRPC, TRPCError } from "@trpc/server";
import { z } from "zod";

// Mensagens padrão de validação em português.
z.config(z.locales.pt());
import type { CreateExpressContextOptions } from "@trpc/server/adapters/express";
import { userFromRequest } from "./auth";
import { db } from "../db";
import { auditLog } from "../schema";
import { getModuleSettings } from "./modules";
import { blockedModule, blockedMessage } from "../../shared/modules";
import { isTeamRole } from "../../shared/staff";

export async function createContext({ req, res }: CreateExpressContextOptions) {
  return { req, res, user: await userFromRequest(req) };
}
type Ctx = Awaited<ReturnType<typeof createContext>>;
const t = initTRPC.context<Ctx>().create();

export const router = t.router;
/** Painel de manutenção: recusa as ações públicas de uma aba desligada (ou todas, no modo manutenção). A equipe passa. */
const moduleGate = t.middleware(async ({ ctx, path, next }) => {
  const s = await getModuleSettings();
  const m = blockedModule(s, path, ctx.user?.role);
  if (m) throw new TRPCError({ code: "SERVICE_UNAVAILABLE", message: blockedMessage(s, m) });
  return next();
});
const base = t.procedure.use(moduleGate);
export const publicProcedure = base;
/** Logado, qualquer situação (inclui cliente ainda sem aprovação). Use só para conta e senha. */
export const authedAny = base.use(({ ctx, next }) => {
  if (!ctx.user) throw new TRPCError({ code: "UNAUTHORIZED", message: "Entre para continuar." });
  return next({ ctx: { ...ctx, user: ctx.user } });
});
/** Logado e liberado: cliente com cadastro próprio precisa do ok do Master. */
export const authed = authedAny.use(({ ctx, next }) => {
  if (ctx.user.mustChangePassword) throw new TRPCError({ code: "FORBIDDEN", message: "Troque a senha provisória em Minha conta para continuar." });
  if (ctx.user.role === "cliente" && !ctx.user.approved) throw new TRPCError({ code: "FORBIDDEN", message: "Seu cadastro está aguardando aprovação da equipe." });
  return next();
});
export const staffProcedure = authed.use(({ ctx, next }) => {
  if (!isTeamRole(ctx.user.role)) throw new TRPCError({ code: "FORBIDDEN", message: "Acesso restrito à equipe." });
  return next();
});
export const masterProcedure = authed.use(({ ctx, next }) => {
  if (ctx.user.role !== "master") throw new TRPCError({ code: "FORBIDDEN", message: "Acesso restrito ao Master." });
  return next();
});

export async function audit(actor: string, action: string, entity?: string, entityId?: string | number, meta?: Record<string, unknown>) {
  try { await db.insert(auditLog).values({ actor, action, entity, entityId: entityId != null ? String(entityId) : undefined, meta }); } catch { /* auditoria nunca derruba a operação */ }
}
