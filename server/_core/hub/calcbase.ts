/**
 * Base de cálculo: torna editáveis, pelo Master e por quem ele autorizar, os percentuais que o site já usa.
 * Fica em app_settings (chave calc_base) com número de versão; cada gravação entra em calc_base_history
 * com o antes e o depois de cada campo. A conta do site não muda: campo vazio vale o valor de hoje.
 * A repartição (fatias e parceiros) fica guardada no fechamento só como informação (closings.economics.calcSplit).
 * Regras puras em shared/calcbase.ts.
 */
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "../../db";
import { appSettings, calcBaseHistory, partners, users } from "../../schema";
import { audit, router, staffProcedure, masterProcedure } from "../trpc";
import { baseError, calcSplit, diffBase, effectiveDefaultSpread, normalizeBase, PTAX_REFERENCES, CURRENT_DEFAULTS, type CalcBase, type SplitOutcome } from "../../../shared/calcbase";
import { getReferenceQuote } from "../integrations/ptax";
import { TEAM_ROLES } from "../../../shared/staff";

const KEY = "calc_base";
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type User = typeof users.$inferSelect;

export const canEditCalcBase = (u: Pick<User, "role" | "canEditCalcBase">) => u.role === "master" || (u.canEditCalcBase === true && (TEAM_ROLES as readonly string[]).includes(u.role));

interface Stored { base: CalcBase; version: number; updatedBy: string | null; updatedAt: Date | null }
const readStored = (row: { value: unknown; updatedBy: string | null; updatedAt: Date | null } | undefined): Stored => {
  const v = (row?.value ?? {}) as { base?: unknown; version?: unknown };
  return { base: normalizeBase(v.base), version: Number(v.version) || 0, updatedBy: row?.updatedBy ?? null, updatedAt: row?.updatedAt ?? null };
};

export async function loadCalcBase(tx: Tx | typeof db = db): Promise<Stored> {
  const [row] = await tx.select().from(appSettings).where(eq(appSettings.key, KEY)).limit(1);
  return readStored(row);
}

/** Spread padrão da simulação automática (instituição sem spread próprio). Sem base ou campo vazio: 1%, como hoje. */
export async function defaultSpreadPct(): Promise<number> {
  const { base } = await loadCalcBase().catch(() => ({ base: normalizeBase({}) }));
  return effectiveDefaultSpread(base);
}

/** PTAX de referência da consulta de câmbio, conforme a base (a do dia, como hoje, quando não escolhida). */
export async function referenceQuote(currency: string) {
  const { base } = await loadCalcBase().catch(() => ({ base: normalizeBase({}) }));
  return getReferenceQuote(currency, base.ptaxReference);
}

/** % do spread que o banco repassa à Propósito, da Base de cálculo. null: não cadastrado. */
export async function bankSharePct(partnerId: number | null | undefined, tx: Tx | typeof db = db): Promise<number | null> {
  if (partnerId == null) return null;
  return (await loadCalcBase(tx)).base.institutions[String(partnerId)]?.bankSharePct ?? null;
}

/** Repartição de uma operação dentro da transação do fechamento. Base incompleta: devolve o aviso, nunca usa padrão. */
export async function splitForClosingTx(tx: Tx, a: { spread: number; institutionId: number | null; institutionName?: string; partnerId?: number | null }): Promise<SplitOutcome> {
  const { base, version } = await loadCalcBase(tx);
  let partnerName: string | undefined;
  if (a.partnerId != null) { const [p] = await tx.select({ name: partners.name }).from(partners).where(eq(partners.id, a.partnerId)).limit(1); partnerName = p?.name; }
  return calcSplit(base, { spread: a.spread, institutionId: a.institutionId, institutionName: a.institutionName, partnerId: a.partnerId ?? null, partnerName, baseVersion: version });
}

const allowed = staffProcedure.use(({ ctx, next }) => {
  if (!canEditCalcBase(ctx.user)) throw new TRPCError({ code: "FORBIDDEN", message: "A Base de cálculo é só do Master e de quem ele autorizar." });
  return next();
});

const pctIn = z.number().min(0).max(100).nullable();
const baseInput = z.object({
  defaultSpreadPct: z.number().min(0).max(99.99).nullable(),
  houseTaxPct: pctIn, baseDiscountPct: pctIn,
  slice1Label: z.string().trim().min(1).max(60), slice1Pct: pctIn,
  slice2Label: z.string().trim().min(1).max(60), slice2Pct: pctIn,
  slice2Shares: z.array(z.object({ label: z.string().trim().min(1).max(60), pct: z.number().gt(0).max(100) })).max(10),
  institutions: z.record(z.string().regex(/^\d+$/), z.object({ bankSharePct: pctIn, feeBrl: z.number().min(0).max(1e7).nullable() })),
  partners: z.record(z.string().regex(/^\d+$/), z.object({ commissionPct: pctIn, retentionPct: pctIn })),
  ptaxReference: z.enum(PTAX_REFERENCES),
});

