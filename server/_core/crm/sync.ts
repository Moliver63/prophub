/**
 * Site → Base CRM. Cada demanda, consulta de câmbio e fechamento do site vira registro dos mesmos tipos da planilha.
 * Nunca derruba o fluxo do site: qualquer erro é registrado no log e segue.
 * Idempotente: chamar de novo só atualiza (a referência do registro é fixa, ex. site:demand:12).
 */
import { and, desc, eq, sql } from "drizzle-orm";
import { displayStatus, displayLabel } from "../hub/manual";
import { db } from "../../db";
import { crmRecords, demands, closings, indicators, inquiries, hubClients, operations, offers, partners } from "../../schema";
import { nameOf } from "../../../shared/crmsheet";
import {
  demandToPipe, demandToLead, closingToRecord, closingToClient, inquiryToPipe, inquiryDealToCambio, isEmpty, LIVE_KEYS,
  refDemand, refClosing, refInquiry, refInquiryDeal, type DemandLike,
} from "../../../shared/crmsync";

type Rec = typeof crmRecords.$inferSelect;

/** Grava pela referência. Campos "ao vivo" seguem o site; os outros só são preenchidos se estiverem vazios (a equipe pode ter editado). */
async function upsertByRef(kind: string, ref: string, data: Record<string, any>) {
  const live = new Set(LIVE_KEYS[kind] ?? []);
  const [cur] = await db.select().from(crmRecords).where(and(eq(crmRecords.kind, kind), eq(crmRecords.ref, ref))).limit(1);
  if (!cur) {
    await db.insert(crmRecords).values({ kind, ref, line: null, name: nameOf(kind, data), data, source: "site", manualKeys: Object.keys(data), updatedBy: "site" }).onConflictDoNothing();
    return;
  }
  const next = { ...(cur.data as Record<string, any>) }; let changed = false;
  for (const [k, v] of Object.entries(data)) {
    if (live.has(k) ? JSON.stringify(next[k]) !== JSON.stringify(v) : isEmpty(next[k])) { next[k] = v; changed = true; }
  }
  for (const k of live) if (!(k in data) && k in next) { delete next[k]; changed = true; }
  if (!changed) return;
  const keys = [...new Set([...(cur.manualKeys ?? []), ...Object.keys(data)])];
  await db.update(crmRecords).set({ data: next, name: nameOf(kind, next), manualKeys: keys, updatedAt: new Date(), updatedBy: "site" }).where(eq(crmRecords.id, cur.id));
}

/** Acha o mesmo contato ou cliente que já veio da planilha (e-mail; CPF/CNPJ; nome) para não duplicar. */
async function findSame(kind: "contact" | "client", data: Record<string, any>): Promise<Rec | null> {
  const digits = String(data.doc ?? "").replace(/\D/g, "");
  const conds = [];
  if (data.email) conds.push(sql`lower(${crmRecords.data}->>'email') = ${String(data.email).toLowerCase()}`);
  if (kind === "client" && digits.length >= 11) conds.push(sql`regexp_replace(coalesce(${crmRecords.data}->>'doc',''), '\\D', '', 'g') = ${digits}`);
  const name = kind === "contact" ? data.company : data.name;
  if (kind === "client" && name) conds.push(sql`upper(trim(${crmRecords.name})) = ${String(name).trim().toUpperCase()}`);
  for (const c of conds) {
    const [r] = await db.select().from(crmRecords).where(and(eq(crmRecords.kind, kind), c)).orderBy(crmRecords.id).limit(1);
    if (r) return r;
  }
  return null;
}
/** Contato/cliente: se já existe, só completa o que está vazio; se não, cria com origem site. */
async function upsertPerson(kind: "contact" | "client", data: Record<string, any>, refIfNew: string, overwrite: string[] = []) {
  const same = await findSame(kind, data);
  if (!same) {
    const [byRef] = await db.select({ id: crmRecords.id }).from(crmRecords).where(and(eq(crmRecords.kind, kind), eq(crmRecords.ref, refIfNew))).limit(1);
    if (!byRef) { await db.insert(crmRecords).values({ kind, ref: refIfNew, line: null, name: nameOf(kind, data), data, source: "site", manualKeys: Object.keys(data), updatedBy: "site" }).onConflictDoNothing(); return; }
    return upsertByRef(kind, refIfNew, data);
  }
  const next = { ...(same.data as Record<string, any>) }; const filled: string[] = [];
  for (const [k, v] of Object.entries(data)) if (isEmpty(next[k]) || (overwrite.includes(k) && next[k] !== v)) { next[k] = v; filled.push(k); }
  if (!filled.length) return;
  await db.update(crmRecords).set({ data: next, name: nameOf(kind, next), manualKeys: [...new Set([...(same.manualKeys ?? []), ...filled])], updatedAt: new Date(), updatedBy: "site" }).where(eq(crmRecords.id, same.id));
}

const safe = (what: string, fn: () => Promise<void>) => fn().catch((e) => console.error(`[crm-sync] ${what}:`, e?.message ?? e));

async function demandRow(id: number) {
  const [d] = await db.select().from(demands).where(eq(demands.id, id)).limit(1);
  return d ?? null;
}

