/**
 * Cadastro único de instituições e parceiros (tabela partners).
 * A aba Parceiros do CRM é a visão comercial: cada Parceiro B2B e cada Instituição da Base aponta para um
 * cadastro aqui (crm_records.partner_id). Condições operacionais (spread, tarifas, prazos, conector, comissões)
 * ficam só no cadastro único. Identidade = CNPJ/CPF válido; sem documento nada é unido sozinho pelo nome.
 */
import crypto from "node:crypto";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "../db";
import { closings, commissionRules, commissions, crmRecords, hubClients, linkSuggestions, offers, partners, proposalVersions } from "../schema";
import { parseDoc, formatDoc } from "../../shared/documento";
import { ClientError } from "./clientes";

type Partner = typeof partners.$inferSelect;
const norm = (v: unknown) => String(v ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toUpperCase().replace(/\s+/g, " ");

async function resolvePartner(id: number): Promise<Partner | null> {
  let cur: Partner | undefined; let next: number | null = id; let guard = 0;
  while (next != null && next !== 0 && guard++ < 10) { [cur] = await db.select().from(partners).where(eq(partners.id, next)).limit(1); next = cur?.mergedInto ?? null; }
  return cur ?? null;
}

async function suggestPartner(p: Partner) {
  const others = await db.select({ id: partners.id, name: partners.name }).from(partners).where(and(isNull(partners.mergedInto), sql`${partners.id} <> ${p.id}`));
  for (const o of others) if (norm(o.name) === norm(p.name)) {
    const [source, target] = p.id > o.id ? [p.id, o.id] : [o.id, p.id];
    await db.insert(linkSuggestions).values({ kind: "partner", sourceId: source, targetId: target, reason: "nome" }).onConflictDoNothing();
  }
}

export interface PartnerReport { batch: string; dryRun: boolean; cadastro: { total: number; documentoValido: number; duplicadosPorDocumento: number }; baseCrm: { total: number; jaVinculados: number; vinculadosPorDocumento: number; novosCadastros: number }; sugestoes: number }

/**
 * Liga Parceiros B2B e Instituições da Base ao cadastro único. Idempotente, não apaga nada.
 * Documento válido encontra o cadastro; sem documento, cria um cadastro inativo (sem condições operacionais)
 * e, se já existir um com o mesmo nome, registra a sugestão de mescla para o Master decidir.
 */
export async function consolidatePartners(opts: { dryRun: boolean }): Promise<PartnerReport> {
  const batch = `p${new Date().toISOString().slice(0, 16).replace(/\D/g, "")}-${crypto.randomBytes(2).toString("hex")}`;
  const rep: PartnerReport = { batch, dryRun: opts.dryRun, cadastro: { total: 0, documentoValido: 0, duplicadosPorDocumento: 0 }, baseCrm: { total: 0, jaVinculados: 0, vinculadosPorDocumento: 0, novosCadastros: 0 }, sugestoes: 0 };
  const sugBefore = (await db.select({ n: sql<number>`count(*)::int` }).from(linkSuggestions))[0].n;
  const all = await db.select().from(partners).where(isNull(partners.mergedInto)).orderBy(partners.id);
  rep.cadastro.total = all.length;
  const byKey = new Map<string, number>();
  for (const p of all) if (p.documentKey) byKey.set(p.documentKey, p.id);
  for (const p of all) {
    if (p.documentKey) { rep.cadastro.documentoValido++; continue; }
    const d = parseDoc(p.document); if (!d) continue;
    rep.cadastro.documentoValido++;
    const owner = byKey.get(d.key);
    if (owner && owner !== p.id) { rep.cadastro.duplicadosPorDocumento++; if (!opts.dryRun) await db.insert(linkSuggestions).values({ kind: "partner", sourceId: p.id, targetId: owner, reason: "documento" }).onConflictDoNothing(); continue; }
    byKey.set(d.key, p.id);
    if (!opts.dryRun) await db.update(partners).set({ documentKey: d.key, document: formatDoc(d.key) }).where(eq(partners.id, p.id));
  }
  const recs = await db.select().from(crmRecords).where(inArray(crmRecords.kind, ["partner", "institution"])).orderBy(crmRecords.id);
  rep.baseCrm.total = recs.length;
  for (const r of recs) {
    if (r.partnerId) { rep.baseCrm.jaVinculados++; continue; }
    const data = r.data as Record<string, any>;
    const d = parseDoc(data.doc ?? data.cnpj ?? data.document);
    const owner = d ? byKey.get(d.key) : undefined;
    if (owner) { rep.baseCrm.vinculadosPorDocumento++; if (!opts.dryRun) await db.update(crmRecords).set({ partnerId: owner }).where(eq(crmRecords.id, r.id)); continue; }
    rep.baseCrm.novosCadastros++;
    if (opts.dryRun) { if (d) byKey.set(d.key, -r.id); continue; }
    const inst = r.kind === "institution";
    const [p] = await db.insert(partners).values({
      name: String(data.name ?? r.name ?? "Sem nome"), kind: inst ? "banco" : "parceiro_b2b", roles: inst ? ["instituicao"] : ["parceiro"], products: [],
      active: false, connectorMode: "manual", config: {}, document: d ? formatDoc(d.key) : (data.doc ? String(data.doc) : null), documentKey: d?.key ?? null,
      email: data.email ? String(data.email).toLowerCase() : null, phone: data.phone ? String(data.phone) : null, origin: "base_crm", batch,
    }).returning();
    if (d) byKey.set(d.key, p.id);
    await db.update(crmRecords).set({ partnerId: p.id }).where(eq(crmRecords.id, r.id));
    await suggestPartner(p);
  }
  rep.sugestoes = (await db.select({ n: sql<number>`count(*)::int` }).from(linkSuggestions))[0].n - sugBefore;
  return rep;
}

const FK = { closings, commissions, commissionRules, offers, proposalVersions, crmRecords } as const;
type Moved = Record<keyof typeof FK | "hubClients", number[]>;

/** Junta o parceiro `sourceId` no `targetId`. Nada é apagado; o de origem fica inativo e marcado. Devolve o que mudou, para desfazer. */
export async function mergePartners(sourceId: number, targetId: number) {
  const [s] = await db.select().from(partners).where(eq(partners.id, sourceId)).limit(1);
  const t = await resolvePartner(targetId);
  if (!s || !t) throw new ClientError("Cadastro não encontrado.");
  if (s.mergedInto) throw new ClientError("Este cadastro já foi mesclado.");
  if (s.id === t.id) throw new ClientError("Escolha dois cadastros diferentes.");
  if (s.documentKey && t.documentKey && s.documentKey !== t.documentKey) throw new ClientError("Os dois cadastros têm documentos diferentes: não são a mesma instituição.");
  const moved = {} as Moved;
  await db.transaction(async (tx) => {
    for (const [k, table] of Object.entries(FK) as [keyof typeof FK, any][]) {
      const rows = await tx.update(table).set({ partnerId: t.id }).where(eq(table.partnerId, s.id)).returning({ id: table.id });
      moved[k] = rows.map((r: any) => r.id);
    }
    moved.hubClients = (await tx.update(hubClients).set({ referralPartnerId: t.id }).where(eq(hubClients.referralPartnerId, s.id)).returning({ id: hubClients.id })).map((r) => r.id);
    const fill: Partial<Partner> = {};
    if (!t.documentKey && s.documentKey) { fill.document = s.document; fill.documentKey = s.documentKey; }
    if (!t.email && s.email) fill.email = s.email;
    if (!t.phone && s.phone) fill.phone = s.phone;
    const roles = [...new Set([...(t.roles ?? []), ...(s.roles ?? [])])]; if (roles.length !== (t.roles ?? []).length) fill.roles = roles;
    await tx.update(partners).set({ mergedInto: t.id, documentKey: null, active: false }).where(eq(partners.id, s.id));
    if (Object.keys(fill).length) await tx.update(partners).set(fill).where(eq(partners.id, t.id));
    await tx.update(linkSuggestions).set({ status: "aceita", decidedAt: new Date() }).where(and(eq(linkSuggestions.kind, "partner"), eq(linkSuggestions.sourceId, s.id), eq(linkSuggestions.targetId, t.id)));
  });
  return { sourceId: s.id, targetId: t.id, moved, sourceBefore: { documentKey: s.documentKey, active: s.active }, targetBefore: { document: t.document, documentKey: t.documentKey, email: t.email, phone: t.phone, roles: t.roles } };
}

export async function undoMergePartners(log: Awaited<ReturnType<typeof mergePartners>>) {
  await db.transaction(async (tx) => {
    await tx.update(partners).set({ ...log.targetBefore }).where(eq(partners.id, log.targetId));
    await tx.update(partners).set({ mergedInto: null, documentKey: log.sourceBefore.documentKey, active: log.sourceBefore.active }).where(eq(partners.id, log.sourceId));
    for (const [k, ids] of Object.entries(log.moved) as [keyof Moved, number[]][]) {
      if (!ids.length) continue;
      if (k === "hubClients") { await tx.update(hubClients).set({ referralPartnerId: log.sourceId }).where(inArray(hubClients.id, ids)); continue; }
      const table: any = FK[k]; await tx.update(table).set({ partnerId: log.sourceId }).where(inArray(table.id, ids));
    }
    await tx.update(linkSuggestions).set({ status: "pendente", decidedAt: null, decidedBy: null }).where(and(eq(linkSuggestions.kind, "partner"), eq(linkSuggestions.sourceId, log.sourceId), eq(linkSuggestions.targetId, log.targetId)));
  });
}