async function cadastro() {
  const rows = await db.select({ id: partners.id, name: partners.name, roles: partners.roles, config: partners.config, active: partners.active }).from(partners).orderBy(partners.name);
  const real = rows.filter((p) => (p.config as any)?.house !== true);
  return {
    institutions: real.filter((p) => (p.roles ?? []).includes("instituicao")).map((p) => ({ id: p.id, name: p.name, active: p.active })),
    partners: real.filter((p) => (p.roles ?? []).includes("parceiro_b2b")).map((p) => ({ id: p.id, name: p.name, active: p.active })),
  };
}

export const calcBaseRouter = router({
  get: allowed.query(async ({ ctx }) => {
    const s = await loadCalcBase();
    return { ...s, cadastro: await cadastro(), current: CURRENT_DEFAULTS, isMaster: ctx.user.role === "master" };
  }),

  save: allowed.input(z.object({ base: baseInput, expectedVersion: z.number().int().min(0) })).mutation(async ({ input, ctx }) => {
    const next = normalizeBase(input.base);
    const err = baseError(next);
    if (err) throw new TRPCError({ code: "BAD_REQUEST", message: err });
    const out = await db.transaction(async (tx) => {
      const [row] = await tx.select().from(appSettings).where(eq(appSettings.key, KEY)).limit(1).for("update");
      const cur = readStored(row);
      if (cur.version !== input.expectedVersion) throw new TRPCError({ code: "CONFLICT", message: `A base foi alterada por ${cur.updatedBy ?? "outra pessoa"} enquanto você editava. Recarregue a página para ver a versão atual.` });
      const changes = diffBase(cur.base, next);
      if (!changes.length) return { version: cur.version, changes };
      const version = cur.version + 1;
      const value = { base: next, version };
      if (row) await tx.update(appSettings).set({ value, updatedBy: ctx.user.email, updatedAt: new Date() }).where(eq(appSettings.key, KEY));
      else await tx.insert(appSettings).values({ key: KEY, value, updatedBy: ctx.user.email });
      await tx.insert(calcBaseHistory).values({ version, changedBy: ctx.user.email, changes, snapshot: next as any });
      return { version, changes };
    });
    if (out.changes.length) await audit(ctx.user.email, "calc_base.save", "app_settings", KEY, { version: out.version, fields: out.changes.map((c) => c.field) });
    return { version: out.version, changed: out.changes.length };
  }),

  history: allowed.input(z.object({ limit: z.number().int().min(1).max(200).default(50) }).optional()).query(async ({ input }) =>
    db.select({ id: calcBaseHistory.id, version: calcBaseHistory.version, changedBy: calcBaseHistory.changedBy, changedAt: calcBaseHistory.changedAt, changes: calcBaseHistory.changes })
      .from(calcBaseHistory).orderBy(desc(calcBaseHistory.version)).limit(input?.limit ?? 50)),

  /** Simulação na própria tela, para conferir a base antes de valer nas operações. Não grava nada. */
  simulate: allowed.input(z.object({ spread: z.number().min(-1e9).max(1e9), institutionId: z.number().int(), partnerId: z.number().int().nullable(), base: baseInput.optional() })).query(async ({ input }) => {
    const { base, version } = await loadCalcBase();
    const b = input.base ? normalizeBase(input.base) : base;
    const c = await cadastro();
    return calcSplit(b, { spread: input.spread, institutionId: input.institutionId, institutionName: c.institutions.find((i) => i.id === input.institutionId)?.name, partnerId: input.partnerId, partnerName: c.partners.find((p) => p.id === input.partnerId)?.name, baseVersion: input.base ? null : version });
  }),

  editors: masterProcedure.query(async () =>
    db.select({ id: users.id, name: users.name, email: users.email, role: users.role, canEditCalcBase: users.canEditCalcBase })
      .from(users).where(and(inArray(users.role, [...TEAM_ROLES].filter((r) => r !== "master")), eq(users.active, true))).orderBy(users.name)),

  setEditor: masterProcedure.input(z.object({ userId: z.number().int(), allow: z.boolean() })).mutation(async ({ input, ctx }) => {
    const [t] = await db.select().from(users).where(eq(users.id, input.userId)).limit(1);
    if (!t || !(TEAM_ROLES as readonly string[]).includes(t.role) || t.role === "master") throw new TRPCError({ code: "BAD_REQUEST", message: "Escolha uma pessoa da equipe (o Master já tem acesso)." });
    await db.update(users).set({ canEditCalcBase: input.allow }).where(eq(users.id, t.id));
    await audit(ctx.user.email, "calc_base.editor", "user", t.id, { before: t.canEditCalcBase, after: input.allow });
    return { ok: true };
  }),
});
