/**
 * Cadastro único de clientes.
 *
 * Fonte única dos dados cadastrais (nome, CPF/CNPJ, e-mail, telefone): a tabela hub_clients.
 * - A conta de login (users) continua separada e aponta para um ou mais clientes (PF e PJ podem dividir e-mail).
 * - A Base de Clientes do CRM é a visão comercial: cada registro aponta para o cliente (crm_records.client_id)
 *   e mostra os dados cadastrais lidos daqui. Editar na Base grava aqui.
 * - Identidade = CPF/CNPJ válido. Sem documento, o cadastro é provisório.
 * - Nada é unido sozinho por nome ou e-mail: coincidências viram sugestão (link_suggestions) para o Master decidir.
 */
import crypto from "node:crypto";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "../db";
import { alertRules, closings, consents, crmRecords, dataFlows, demands, hubClients, inquiries, linkSuggestions, operations } from "../schema";
import { parseDoc, docError, formatDoc } from "../../shared/documento";
import { nameOf } from "../../shared/crmsheet";
import { closingToClient } from "../../shared/crmsync";

export type Client = typeof hubClients.$inferSelect;
export class ClientError extends Error {}

const clean = (v: unknown) => { const s = String(v ?? "").trim(); return s ? s : null; };
const lower = (v: unknown) => clean(v)?.toLowerCase() ?? null;

/** Segue a mescla até o cadastro que ficou. */
export async function resolveClient(id: number): Promise<Client | null> {
  let cur: Client | undefined; let guard = 0; let next: number | null = id;
  while (next != null && guard++ < 10) { [cur] = await db.select().from(hubClients).where(eq(hubClients.id, next)).limit(1); next = cur?.mergedInto ?? null; }
  return cur ?? null;
}

export async function clientByDoc(doc: unknown): Promise<Client | null> {
  const p = parseDoc(doc); if (!p) return null;
  const [c] = await db.select().from(hubClients).where(eq(hubClients.documentKey, p.key)).limit(1);
  if (c) return resolveClient(c.id);
  // cadastro antigo com o documento só como texto (antes da consolidação): mesmo CPF/CNPJ é o mesmo cliente.
  // O mais antigo vira o dono do documento; os demais com o mesmo número viram sugestão na consolidação.
  const [old] = await db.select().from(hubClients).where(and(isNull(hubClients.documentKey), isNull(hubClients.mergedInto), sql`regexp_replace(upper(coalesce(${hubClients.document}, '')), '[^0-9A-Z]', '', 'g') = ${p.key}`)).orderBy(hubClients.id).limit(1);
  if (!old) return null;
  try { await db.update(hubClients).set({ documentKey: p.key, document: formatDoc(p.key), status: "ativo", type: p.kind === "CNPJ" ? "PJ" : "PF" }).where(eq(hubClients.id, old.id)); }
  catch { const [again] = await db.select().from(hubClients).where(eq(hubClients.documentKey, p.key)).limit(1); return again ? resolveClient(again.id) : null; }
  return { ...old, documentKey: p.key, document: formatDoc(p.key), status: "ativo", type: p.kind === "CNPJ" ? "PJ" : "PF" };
}

/** Registra possível duplicidade por e-mail ou nome. Não une nada. */
async function suggestFor(c: Client) {
  const conds = [];
  if (c.email) conds.push({ reason: "email", where: sql`lower(${hubClients.email}) = ${c.email.toLowerCase()}` });
  if (c.name) conds.push({ reason: "nome", where: sql`upper(trim(${hubClients.name})) = ${c.name.trim().toUpperCase()}` });
  for (const k of conds) {
    const others = await db.select({ id: hubClients.id }).from(hubClients).where(and(k.where, isNull(hubClients.mergedInto), sql`${hubClients.id} <> ${c.id}`)).limit(5);
    for (const o of others) {
      // o mais antigo fica; o novo é o que pode sair na mescla
      const [source, target] = c.id > o.id ? [c.id, o.id] : [o.id, c.id];
      // mesmo par por mais de um motivo: um registro só, com os motivos juntos ("email, nome")
      await db.insert(linkSuggestions).values({ kind: "client", sourceId: source, targetId: target, reason: k.reason })
        .onConflictDoUpdate({ target: [linkSuggestions.kind, linkSuggestions.sourceId, linkSuggestions.targetId], set: { reason: sql`case when position(${k.reason} in ${linkSuggestions.reason}) > 0 then ${linkSuggestions.reason} else ${linkSuggestions.reason} || ', ' || ${k.reason} end` } });
    }
  }
}

