/**
 * Site → Base CRM. Cada demanda, consulta de câmbio e fechamento do site vira registro dos mesmos tipos da planilha.
 *
 * Regras desta versão (consolidação):
 * - Dados cadastrais do cliente NÃO são copiados: o registro da Base aponta para o cadastro único (client_id).
 * - Nada é unido por nome ou e-mail. Cada registro do site tem referência fixa (ex. site:demand:12, site:lead:<e-mail do site>).
 * - Falha não derruba o fluxo do site, mas também não se perde: vai para a fila (crm_sync_queue) e é tentada de novo,
 *   com intervalos crescentes. A reconciliação periódica refaz tudo de forma idempotente.
 */
import { and, desc, eq, lte, sql } from "drizzle-orm";
import { displayStatus, displayLabel } from "../hub/manual";
import { db } from "../../db";
import { crmRecords, crmSyncQueue, demands, closings, indicators, inquiries, hubClients, operations, offers, partners } from "../../schema";
import { nameOf } from "../../../shared/crmsheet";
import {
  demandToPipe, demandToLead, closingToRecord, closingToClient, inquiryToPipe, inquiryDealToCambio, isEmpty, LIVE_KEYS,
  refDemand, refClosing, refInquiry, refInquiryDeal, type DemandLike,
} from "../../../shared/crmsync";
import { ensureClient, ensureCrmClientRecord, resolveClient } from "../clientes";
import { parseDoc } from "../../../shared/documento";

type Rec = typeof crmRecords.$inferSelect;

/** Grava pela referência. Campos "ao vivo" seguem o site; os outros só são preenchidos se estiverem vazios (a equipe pode ter editado). */
async function upsertByRef(kind: string, ref: string, data: Record<string, any>, clientId: number | null = null) {
  const live = new Set(LIVE_KEYS[kind] ?? []);
  const [cur] = await db.select().from(crmRecords).where(and(eq(crmRecords.kind, kind), eq(crmRecords.ref, ref))).limit(1);
  if (!cur) {
    await db.insert(crmRecords).values({ kind, ref, line: null, name: nameOf(kind, data), data, source: "site", manualKeys: Object.keys(data), updatedBy: "site", clientId }).onConflictDoNothing();
    return;
  }
  const next = { ...(cur.data as Record<string, any>) }; let changed = false;
  for (const [k, v] of Object.entries(data)) {
    if (live.has(k) ? JSON.stringify(next[k]) !== JSON.stringify(v) : isEmpty(next[k])) { next[k] = v; changed = true; }
  }
  for (const k of live) if (!(k in data) && k in next) { delete next[k]; changed = true; }
  const linkChanged = clientId != null && cur.clientId !== clientId;
  if (!changed && !linkChanged) return;
  const keys = [...new Set([...(cur.manualKeys ?? []), ...Object.keys(data)])];
  await db.update(crmRecords).set({ data: next, name: nameOf(kind, next), manualKeys: keys, updatedAt: new Date(), updatedBy: "site", ...(clientId != null ? { clientId } : {}) }).where(eq(crmRecords.id, cur.id));
}

/** Completa campos comerciais vazios do registro do cliente na Base (produto operado, banco, status). */
async function fillClientRecord(clientId: number, extra: Record<string, any>) {
  const c = await resolveClient(clientId); if (!c) return;
  const id = await ensureCrmClientRecord(c, "site", extra);
  if (!id) return;
  const [cur] = await db.select().from(crmRecords).where(eq(crmRecords.id, id)).limit(1); if (!cur) return;
  const next = { ...(cur.data as Record<string, any>) }; const filled: string[] = [];
  for (const [k, v] of Object.entries(extra)) if (isEmpty(next[k]) && !isEmpty(v)) { next[k] = v; filled.push(k); }
  if (filled.length) await db.update(crmRecords).set({ data: next, manualKeys: [...new Set([...(cur.manualKeys ?? []), ...filled])], updatedAt: new Date(), updatedBy: "site" }).where(eq(crmRecords.id, cur.id));
}

/* ---------------- fila com retentativa ---------------- */
type Task = "demand" | "closing" | "inquiry";
/** Minutos até a próxima tentativa: 1, 5, 15, 60, 3 h, 6 h, 12 h. Depois disso a tarefa fica como "falhou" para reprocessar à mão. */
const BACKOFF_MIN = [1, 5, 15, 60, 180, 360, 720];
export const MAX_ATTEMPTS = BACKOFF_MIN.length + 1;