/** Demanda → card no Pipeline + contato em Leads. */
export const syncDemand = (id: number) => safe(`demanda ${id}`, async () => {
  const d = await demandRow(id); if (!d) return;
  const [ind] = d.indicatorId ? await db.select({ n: indicators.legalName }).from(indicators).where(eq(indicators.id, d.indicatorId)).limit(1) : [];
  await upsertByRef("pipe", refDemand(d.id), demandToPipe(d as DemandLike, ind?.n));
  const lead = demandToLead(d as DemandLike);
  await upsertPerson("contact", lead, `site:lead:${lead.email}`);
});

/** Fechamento → Câmbios Fechados ou Demais operações, e o cliente entra na Base de Clientes (o lead fica marcado como cliente). */
export const syncClosing = (id: number) => safe(`fechamento ${id}`, async () => {
  const [c] = await db.select().from(closings).where(eq(closings.id, id)).limit(1); if (!c) return;
  const d = c.demandId ? await demandRow(c.demandId) : null;
  const rec = closingToRecord(c);
  await upsertByRef(rec.kind, refClosing(c.id), rec.data);
  if (c.reversedAt) {
    // estorno vale sobre qualquer edição: a linha fica na Base, marcada e zerada
    const [cur] = await db.select().from(crmRecords).where(and(eq(crmRecords.kind, rec.kind), eq(crmRecords.ref, refClosing(c.id)))).limit(1);
    if (cur) {
      const data = { ...(cur.data as Record<string, any>), status: "Estornado", gross: 0, net: 0, reverseReason: c.reverseReason ?? "" };
      await db.update(crmRecords).set({ data, updatedAt: new Date(), updatedBy: "site" }).where(eq(crmRecords.id, cur.id));
    }
    return;
  }
  const client = closingToClient(c, d as DemandLike | null);
  await upsertPerson("client", client, `site:client:${client.email ?? client.doc ?? client.name}`.toLowerCase());
  if (client.email) await upsertPerson("contact", { company: client.name, email: client.email, status: "Cliente" }, `site:lead:${client.email}`, ["status"]);
});

/** Consulta de câmbio do hub → card no Pipeline; liquidada → linha em Câmbios Fechados e cliente na Base. */
export const syncInquiry = (id: number) => safe(`consulta ${id}`, async () => {
  const [i] = await db.select({ inq: inquiries, cli: hubClients }).from(inquiries).innerJoin(hubClients, eq(hubClients.id, inquiries.clientId)).where(eq(inquiries.id, id)).limit(1);
  if (!i) return;
  const [o] = await db.select({ op: operations, offer: offers, partner: partners.name }).from(operations)
    .innerJoin(offers, eq(offers.id, operations.offerId)).leftJoin(partners, eq(partners.id, offers.partnerId))
    .where(eq(operations.inquiryId, id)).orderBy(desc(operations.id)).limit(1);
  const manual = i.inq.requestMode === "manual";
  const shown = displayStatus(i.inq, o?.op, o ? { expiresAt: o.offer.expiresAt } : null);
  const inq = { id: i.inq.id, protocol: i.inq.protocol, createdAt: i.inq.createdAt, params: i.inq.params, clientName: i.cli.name, clientEmail: i.cli.email, clientDoc: i.cli.document, clientPhone: i.cli.phone, manual, stageLabel: manual ? displayLabel(shown) : null };
  const op = o ? { status: o.op.status, updatedAt: o.op.updatedAt, partnerName: o.partner, quote: (o.offer.metrics as any)?.quote ?? null } : null;
  await upsertByRef("pipe", refInquiry(id), inquiryToPipe(inq, op));
  await upsertPerson("contact", { company: inq.clientName, contact: inq.clientName, email: inq.clientEmail?.toLowerCase(), phone: inq.clientPhone, origin: "Hub de câmbio" }, `site:lead:${inq.clientEmail?.toLowerCase()}`);
  // liquidada com fechamento gerado: a linha em Câmbios Fechados vem do fechamento (com a instituição de origem), sem duplicar
  const [closed] = await db.select({ id: closings.id }).from(closings).where(eq(closings.inquiryId, id)).limit(1);
  if (closed) { await syncClosing(closed.id); return; }
  const deal = op ? inquiryDealToCambio(inq, op) : null;
  if (deal) {
    await upsertByRef("cambio", refInquiryDeal(id), deal);
    await upsertPerson("client", { name: inq.clientName, doc: inq.clientDoc, email: inq.clientEmail?.toLowerCase(), phone: inq.clientPhone, operated: "Câmbio", status: "Ativo" }, `site:client:${inq.clientEmail}`.toLowerCase());
  }
});

/** Carga retroativa: tudo que já entrou pelo site antes da ligação. Roda no boot, em segundo plano. */
export async function syncAll() {
  const t = Date.now();
  const ds = await db.select({ id: demands.id }).from(demands);
  for (const d of ds) await syncDemand(d.id);
  const cs = await db.select({ id: closings.id }).from(closings);
  for (const c of cs) await syncClosing(c.id);
  const is = await db.select({ id: inquiries.id }).from(inquiries);
  for (const i of is) await syncInquiry(i.id);
  console.log(`[crm-sync] carga do site: ${ds.length} demandas, ${cs.length} fechamentos, ${is.length} consultas em ${Date.now() - t} ms`);
}