export interface ClientInput { name: string; doc?: string | null; email?: string | null; phone?: string | null; type?: "PF" | "PJ" | null; userId?: number | null; advisorId?: number | null }

/**
 * Devolve o cliente dono deste documento ou cria um novo.
 * Documento válido: o mesmo CPF/CNPJ sempre devolve o mesmo cliente (e completa campos vazios).
 * Sem documento: cria cadastro provisório e registra sugestões se o e-mail ou o nome já existirem.
 */
export async function ensureClient(inp: ClientInput, origin: string, batch: string | null = null): Promise<{ client: Client; created: boolean }> {
  const name = clean(inp.name); if (!name) throw new ClientError("Informe o nome do cliente.");
  const err = docError(inp.doc); if (err) throw new ClientError(err);
  const p = parseDoc(inp.doc);
  if (p) {
    const found = await clientByDoc(p.key);
    if (found) {
      const fill: Partial<Client> = {};
      if (!found.email && lower(inp.email)) fill.email = lower(inp.email);
      if (!found.phone && clean(inp.phone)) fill.phone = clean(inp.phone);
      if (!found.userId && inp.userId) fill.userId = inp.userId;
      if (!found.advisorId && inp.advisorId) fill.advisorId = inp.advisorId;
      if (Object.keys(fill).length) await db.update(hubClients).set(fill).where(eq(hubClients.id, found.id));
      return { client: { ...found, ...fill }, created: false };
    }
  }
  const type = inp.type ?? (p?.kind === "CNPJ" ? "PJ" : "PF");
  const values = { name, type, document: p ? formatDoc(p.key) : clean(inp.doc), documentKey: p?.key ?? null, status: p ? "ativo" : "provisorio", email: lower(inp.email), phone: clean(inp.phone), userId: inp.userId ?? null, advisorId: inp.advisorId ?? null, origin, batch };
  let c: Client;
  try { [c] = await db.insert(hubClients).values(values).returning(); }
  catch (e: any) {
    // corrida: outro pedido gravou o mesmo documento um instante antes
    if (p && /unique|duplicate/i.test(String(e?.message))) { const again = await clientByDoc(p.key); if (again) return { client: again, created: false }; }
    throw e;
  }
  await suggestFor(c);
  return { client: c, created: true };
}

/** Garante o registro do cliente na Base de Clientes do CRM, apontando para o cadastro único. */
export async function ensureCrmClientRecord(c: Client, source: "site" | "equipe" = "site", extra: Record<string, any> = {}) {
  const [cur] = await db.select({ id: crmRecords.id }).from(crmRecords).where(and(eq(crmRecords.kind, "client"), eq(crmRecords.clientId, c.id))).limit(1);
  if (cur) return cur.id;
  const data = { ...extra, ...cadastro(c) };
  const [r] = await db.insert(crmRecords).values({ kind: "client", ref: `cli:${c.id}`, line: null, name: nameOf("client", data), data, source, manualKeys: Object.keys(data), updatedBy: source, clientId: c.id }).onConflictDoNothing().returning({ id: crmRecords.id });
  return r?.id ?? null;
}

/** Campos cadastrais como a Base de Clientes mostra. */
export const cadastro = (c: Pick<Client, "name" | "document" | "email" | "phone">) =>
  Object.fromEntries(Object.entries({ name: c.name, doc: c.document, email: c.email, phone: c.phone }).filter(([, v]) => v != null && v !== "")) as Record<string, string>;

