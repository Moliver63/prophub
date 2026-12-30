import { z } from "zod";
import { and, asc, desc, eq, sql, ilike, or, type SQL } from "drizzle-orm";
import { db } from "../../db";
import { crmRecords, crmDatasets, crmImports, auditLog, demands, hubClients, inquiries } from "../../schema";
import { getLayerSettings } from "../layers";
import { demandDoc, type DemandLike } from "../../../shared/crmsync";
import { peopleByDoc } from "../../../shared/layers";
import crypto from "node:crypto";
import { TRPCError } from "@trpc/server";
import { router, staffProcedure, masterProcedure, audit } from "../trpc";
import { EDITABLE_KINDS, applyEdit, removeBlock } from "../../../shared/crmsync";
import { nameOf } from "../../../shared/crmsheet";
import { marketNews } from "./news";
import { touchesClosedFx } from "../../../shared/fxbank";
import { manualFxGate } from "../hub/bank";

const KINDS = ["client", "pipe", "cambio", "other", "contact", "partner", "partner_access", "referral", "institution", "position", "position_asset"] as const;
/** Campos pelos quais a tela pode filtrar. Lista fechada: o nome vai para o SQL. */
const FILTER_KEYS = ["area", "stage", "side", "currency", "product", "origin", "status", "type", "bank", "company", "year", "owner", "contract"] as const;

