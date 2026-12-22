import { z } from "zod";
import { eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { db } from "../db";
import { appSettings } from "../schema";
import { router, masterProcedure, audit } from "./trpc";
import { normalizePartnership, parseCapitalTable, parseRatingTable, type PartnershipData } from "../../shared/partnership";

/**
 * Partnership dos sócios: histórico de ratings e composição acionária, só para o Master.
 * Dados de pessoas ficam no banco (app_settings "partnership"), nunca no código. As regras do modelo estão em shared/partnership.ts.
 */
const KEY = "partnership";
const TEXT_MAX = 40_000;

async function load(): Promise<PartnershipData> {
  const [row] = await db.select().from(appSettings).where(eq(appSettings.key, KEY)).limit(1);
  return normalizePartnership(row?.value);
}
async function store(value: PartnershipData, by: string) {
  await db.insert(appSettings).values({ key: KEY, value, updatedBy: by, updatedAt: new Date() })
    .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedBy: by, updatedAt: new Date() } });
}

export const partnershipRouter = router({
  get: masterProcedure.query(() => load()),
  /** Confere a tabela colada sem gravar. */
  preview: masterProcedure.input(z.object({ table: z.enum(["ratings", "capital"]), text: z.string().max(TEXT_MAX) })).mutation(({ input }) =>
    input.table === "ratings" ? parseRatingTable(input.text) : parseCapitalTable(input.text)),
  save: masterProcedure.input(z.object({ table: z.enum(["ratings", "capital"]), text: z.string().max(TEXT_MAX) })).mutation(async ({ input, ctx }) => {
    const parsed = input.table === "ratings" ? parseRatingTable(input.text) : parseCapitalTable(input.text);
    if (!parsed.ok) throw new TRPCError({ code: "BAD_REQUEST", message: parsed.error });
    const cur = await load();
    const stamp = { updatedAt: new Date().toISOString(), updatedBy: ctx.user.email };
    const next: PartnershipData = input.table === "ratings" ? { ...cur, ratings: { ...(parsed.value as any), ...stamp } } : { ...cur, capital: { ...(parsed.value as any), ...stamp } };
    await store(next, ctx.user.email);
    // Auditoria sem nomes nem percentuais: só o tamanho do que foi gravado.
    const v = parsed.value as any;
    await audit(ctx.user.email, `partnership.save_${input.table}`, "partnership", input.table, input.table === "ratings" ? { socios: v.partners.length, semestres: v.semesters.length } : { linhas: v.rows.length, colunas: v.columns.length });
    return next;
  }),
  clear: masterProcedure.input(z.object({ table: z.enum(["ratings", "capital"]) })).mutation(async ({ input, ctx }) => {
    const cur = await load();
    delete cur[input.table];
    await store(cur, ctx.user.email);
    await audit(ctx.user.email, `partnership.clear_${input.table}`, "partnership", input.table);
    return cur;
  }),
});