/** Edição dos dados cadastrais (vale para o hub, a Base e as propostas). Documento precisa ser válido e não pode ser de outro cliente. */
export async function updateCadastro(clientId: number, f: { name?: string | null; doc?: string | null; email?: string | null; phone?: string | null }) {
  const c = await resolveClient(clientId); if (!c) throw new ClientError("Cliente não encontrado.");
  const set: Partial<Client> = {};
  if (f.name !== undefined) { const n = clean(f.name); if (!n) throw new ClientError("O nome não pode ficar vazio."); set.name = n; }
  if (f.doc !== undefined) {
    const err = docError(f.doc); if (err) throw new ClientError(err);
    const p = parseDoc(f.doc);
    if (p && p.key !== c.documentKey) {
      const other = await clientByDoc(p.key);
      if (other && other.id !== c.id) throw new ClientError(`Este ${p.kind} já pertence ao cliente ${other.name}. Use a mescla em Base e revisão se for a mesma pessoa.`);
    }
    set.document = p ? formatDoc(p.key) : clean(f.doc); set.documentKey = p?.key ?? null; set.status = p ? "ativo" : "provisorio";
    if (p) set.type = p.kind === "CNPJ" ? "PJ" : "PF";
  }
  if (f.email !== undefined) set.email = lower(f.email);
  if (f.phone !== undefined) set.phone = clean(f.phone);
  if (!Object.keys(set).length) return c;
  const [u] = await db.update(hubClients).set(set).where(eq(hubClients.id, c.id)).returning();
  await suggestFor(u);
  return u;
}

/* ---------------- mescla (com desfazer) ---------------- */
const FK_TABLES = { demands, closings, inquiries, operations, alertRules, consents, dataFlows, crmRecords } as const;
type Moved = Record<keyof typeof FK_TABLES, number[]>;

/**
 * Junta o cadastro `sourceId` no `targetId`: tudo que apontava para o de origem passa a apontar para o que fica.
 * Nada é apagado: o de origem fica marcado (merged_into) e sai das listas. Devolve o que foi movido, para desfazer.
 */
export async function mergeClients(sourceId: number, targetId: number) {
  if (sourceId === targetId) throw new ClientError("Escolha dois cadastros diferentes.");
  const [s] = await db.select().from(hubClients).where(eq(hubClients.id, sourceId)).limit(1);
  const t = await resolveClient(targetId);
  if (!s || !t) throw new ClientError("Cadastro não encontrado.");
  if (s.mergedInto) throw new ClientError("Este cadastro já foi mesclado.");
  if (t.id === s.id) throw new ClientError("Escolha dois cadastros diferentes.");
  if (s.documentKey && t.documentKey && s.documentKey !== t.documentKey) throw new ClientError("Os dois cadastros têm CPF/CNPJ diferentes: não são o mesmo cliente.");
  const moved = {} as Moved;
  await db.transaction(async (tx) => {
    for (const [k, table] of Object.entries(FK_TABLES) as [keyof Moved, any][]) {
      const rows = await tx.update(table).set({ clientId: t.id }).where(eq(table.clientId, s.id)).returning({ id: table.id });
      moved[k] = rows.map((r: any) => r.id);
    }
    const fill: Partial<Client> = {};
    if (!t.documentKey && s.documentKey) { fill.document = s.document; fill.documentKey = s.documentKey; fill.status = "ativo"; fill.type = s.type; }
    if (!t.email && s.email) fill.email = s.email;
    if (!t.phone && s.phone) fill.phone = s.phone;
    if (!t.userId && s.userId) fill.userId = s.userId;
    if (!t.advisorId && s.advisorId) fill.advisorId = s.advisorId;
    if (!t.indicatorId && s.indicatorId) fill.indicatorId = s.indicatorId;
    // o documento sai do cadastro de origem antes de ir para o que fica (é único)
    await tx.update(hubClients).set({ mergedInto: t.id, documentKey: null }).where(eq(hubClients.id, s.id));
    if (Object.keys(fill).length) await tx.update(hubClients).set(fill).where(eq(hubClients.id, t.id));
    await tx.update(linkSuggestions).set({ status: "aceita", decidedAt: new Date() }).where(and(eq(linkSuggestions.kind, "client"), eq(linkSuggestions.sourceId, s.id), eq(linkSuggestions.targetId, t.id)));
  });
  return { sourceId: s.id, targetId: t.id, moved, sourceBefore: { documentKey: s.documentKey }, targetBefore: { document: t.document, documentKey: t.documentKey, status: t.status, type: t.type, email: t.email, phone: t.phone, userId: t.userId, advisorId: t.advisorId, indicatorId: t.indicatorId } };
}

