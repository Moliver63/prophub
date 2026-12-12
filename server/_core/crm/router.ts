import { z } from "zod";
import { and, asc, desc, eq, inArray, sql, ilike, or, type SQL } from "drizzle-orm";
import { db } from "../../db";
import { crmRecords, crmDatasets, crmImports, hubClients, linkSuggestions, crmSyncQueue, auditLog, partners } from "../../schema";
import { cadastro, consolidateClients, undoConsolidation, mergeClients, undoMerge, updateCadastro, ensureClient, ensureCrmClientRecord, resolveClient, ClientError } from "../clientes";
import { processQueue, retryTask, syncAll } from "./sync";
import { consolidatePartners, mergePartners, undoMergePartners } from "../parceiros";
import crypto from "node:crypto";
import { TRPCError } from "@trpc/server";
import { router, staffProcedure, masterProcedure, audit } from "../trpc";
import { EDITABLE_KINDS, applyEdit } from "../../../shared/crmsync";
import { nameOf } from "../../../shared/crmsheet";
import { marketNews } from "./news";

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
    // Base de Clientes: um registro por cliente do cadastro único (os demais ligados ao mesmo cliente ficam como histórico)
    if (input.kind === "client") w.push(sql`not exists (select 1 from crm_records r2 where r2.kind = 'client' and r2.client_id = ${crmRecords.clientId} and r2.id < ${crmRecords.id})`);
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
    // dados cadastrais sempre do cadastro único (fonte única): nome, CPF/CNPJ, e-mail e telefone
    const ids = [...new Set(rows.map((r) => r.clientId).filter((x): x is number => x != null))];
    const cl = ids.length ? await db.select().from(hubClients).where(inArray(hubClients.id, ids)) : [];
    const byId = new Map(cl.map((c) => [c.id, c]));
    const pids = [...new Set(rows.map((r) => r.partnerId).filter((x): x is number => x != null))];
    const pById = new Map((pids.length ? await db.select().from(partners).where(inArray(partners.id, pids)) : []).map((p) => [p.id, p]));
    const view = (r: typeof rows[number]) => {
      const c = r.clientId ? byId.get(r.clientId) : null;
      const data = c && input.kind === "client" ? { ...(r.data as Record<string, any>), ...cadastro(c) } : r.data;
      const p = r.partnerId ? pById.get(r.partnerId) : null;
      return { id: r.id, ref: r.ref, line: r.line, name: c && input.kind === "client" ? c.name : r.name, data, source: r.source, manualKeys: r.manualKeys, updatedBy: r.updatedBy, updatedAt: r.updatedAt, clientId: r.clientId, client: c ? { id: c.id, status: c.status, type: c.type, hasLogin: c.userId != null } : null,
        partner: p ? { id: p.id, name: p.name, active: p.active, roles: p.roles, connectorMode: p.connectorMode } : null };
    };
    return { total: tot.n, rows: rows.map(view), sums };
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
  })).mutation(async ({ input, ctx }) => {
    try {
      // Base de Clientes: nome, CPF/CNPJ, e-mail e telefone pertencem ao cadastro único; o resto é comercial e fica na Base
      const CAD = ["name", "doc", "email", "phone"] as const;
      const cad = Object.fromEntries(Object.entries(input.data).filter(([k]) => (CAD as readonly string[]).includes(k)).map(([k, v]) => [k, v == null ? null : String(v)]));
      const rest = Object.fromEntries(Object.entries(input.data).filter(([k]) => !(CAD as readonly string[]).includes(k)));
      if (input.kind === "client" && input.id) {
        const [cur] = await db.select().from(crmRecords).where(and(eq(crmRecords.id, input.id), eq(crmRecords.kind, "client"))).limit(1);
        if (cur?.clientId) {
          const before = await resolveClient(cur.clientId);
          const after = Object.keys(cad).length ? await updateCadastro(cur.clientId, cad) : before;
          const changed = Object.keys(cad).filter((k) => (before as any)?.[k === "doc" ? "document" : k] !== (after as any)?.[k === "doc" ? "document" : k]);
          let restChanged: string[] = [];
          if (Object.keys(rest).length) {
            const r = applyEdit("client", cur.ref, { ...(cur.data as Record<string, any>), name: after!.name }, cur.manualKeys ?? [], rest);
            restChanged = r.changed;
            if (r.changed.length) await db.update(crmRecords).set({ data: r.data, manualKeys: r.manualKeys, updatedAt: new Date(), updatedBy: ctx.user.email }).where(eq(crmRecords.id, cur.id));
          }
          const all = [...changed, ...restChanged];
          if (all.length) await audit(ctx.user.email, "crm.edit", "client", cur.id, { nome: after!.name, campos: all.join(", "), cliente: cur.clientId });
          return { id: cur.id, changed: all };
        }
      }
      if (input.kind === "client" && !input.id) {
        // cliente novo pela Base: entra no cadastro único; CPF/CNPJ já cadastrado não gera um segundo cliente
        const { parseDoc } = await import("../../../shared/documento");
        const p = parseDoc(cad.doc);
        if (p) { const { clientByDoc } = await import("../clientes"); const same = await clientByDoc(p.key); if (same) throw new TRPCError({ code: "CONFLICT", message: `Já existe cliente com este ${p.kind}: ${same.name}.` }); }
        const { client } = await ensureClient({ name: String(cad.name ?? ""), doc: cad.doc ?? null, email: cad.email ?? null, phone: cad.phone ?? null }, "equipe");
        const r = applyEdit("client", "", {}, [], { ...rest, name: client.name });
        const [row] = await db.insert(crmRecords).values({ kind: "client", ref: `cli:${client.id}`, line: null, name: client.name, data: { ...r.data, ...cadastro(client) }, source: "equipe", manualKeys: r.manualKeys, updatedBy: ctx.user.email, clientId: client.id }).returning();
        await audit(ctx.user.email, "crm.create", "client", row.id, { nome: client.name, cliente: client.id, provisorio: client.status === "provisorio" });
        return { id: row.id, changed: r.changed };
      }
      if (input.id) {
        const [cur] = await db.select().from(crmRecords).where(and(eq(crmRecords.id, input.id), eq(crmRecords.kind, input.kind))).limit(1);
        if (!cur) throw new TRPCError({ code: "NOT_FOUND", message: "Registro não encontrado." });
        const r = applyEdit(input.kind, cur.ref, cur.data as Record<string, any>, cur.manualKeys ?? [], input.data);
        if (!r.changed.length) return { id: cur.id, changed: [] as string[] };
        await db.update(crmRecords).set({ data: r.data, name: nameOf(input.kind, r.data), manualKeys: r.manualKeys, updatedAt: new Date(), updatedBy: ctx.user.email }).where(eq(crmRecords.id, cur.id));
        await audit(ctx.user.email, "crm.edit", input.kind, cur.id, { nome: nameOf(input.kind, r.data), campos: r.changed.join(", ") });
        return { id: cur.id, changed: r.changed };
      }
      const r = applyEdit(input.kind, "", {}, [], input.data);
      const [row] = await db.insert(crmRecords).values({ kind: input.kind, ref: `eq:${crypto.randomBytes(8).toString("hex")}`, line: null, name: nameOf(input.kind, r.data), data: r.data, source: "equipe", manualKeys: r.manualKeys, updatedBy: ctx.user.email }).returning({ id: crmRecords.id });
      await audit(ctx.user.email, "crm.create", input.kind, row.id, { nome: nameOf(input.kind, r.data) });
      return { id: row.id, changed: r.changed };
    } catch (e: any) {
      if (e instanceof TRPCError) throw e;
      throw new TRPCError({ code: "BAD_REQUEST", message: e?.message ?? "Não foi possível salvar." });
    }
  }),

  /* ---------- cadastro único: consolidação, sugestões e mescla ---------- */
  /** Prévia (dryRun) ou execução da consolidação dos cadastros existentes. Só o Master executa. */
  consolidate: masterProcedure.input(z.object({ dryRun: z.boolean() })).mutation(async ({ input, ctx }) => {
    const clientes = await consolidateClients({ dryRun: input.dryRun });
    const parceiros = await consolidatePartners({ dryRun: input.dryRun });
    if (!input.dryRun) await audit(ctx.user.email, "clientes.consolidar", "hub_client", clientes.batch, { clientes, parceiros } as any);
    return { clientes, parceiros };
  }),
  undoConsolidation: masterProcedure.input(z.object({ batch: z.string().min(4).max(40) })).mutation(async ({ input, ctx }) => {
    const r = await undoConsolidation(input.batch);
    await audit(ctx.user.email, "clientes.consolidar.desfazer", "hub_client", input.batch, r);
    return r;
  }),
  /** Possíveis duplicidades (mesmo e-mail, nome ou documento) aguardando decisão. */
  suggestions: staffProcedure.query(async () => {
    const rows = await db.select().from(linkSuggestions).where(eq(linkSuggestions.status, "pendente")).orderBy(desc(linkSuggestions.id)).limit(300);
    const ids = (k: string) => [...new Set(rows.filter((r) => r.kind === k).flatMap((r) => [r.sourceId, r.targetId]))];
    const cl = ids("client").length ? await db.select().from(hubClients).where(inArray(hubClients.id, ids("client"))) : [];
    const pt = ids("partner").length ? await db.select().from(partners).where(inArray(partners.id, ids("partner"))) : [];
    const m = new Map<string, any>([
      ...cl.map((c) => [`client:${c.id}`, { id: c.id, name: c.name, document: c.document, email: c.email, phone: c.phone, status: c.status, origin: c.origin, mergedInto: c.mergedInto, hasLogin: c.userId != null }] as [string, any]),
      ...pt.map((p) => [`partner:${p.id}`, { id: p.id, name: p.name, document: p.document, email: p.email, phone: p.phone, status: p.active ? "ativo" : "inativo", origin: p.origin, mergedInto: p.mergedInto, roles: p.roles }] as [string, any]),
    ]);
    return rows.map((r) => ({ id: r.id, kind: r.kind as "client" | "partner", reason: r.reason, source: m.get(`${r.kind}:${r.sourceId}`), target: m.get(`${r.kind}:${r.targetId}`), createdAt: r.createdAt }))
      .filter((r) => r.source && r.target && r.source.mergedInto == null && r.target.mergedInto == null);
  }),
  rejectSuggestion: masterProcedure.input(z.object({ id: z.number() })).mutation(async ({ input, ctx }) => {
    await db.update(linkSuggestions).set({ status: "recusada", decidedBy: ctx.user.email, decidedAt: new Date() }).where(eq(linkSuggestions.id, input.id));
    await audit(ctx.user.email, "clientes.sugestao.recusar", "link_suggestion", input.id);
    return { ok: true };
  }),
  /** Mescla dois cadastros: tudo do de origem passa para o que fica. Pode ser desfeita pela auditoria. */
  mergeClients: masterProcedure.input(z.object({ kind: z.enum(["client", "partner"]).default("client"), sourceId: z.number(), targetId: z.number() })).mutation(async ({ input, ctx }) => {
    try {
      const log = input.kind === "client" ? await mergeClients(input.sourceId, input.targetId) : await mergePartners(input.sourceId, input.targetId);
      await db.update(linkSuggestions).set({ decidedBy: ctx.user.email }).where(and(eq(linkSuggestions.kind, input.kind), eq(linkSuggestions.sourceId, input.sourceId), eq(linkSuggestions.targetId, input.targetId)));
      const [a] = await db.insert(auditLog).values({ actor: ctx.user.email, action: input.kind === "client" ? "clientes.mesclar" : "parceiros.mesclar", entity: input.kind === "client" ? "hub_client" : "partner", entityId: String(log.targetId), meta: log as any }).returning();
      return { ok: true, auditId: a.id, moved: Object.fromEntries(Object.entries(log.moved).map(([k, v]) => [k, v.length])) };
    } catch (e) { if (e instanceof ClientError) throw new TRPCError({ code: "BAD_REQUEST", message: e.message }); throw e; }
  }),
  undoMerge: masterProcedure.input(z.object({ auditId: z.number() })).mutation(async ({ input, ctx }) => {
    const [a] = await db.select().from(auditLog).where(and(eq(auditLog.id, input.auditId), inArray(auditLog.action, ["clientes.mesclar", "parceiros.mesclar"]))).limit(1);
    if (!a?.meta) throw new TRPCError({ code: "NOT_FOUND", message: "Mescla não encontrada." });
    const [done] = await db.select({ id: auditLog.id }).from(auditLog).where(and(eq(auditLog.action, "clientes.mesclar.desfazer"), eq(auditLog.entityId, String(input.auditId)))).limit(1);
    if (done) throw new TRPCError({ code: "BAD_REQUEST", message: "Esta mescla já foi desfeita." });
    if (a.action === "clientes.mesclar") await undoMerge(a.meta as any); else await undoMergePartners(a.meta as any);
    await audit(ctx.user.email, "clientes.mesclar.desfazer", "audit", input.auditId);
    return { ok: true };
  }),
  /** Mesclas recentes, para desfazer se precisar. */
  merges: masterProcedure.query(async () => {
    const rows = await db.select({ id: auditLog.id, action: auditLog.action, actor: auditLog.actor, at: auditLog.createdAt, meta: auditLog.meta }).from(auditLog).where(inArray(auditLog.action, ["clientes.mesclar", "parceiros.mesclar"])).orderBy(desc(auditLog.id)).limit(30);
    const undone = new Set((await db.select({ e: auditLog.entityId }).from(auditLog).where(eq(auditLog.action, "clientes.mesclar.desfazer"))).map((x) => x.e));
    return rows.map((r) => ({ id: r.id, kind: r.action === "clientes.mesclar" ? "client" : "partner", actor: r.actor, at: r.at, sourceId: (r.meta as any)?.sourceId, targetId: (r.meta as any)?.targetId, undone: undone.has(String(r.id)) }));
  }),

  /* ---------- fila de sincronização ---------- */
  syncQueue: masterProcedure.query(async () => {
    const rows = await db.select().from(crmSyncQueue).where(sql`${crmSyncQueue.status} <> 'feito'`).orderBy(desc(crmSyncQueue.updatedAt)).limit(100);
    const [ok] = await db.select({ n: sql<number>`count(*)::int` }).from(crmSyncQueue).where(eq(crmSyncQueue.status, "feito"));
    return { pending: rows, resolved: ok.n };
  }),
  retrySync: masterProcedure.input(z.object({ id: z.number() })).mutation(async ({ input, ctx }) => {
    const r = await retryTask(input.id);
    await audit(ctx.user.email, "crm.sync.reprocessar", "crm_sync_queue", input.id, { status: r?.status });
    return r;
  }),
  runSync: masterProcedure.mutation(async ({ ctx }) => {
    const q = await processQueue(); const all = await syncAll();
    await audit(ctx.user.email, "crm.sync.reconciliar", "crm", undefined, { ...all, fila: q.processed });
    return { ...all, queueProcessed: q.processed };
  }),
  /** Só o Master, e só o que a própria equipe criou (planilha volta na reimportação; o do site segue a demanda). */
  remove: masterProcedure.input(z.object({ id: z.number().int() })).mutation(async ({ input, ctx }) => {
    const [cur] = await db.select().from(crmRecords).where(eq(crmRecords.id, input.id)).limit(1);
    if (!cur) throw new TRPCError({ code: "NOT_FOUND", message: "Registro não encontrado." });
    if (cur.source !== "equipe") throw new TRPCError({ code: "BAD_REQUEST", message: cur.source === "site" ? "Registro do site segue a demanda: encerre ou marque como perdida por lá." : "Registro da planilha volta na próxima importação. Corrija na planilha ou edite aqui." });
    await db.delete(crmRecords).where(eq(crmRecords.id, cur.id));
    await audit(ctx.user.email, "crm.remove", cur.kind, cur.id, { nome: cur.name });
    return { ok: true };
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