async function markDone(task: Task, id: number) {
  await db.update(crmSyncQueue).set({ status: "feito", lastError: null, updatedAt: new Date() }).where(and(eq(crmSyncQueue.task, task), eq(crmSyncQueue.entityId, id), sql`${crmSyncQueue.status} <> 'feito'`));
}
async function markFailed(task: Task, id: number, err: unknown) {
  const msg = String((err as any)?.message ?? err).slice(0, 500);
  console.error(`[crm-sync] ${task} ${id}: ${msg}`);
  const [cur] = await db.select().from(crmSyncQueue).where(and(eq(crmSyncQueue.task, task), eq(crmSyncQueue.entityId, id))).limit(1);
  const attempts = (cur && cur.status !== "feito" ? cur.attempts : 0) + 1;
  const status = attempts >= MAX_ATTEMPTS ? "falhou" : "pendente";
  const nextAt = new Date(Date.now() + (BACKOFF_MIN[Math.min(attempts - 1, BACKOFF_MIN.length - 1)] ?? 60) * 60_000);
  const vals = { status, attempts, lastError: msg, nextAt, updatedAt: new Date() };
  if (cur) await db.update(crmSyncQueue).set(vals).where(eq(crmSyncQueue.id, cur.id));
  else await db.insert(crmSyncQueue).values({ task, entityId: id, ...vals }).onConflictDoNothing();
}
/** Roda a sincronização; erro não derruba quem chamou, mas fica na fila. */
export const run = (task: Task, id: number, fn: () => Promise<void>) =>
  fn().then(() => markDone(task, id)).catch((e) => markFailed(task, id, e).catch((e2) => console.error("[crm-sync] fila indisponível:", e2?.message ?? e2)));

async function demandRow(id: number) {
  const [d] = await db.select().from(demands).where(eq(demands.id, id)).limit(1);
  return d ?? null;
}
const leadRef = (email: string) => `site:lead:${email.toLowerCase()}`;

/** Demanda → card no Pipeline + lead próprio do site (referência fixa, sem unir com contatos da planilha). */
export const syncDemand = (id: number) => run("demand", id, async () => {
  const d = await demandRow(id); if (!d) return;
  const [ind] = d.indicatorId ? await db.select({ n: indicators.legalName }).from(indicators).where(eq(indicators.id, d.indicatorId)).limit(1) : [];
  await upsertByRef("pipe", refDemand(d.id), demandToPipe(d as DemandLike, ind?.n), d.clientId);
  const lead = demandToLead(d as DemandLike);
  await upsertByRef("contact", leadRef(lead.email), lead, d.clientId);
});

/**
 * Fechamento → Câmbios Fechados ou Demais operações, ligado ao cliente do cadastro único.
 * O cliente vem da consulta, da demanda ou do CPF/CNPJ informado; sem nada disso, um cadastro provisório
 * (e a sugestão de mescla aparece se já houver alguém com o mesmo e-mail ou nome).
 */
export const syncClosing = (id: number) => run("closing", id, async () => {
  const [c] = await db.select().from(closings).where(eq(closings.id, id)).limit(1); if (!c) return;
  const d = c.demandId ? await demandRow(c.demandId) : null;
  const info = closingToClient(c, d as DemandLike | null);
  let clientId = c.clientId ?? d?.clientId ?? null;
  if (!clientId && c.inquiryId) { const [i] = await db.select({ c: inquiries.clientId }).from(inquiries).where(eq(inquiries.id, c.inquiryId)).limit(1); clientId = i?.c ?? null; }
  if (!clientId) {
    // CPF/CNPJ digitado errado no formulário não trava a Base: o cadastro fica provisório e guarda o texto informado
    const valid = parseDoc(info.doc);
    const { client } = await ensureClient({ name: String(info.name ?? c.clientName), doc: valid ? valid.key : null, email: info.email ?? null, phone: info.phone ?? null, userId: d?.userId ?? null }, "site");
    if (!valid && info.doc && !client.document) await db.update(hubClients).set({ document: String(info.doc) }).where(eq(hubClients.id, client.id));
    clientId = client.id;
  }
  const client = await resolveClient(clientId); if (!client) return;
  if (c.clientId !== client.id) await db.update(closings).set({ clientId: client.id }).where(eq(closings.id, c.id));
  if (d && d.clientId !== client.id) await db.update(demands).set({ clientId: client.id }).where(eq(demands.id, d.id));

  const rec = closingToRecord(c);
  await upsertByRef(rec.kind, refClosing(c.id), rec.data, client.id);
  if (c.reversedAt) {
    // estorno vale sobre qualquer edição: a linha fica na Base, marcada e zerada
    const [cur] = await db.select().from(crmRecords).where(and(eq(crmRecords.kind, rec.kind), eq(crmRecords.ref, refClosing(c.id)))).limit(1);
    if (cur) {
      const data = { ...(cur.data as Record<string, any>), status: "Estornado", gross: 0, net: 0, reverseReason: c.reverseReason ?? "" };
      await db.update(crmRecords).set({ data, updatedAt: new Date(), updatedBy: "site" }).where(eq(crmRecords.id, cur.id));
    }
    return;
  }
  await fillClientRecord(client.id, { operated: info.operated, bank: info.bank, status: info.status, approvedOn: info.approvedOn, contact: info.contact });
  if (d?.contactEmail) {
    const ref = leadRef(d.contactEmail);
    const [lead] = await db.select().from(crmRecords).where(and(eq(crmRecords.kind, "contact"), eq(crmRecords.ref, ref))).limit(1);
    if (lead) await db.update(crmRecords).set({ data: { ...(lead.data as Record<string, any>), status: "Cliente" }, clientId: client.id, updatedAt: new Date(), updatedBy: "site" }).where(eq(crmRecords.id, lead.id));
  }
});