/** Desfaz uma mescla com o registro que ela devolveu (guardado na auditoria). */
export async function undoMerge(log: Awaited<ReturnType<typeof mergeClients>>) {
  await db.transaction(async (tx) => {
    await tx.update(hubClients).set({ ...log.targetBefore }).where(eq(hubClients.id, log.targetId));
    await tx.update(hubClients).set({ mergedInto: null, documentKey: log.sourceBefore.documentKey }).where(eq(hubClients.id, log.sourceId));
    for (const [k, ids] of Object.entries(log.moved) as [keyof Moved, number[]][]) {
      if (!ids.length) continue;
      const table: any = FK_TABLES[k];
      await tx.update(table).set({ clientId: log.sourceId }).where(inArray(table.id, ids));
    }
    await tx.update(linkSuggestions).set({ status: "pendente", decidedAt: null, decidedBy: null }).where(and(eq(linkSuggestions.kind, "client"), eq(linkSuggestions.sourceId, log.sourceId), eq(linkSuggestions.targetId, log.targetId)));
  });
}

/* ---------------- consolidação (cadastros existentes) ---------------- */
export interface ConsolidationReport {
  batch: string; dryRun: boolean;
  hubClients: { total: number; documentoValido: number; documentoInvalido: number; duplicadosPorDocumento: number };
  baseCrm: { total: number; vinculadosPorDocumento: number; novosClientes: number; jaVinculados: number };
  semRegistroNaBase: number; fechamentosVinculados: number; demandasVinculadas: number; sugestoes: number;
}

/**
 * Liga o que já existe ao cadastro único, sem apagar nada. Idempotente: rodar de novo só completa o que faltou.
 * 1. Cadastros do hub: preenche a chave do documento quando ele é válido. Documento repetido vira sugestão de mescla.
 * 2. Base de Clientes: cada registro aponta para um cliente. Documento válido encontra o cliente; sem documento cria um provisório.
 * 3. Cliente do hub sem registro na Base ganha um.
 * 4. Fechamentos e demandas fechadas apontam para o cliente.
 */