export const crmRouter = router({
  news: staffProcedure.query(() => marketNews()),

  overview: staffProcedure.query(async () => {
    const rows: any = await db.execute(sql`select kind, count(*)::int as n from crm_records group by kind`);
    const counts: Record<string, number> = {};
    for (const r of rows.rows ?? rows) counts[r.kind] = r.n;
    const [last] = await db.select().from(crmImports).orderBy(desc(crmImports.id)).limit(1);
    return { counts, last: last ? { at: last.createdAt, source: last.source, actor: last.actor } : null };
  }),

  list: staffProcedure.input(z.object({
    kind: z.enum(KINDS),
    q: z.string().trim().max(120).optional(),
    filters: z.partialRecord(z.enum(FILTER_KEYS), z.string().max(80)).optional(),
    from: z.string().max(10).optional(), to: z.string().max(10).optional(),
    /** yes: só linhas com data real (fechadas). no: PIPE, FECHADO sem data e outros textos. */
    dated: z.enum(["yes", "no"]).optional(),
    offset: z.number().int().min(0).default(0),
    limit: z.number().int().min(1).max(500).default(50),
  })).query(async ({ input }) => {
    const w: SQL[] = [eq(crmRecords.kind, input.kind)];
    if (input.q) { const like = `%${input.q.replace(/[%_]/g, "")}%`; w.push(or(ilike(crmRecords.name, like), sql`${crmRecords.data}::text ilike ${like}`)!); }
    for (const [k, v] of Object.entries(input.filters ?? {})) {
      if (!v) continue;
      if (k === "year") w.push(sql`left(${crmRecords.data}->>'date', 4) = ${v}`);
      else w.push(sql`${crmRecords.data}->>${k} = ${v}`);
    }
    if (input.dated === "yes") w.push(sql`${crmRecords.data}->>'date' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}'`);
    if (input.dated === "no") w.push(sql`coalesce(${crmRecords.data}->>'date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}'`);
    if (input.from) w.push(sql`${crmRecords.data}->>'date' >= ${input.from}`);
    if (input.to) w.push(sql`${crmRecords.data}->>'date' <= ${input.to}`);
    const where = and(...w);
    const order = input.kind === "cambio" || input.kind === "other" ? [sql`(case when ${crmRecords.data}->>'date' ~ '^[0-9]{4}-' then ${crmRecords.data}->>'date' end) desc nulls last`, desc(crmRecords.line)] : [asc(crmRecords.line), asc(crmRecords.id)];
    const [tot] = await db.select({ n: sql<number>`count(*)::int` }).from(crmRecords).where(where);
    const rows = await db.select().from(crmRecords).where(where).orderBy(...order).limit(input.limit).offset(input.offset);
    // Totais do filtro (soma em reais) para câmbio e demais operações.
    let sums: Record<string, number> | null = null;
    if (input.kind === "cambio" || input.kind === "other") {
      const f: any = await db.execute(sql`select coalesce(sum((data->>'total')::float) filter (where jsonb_typeof(data->'total')='number'),0) as total, coalesce(sum((data->>'net')::float) filter (where jsonb_typeof(data->'net')='number'),0) as net, coalesce(sum((data->>'gross')::float) filter (where jsonb_typeof(data->'gross')='number'),0) as gross from crm_records where ${where}`);
      const r = (f.rows ?? f)[0]; sums = { total: Number(r.total), net: Number(r.net), gross: Number(r.gross) };
    }
    return { total: tot.n, rows: rows.map((r) => ({ id: r.id, ref: r.ref, line: r.line, name: r.name, data: r.data, source: r.source, manualKeys: r.manualKeys, updatedBy: r.updatedBy, updatedAt: r.updatedAt })), sums };
  }),

  /** Pessoa de cada cartão do Pipeline, pelo CPF ou CNPJ e, sem documento, pelo que foi marcado no pedido. Devolve só PF ou PJ por cartão, nunca o documento. Camadas desligadas: vazio. */
  pipePeople: staffProcedure.query(async () => {
    if (!(await getLayerSettings()).on) return {};
    const cards = await db.select({ id: crmRecords.id, ref: crmRecords.ref, name: crmRecords.name }).from(crmRecords).where(eq(crmRecords.kind, "pipe"));
    const base = await db.select({ name: crmRecords.name, doc: sql<string | null>`${crmRecords.data}->>'doc'` }).from(crmRecords).where(eq(crmRecords.kind, "client"));
    const hub = await db.select({ id: hubClients.id, name: hubClients.name, doc: hubClients.document }).from(hubClients);
    const ds = await db.select({ id: demands.id, payload: demands.payload, profile: demands.profile }).from(demands);
    const is = await db.select({ id: inquiries.id, clientId: inquiries.clientId, params: inquiries.params }).from(inquiries);
    const docs = new Map<string, string | null>(); const marked = new Map<string, unknown>(); const hubDoc = new Map(hub.map((h) => [h.id, h.doc]));
    for (const d of ds) { docs.set(`site:demand:${d.id}`, demandDoc(d as unknown as DemandLike)); marked.set(`site:demand:${d.id}`, d.profile); }
    for (const i of is) { docs.set(`site:inquiry:${i.id}`, hubDoc.get(i.clientId) ?? null); marked.set(`site:inquiry:${i.id}`, i.params?.profile); }
    return peopleByDoc(cards.map((c) => ({ ...c, doc: docs.get(c.ref), marked: marked.get(c.ref) })), [...base, ...hub]);
  }),

  facets: staffProcedure.input(z.object({ kind: z.enum(KINDS), key: z.enum(FILTER_KEYS) })).query(async ({ input }) => {
    const r: any = input.key === "year"
      ? await db.execute(sql`select distinct left(data->>'date',4) as v from crm_records where kind=${input.kind} and data->>'date' ~ '^[0-9]{4}-' order by 1 desc`)
      : await db.execute(sql`select distinct data->>${input.key} as v from crm_records where kind=${input.kind} and data->>${input.key} is not null order by 1 limit 200`);
    return (r.rows ?? r).map((x: any) => String(x.v)).filter(Boolean) as string[];
  }),

  dataset: staffProcedure.input(z.object({ key: z.string().max(40) })).query(async ({ input }) => {
    const [d] = await db.select().from(crmDatasets).where(eq(crmDatasets.key, input.key)).limit(1);
    return d ? { payload: d.payload, source: d.source, importedAt: d.importedAt } : null;
  }),

  /** Equipe cria ou edita um registro da Base CRM. Os campos digitados ficam protegidos da reimportação da planilha. */
  save: staffProcedure.input(z.object({
    kind: z.enum(EDITABLE_KINDS), id: z.number().int().optional(),
    data: z.record(z.string().max(40), z.union([z.string().max(4000), z.number(), z.null()])),
    /** motivo, exigido do Master ao criar ou alterar câmbio já fechado */
    reason: z.string().trim().max(300).optional(),
  })).mutation(async ({ input, ctx }) => {
    const guard = async (before: Record<string, any>, after: Record<string, any>, changed: string[]) => {
      if (input.kind !== "cambio" || !touchesClosedFx(before, after, changed)) return;
      const block = await manualFxGate(ctx.user.role, input.reason);
      if (block) throw new TRPCError({ code: ctx.user.role === "master" ? "BAD_REQUEST" : "FORBIDDEN", message: block });
    };
    // câmbio guarda na auditoria o valor de antes e o de depois de cada campo
    const diff = (before: Record<string, any>, after: Record<string, any>, changed: string[]) => input.kind !== "cambio" ? {} : { motivo: input.reason || null, valores: Object.fromEntries(changed.map((k) => [k, { antes: before[k] ?? null, depois: after[k] ?? null }])) };
    try {
      if (input.id) {
        const [cur] = await db.select().from(crmRecords).where(and(eq(crmRecords.id, input.id), eq(crmRecords.kind, input.kind))).limit(1);
        if (!cur) throw new TRPCError({ code: "NOT_FOUND", message: "Registro não encontrado." });
        const r = applyEdit(input.kind, cur.ref, cur.data as Record<string, any>, cur.manualKeys ?? [], input.data);
        if (!r.changed.length) return { id: cur.id, changed: [] as string[] };
        await guard(cur.data as Record<string, any>, r.data, r.changed);
        await db.update(crmRecords).set({ data: r.data, name: nameOf(input.kind, r.data), manualKeys: r.manualKeys, updatedAt: new Date(), updatedBy: ctx.user.email }).where(eq(crmRecords.id, cur.id));
        await audit(ctx.user.email, "crm.edit", input.kind, cur.id, { nome: nameOf(input.kind, r.data), campos: r.changed.join(", "), ...diff(cur.data as Record<string, any>, r.data, r.changed) });
        return { id: cur.id, changed: r.changed };
      }
      const r = applyEdit(input.kind, "", {}, [], input.data);
      await guard({}, r.data, r.changed);
      const [row] = await db.insert(crmRecords).values({ kind: input.kind, ref: `eq:${crypto.randomBytes(8).toString("hex")}`, line: null, name: nameOf(input.kind, r.data), data: r.data, source: "equipe", manualKeys: r.manualKeys, updatedBy: ctx.user.email }).returning({ id: crmRecords.id });
      await audit(ctx.user.email, "crm.create", input.kind, row.id, { nome: nameOf(input.kind, r.data), ...diff({}, r.data, r.changed) });
      return { id: row.id, changed: r.changed };
    } catch (e: any) {
      if (e instanceof TRPCError) throw e;
      throw new TRPCError({ code: "BAD_REQUEST", message: e?.message ?? "Não foi possível salvar." });
    }
  }),
  /**
   * Só o Master. Exclui o que a equipe criou e, em Câmbios, também o que veio da planilha (regra em removeBlock).
   * O registro completo vai para a auditoria na mesma transação: se a auditoria falhar, nada é excluído.
   */
  remove: masterProcedure.input(z.object({ id: z.number().int() })).mutation(async ({ input, ctx }) => {
    return db.transaction(async (tx) => {
      const [cur] = await tx.select().from(crmRecords).where(eq(crmRecords.id, input.id)).limit(1).for("update");
      if (!cur) throw new TRPCError({ code: "NOT_FOUND", message: "Registro não encontrado." });
      const block = removeBlock(cur.kind, cur.source);
      if (block) throw new TRPCError({ code: "BAD_REQUEST", message: block });
      await tx.insert(auditLog).values({ actor: ctx.user.email, action: "crm.remove", entity: cur.kind, entityId: String(cur.id), meta: { nome: cur.name, perfil: ctx.user.role, registro: cur } });
      await tx.delete(crmRecords).where(eq(crmRecords.id, cur.id));
      return { ok: true };
    });
  }),
  /** Posições mensais agregadas por cliente (MFO). */
  positions: staffProcedure.input(z.object({ q: z.string().trim().max(120).optional() })).query(async ({ input }) => {
    const w = [eq(crmRecords.kind, "position")];
    if (input.q) w.push(sql`${crmRecords.data}::text ilike ${"%" + input.q.replace(/[%_]/g, "") + "%"}`);
    const rows = await db.select().from(crmRecords).where(and(...w)).orderBy(asc(crmRecords.line));
    const by = new Map<string, { name: string; origins: Set<string>; values: (number | null)[] }>();
    for (const r of rows) {
      const d = r.data as any; const key = String(d.name ?? "").trim().toUpperCase();
      const cur = by.get(key) ?? { name: d.name, origins: new Set<string>(), values: (d.values as unknown[]).map(() => null as number | null) };
      if (d.origin) cur.origins.add(d.origin);
      (d.values as unknown[]).forEach((v, i) => { if (typeof v === "number" && Number.isFinite(v)) cur.values[i] = (cur.values[i] ?? 0) + v; });
      by.set(key, cur);
    }
    return [...by.values()].map((c) => ({ name: c.name, origins: [...c.origins], values: c.values }));
  }),
});