/** Consulta de câmbio do hub → card no Pipeline; liquidada → linha em Câmbios Fechados. O cliente já é o do cadastro único. */
export const syncInquiry = (id: number) => run("inquiry", id, async () => {
  const [i] = await db.select({ inq: inquiries, cli: hubClients }).from(inquiries).innerJoin(hubClients, eq(hubClients.id, inquiries.clientId)).where(eq(inquiries.id, id)).limit(1);
  if (!i) return;
  const [o] = await db.select({ op: operations, offer: offers, partner: partners.name }).from(operations)
    .innerJoin(offers, eq(offers.id, operations.offerId)).leftJoin(partners, eq(partners.id, offers.partnerId))
    .where(eq(operations.inquiryId, id)).orderBy(desc(operations.id)).limit(1);
  const manual = i.inq.requestMode === "manual";
  const shown = displayStatus(i.inq, o?.op, o ? { expiresAt: o.offer.expiresAt } : null);
  const inq = { id: i.inq.id, protocol: i.inq.protocol, createdAt: i.inq.createdAt, params: i.inq.params, clientName: i.cli.name, clientEmail: i.cli.email, clientDoc: i.cli.document, clientPhone: i.cli.phone, manual, stageLabel: manual ? displayLabel(shown) : null };
  const op = o ? { status: o.op.status, updatedAt: o.op.updatedAt, partnerName: o.partner, quote: (o.offer.metrics as any)?.quote ?? null } : null;
  await upsertByRef("pipe", refInquiry(id), inquiryToPipe(inq, op), i.cli.id);
  await ensureCrmClientRecord(i.cli, "site", { status: "Ativo" });
  // liquidada com fechamento gerado: a linha em Câmbios Fechados vem do fechamento (com a instituição de origem), sem duplicar
  const [closed] = await db.select({ id: closings.id }).from(closings).where(eq(closings.inquiryId, id)).limit(1);
  if (closed) { await syncClosing(closed.id); return; }
  const deal = op ? inquiryDealToCambio(inq, op) : null;
  if (deal) {
    await upsertByRef("cambio", refInquiryDeal(id), deal, i.cli.id);
    await fillClientRecord(i.cli.id, { operated: "Câmbio", status: "Ativo" });
  }
});

/** Processa a fila: tarefas vencidas são tentadas de novo. Roda a cada minuto e pelo botão em Manutenção. */
export async function processQueue(limit = 50) {
  const due = await db.select().from(crmSyncQueue).where(and(eq(crmSyncQueue.status, "pendente"), lte(crmSyncQueue.nextAt, new Date()))).orderBy(crmSyncQueue.nextAt).limit(limit);
  for (const t of due) await ({ demand: syncDemand, closing: syncClosing, inquiry: syncInquiry } as const)[t.task as Task](t.entityId);
  return { processed: due.length };
}
/** Reprocessa à mão uma tarefa (inclusive as que esgotaram as tentativas). */
export async function retryTask(id: number) {
  const [t] = await db.select().from(crmSyncQueue).where(eq(crmSyncQueue.id, id)).limit(1); if (!t) return null;
  await db.update(crmSyncQueue).set({ status: "pendente", attempts: 0, nextAt: new Date() }).where(eq(crmSyncQueue.id, id));
  await ({ demand: syncDemand, closing: syncClosing, inquiry: syncInquiry } as const)[t.task as Task](t.entityId);
  const [after] = await db.select().from(crmSyncQueue).where(eq(crmSyncQueue.id, id)).limit(1);
  return after;
}

/** Reconciliação: refaz tudo que entrou pelo site, de forma idempotente. Roda na subida e a cada 6 horas. */
export async function syncAll() {
  const t = Date.now();
  const ds = await db.select({ id: demands.id }).from(demands);
  for (const d of ds) await syncDemand(d.id);
  const cs = await db.select({ id: closings.id }).from(closings);
  for (const c of cs) await syncClosing(c.id);
  const is = await db.select({ id: inquiries.id }).from(inquiries);
  for (const i of is) await syncInquiry(i.id);
  const [fails] = await db.select({ n: sql<number>`count(*)::int` }).from(crmSyncQueue).where(sql`${crmSyncQueue.status} <> 'feito'`);
  console.log(`[crm-sync] reconciliação: ${ds.length} demandas, ${cs.length} fechamentos, ${is.length} consultas em ${Date.now() - t} ms; ${fails.n} pendência(s) na fila`);
  return { demands: ds.length, closings: cs.length, inquiries: is.length, pending: fails.n, ms: Date.now() - t };
}
export type { Rec };