export async function consolidateClients(opts: { dryRun: boolean }): Promise<ConsolidationReport> {
  const batch = `c${new Date().toISOString().slice(0, 16).replace(/\D/g, "")}-${crypto.randomBytes(2).toString("hex")}`;
  const rep: ConsolidationReport = { batch, dryRun: opts.dryRun, hubClients: { total: 0, documentoValido: 0, documentoInvalido: 0, duplicadosPorDocumento: 0 }, baseCrm: { total: 0, vinculadosPorDocumento: 0, novosClientes: 0, jaVinculados: 0 }, semRegistroNaBase: 0, fechamentosVinculados: 0, demandasVinculadas: 0, sugestoes: 0 };
  const sugBefore = (await db.select({ n: sql<number>`count(*)::int` }).from(linkSuggestions))[0].n;

  // 1
  const hc = await db.select().from(hubClients).where(isNull(hubClients.mergedInto)).orderBy(hubClients.id);
  rep.hubClients.total = hc.length;
  const byKey = new Map<string, number>();
  for (const c of hc) if (c.documentKey) byKey.set(c.documentKey, c.id);
  for (const c of hc) {
    if (c.documentKey) { rep.hubClients.documentoValido++; continue; }
    const p = parseDoc(c.document);
    if (!p) { if (c.document) rep.hubClients.documentoInvalido++; continue; }
    rep.hubClients.documentoValido++;
    const owner = byKey.get(p.key);
    if (owner && owner !== c.id) {
      rep.hubClients.duplicadosPorDocumento++;
      if (!opts.dryRun) await db.insert(linkSuggestions).values({ kind: "client", sourceId: c.id, targetId: owner, reason: "documento" }).onConflictDoNothing();
      continue;
    }
    byKey.set(p.key, c.id);
    if (!opts.dryRun) await db.update(hubClients).set({ documentKey: p.key, document: formatDoc(p.key), status: "ativo", type: p.kind === "CNPJ" ? "PJ" : "PF" }).where(eq(hubClients.id, c.id));
  }

  // 2
  const recs = await db.select().from(crmRecords).where(eq(crmRecords.kind, "client")).orderBy(crmRecords.id);
  rep.baseCrm.total = recs.length;
  for (const r of recs) {
    if (r.clientId) { rep.baseCrm.jaVinculados++; continue; }
    const d = r.data as Record<string, any>;
    const p = parseDoc(d.doc);
    const owner = p ? byKey.get(p.key) : undefined;
    if (owner) {
      rep.baseCrm.vinculadosPorDocumento++;
      if (!opts.dryRun) await db.update(crmRecords).set({ clientId: owner }).where(eq(crmRecords.id, r.id));
      continue;
    }
    rep.baseCrm.novosClientes++;
    if (opts.dryRun) { if (p) byKey.set(p.key, -r.id); continue; }
    const { client } = await ensureClient({ name: String(d.name ?? r.name ?? "Sem nome"), doc: p ? p.key : null, email: d.email, phone: d.phone }, "base_crm", batch);
    if (p) byKey.set(p.key, client.id);
    // documento da planilha que não é válido fica guardado no cadastro como texto, sem virar identidade
    if (!p && clean(d.doc)) await db.update(hubClients).set({ document: clean(d.doc) }).where(eq(hubClients.id, client.id));
    await db.update(crmRecords).set({ clientId: client.id }).where(eq(crmRecords.id, r.id));
  }

  // 3
  const linked = new Set((await db.select({ c: crmRecords.clientId }).from(crmRecords).where(and(eq(crmRecords.kind, "client"), sql`${crmRecords.clientId} is not null`))).map((x) => x.c));
  for (const c of hc) {
    if (linked.has(c.id)) continue;
    rep.semRegistroNaBase++;
    if (!opts.dryRun) { const fresh = await resolveClient(c.id); if (fresh && !fresh.mergedInto) await ensureCrmClientRecord(fresh, "site", { status: "Ativo" }); }
  }

  // 4
  const cls = await db.select().from(closings).where(isNull(closings.clientId));
  for (const c of cls) {
    let cid: number | null = null;
    if (c.inquiryId) { const [i] = await db.select({ c: inquiries.clientId }).from(inquiries).where(eq(inquiries.id, c.inquiryId)).limit(1); cid = i?.c ?? null; }
    if (!cid && c.demandId) { const [d] = await db.select({ c: demands.clientId }).from(demands).where(eq(demands.id, c.demandId)).limit(1); cid = d?.c ?? null; }
    if (!cid) {
      // fechamento lançado no painel: o registro que a sincronização antiga criou para ele tem referência fixa (não é busca por nome)
      const d = c.demandId ? (await db.select().from(demands).where(eq(demands.id, c.demandId)).limit(1))[0] : null;
      const cl = closingToClient(c, d as any);
      const ref = `site:client:${cl.email ?? cl.doc ?? cl.name}`.toLowerCase();
      const [r] = await db.select({ c: crmRecords.clientId }).from(crmRecords).where(and(eq(crmRecords.kind, "client"), eq(crmRecords.ref, ref))).limit(1);
      cid = r?.c ?? null;
    }
    if (!cid) continue;
    rep.fechamentosVinculados++;
    if (!opts.dryRun) {
      await db.update(closings).set({ clientId: cid }).where(eq(closings.id, c.id));
      if (c.demandId) { const u = await db.update(demands).set({ clientId: cid }).where(and(eq(demands.id, c.demandId), isNull(demands.clientId))).returning({ id: demands.id }); rep.demandasVinculadas += u.length; }
    }
  }
  rep.sugestoes = (await db.select({ n: sql<number>`count(*)::int` }).from(linkSuggestions))[0].n - sugBefore;
  return rep;
}

/** Desfaz um lote da consolidação: solta os vínculos e marca os cadastros criados pelo lote como mesclados em nada (fora das listas). */
export async function undoConsolidation(batch: string) {
  const created = await db.select({ id: hubClients.id }).from(hubClients).where(eq(hubClients.batch, batch));
  const ids = created.map((c) => c.id);
  if (!ids.length) return { released: 0 };
  await db.transaction(async (tx) => {
    await tx.update(crmRecords).set({ clientId: null }).where(inArray(crmRecords.clientId, ids));
    await tx.update(closings).set({ clientId: null }).where(inArray(closings.clientId, ids));
    await tx.update(demands).set({ clientId: null }).where(inArray(demands.clientId, ids));
    await tx.update(linkSuggestions).set({ status: "recusada", decidedBy: "desfazer lote" }).where(and(eq(linkSuggestions.kind, "client"), inArray(linkSuggestions.sourceId, ids)));
    await tx.update(hubClients).set({ mergedInto: 0, documentKey: null }).where(inArray(hubClients.id, ids));
  });
  return { released: ids.length };
}
