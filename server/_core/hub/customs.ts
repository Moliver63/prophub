/**
 * Controle interno de DI, DUIMP e DU-E (manual de câmbio v001, item 10). Regras puras em shared/customs.ts.
 * Lançamento manual do número, vínculo N:N com saldo, pendências com prazo e histórico de cada mudança.
 * Sem integração com o Portal Único: o documento só conta como entregue com o protocolo do banco.
 */
import { and, desc, eq, inArray, or, sql } from "drizzle-orm";
import { db } from "../../db";
import { customsAllocations, customsDocuments, customsEvents, customsPendencies, hubClients, inquiries, operations, users } from "../../schema";
import {
  allocationError, balanceOf, docNumberError, expectedPendency, normalizeDocNumber, pendencyChangeError, PENDENCY_CLOSED, EXPECTED_LABEL,
  type CustomsDocType, type PendencyStatus,
} from "../../../shared/customs";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type User = typeof users.$inferSelect;
export class CustomsError extends Error {}
const n = (v: unknown) => (v == null ? 0 : Number(v));

async function logEv(tx: Tx | typeof db, e: { documentId?: number | null; pendencyId?: number | null; allocationId?: number | null; inquiryId?: number | null; action: string; detail?: Record<string, unknown>; actor: string }) {
  await tx.insert(customsEvents).values({ documentId: e.documentId ?? null, pendencyId: e.pendencyId ?? null, allocationId: e.allocationId ?? null, inquiryId: e.inquiryId ?? null, action: e.action, detail: e.detail ?? {}, actor: e.actor });
}

export interface DocSave {
  id?: number; clientId: number; type: CustomsDocType; number: string; invoiceRef?: string | null; currency: string; eligibleAmount: number;
  issuedAt?: string | null; eventDate?: string | null; status?: "registrado" | "retificado" | "cancelado"; origin?: string | null; responsible?: string | null; note?: string | null;
}

/** Cria ou altera um documento. Alteração sobe a versão e grava o antes e o depois no histórico. */
export async function saveDocument(d: DocSave, user: User) {
  const err = docNumberError(d.type, d.number); if (err) throw new CustomsError(err);
  if (!(d.eligibleAmount > 0)) throw new CustomsError("Informe o valor elegível do documento.");
  if (!/^[A-Z]{3}$/.test(d.currency.trim().toUpperCase())) throw new CustomsError("Moeda em 3 letras (ex.: USD).");
  const number = normalizeDocNumber(d.number); const currency = d.currency.trim().toUpperCase();
  const t = (s?: string | null) => s?.trim() || null;
  return db.transaction(async (tx) => {
    const [cli] = await tx.select({ id: hubClients.id }).from(hubClients).where(eq(hubClients.id, d.clientId)).limit(1);
    if (!cli) throw new CustomsError("Cliente não encontrado.");
    const [same] = await tx.select().from(customsDocuments).where(and(eq(customsDocuments.type, d.type), eq(customsDocuments.number, number))).limit(1);
    if (same && same.id !== d.id) throw new CustomsError(`A ${d.type === "DUE" ? "DU-E" : d.type} ${number} já está cadastrada. Vincule a existente em vez de criar outra.`);
    const fields = { type: d.type, number, invoiceRef: t(d.invoiceRef), currency, eligibleAmount: d.eligibleAmount.toFixed(2), issuedAt: d.issuedAt || null, eventDate: d.eventDate || null, origin: t(d.origin), responsible: t(d.responsible), note: t(d.note) };
    if (!d.id) {
      const [row] = await tx.insert(customsDocuments).values({ clientId: d.clientId, ...fields, status: "registrado", createdBy: user.email }).returning();
      await logEv(tx, { documentId: row.id, action: "documento.criado", detail: { ...fields }, actor: user.email });
      return row;
    }
    await tx.execute(sql`select id from ${customsDocuments} where ${customsDocuments.id} = ${d.id} for update`);
    const [cur] = await tx.select().from(customsDocuments).where(eq(customsDocuments.id, d.id)).limit(1);
    if (!cur) throw new CustomsError("Documento não encontrado.");
    if (cur.clientId !== d.clientId) throw new CustomsError("O documento é de outro cliente.");
    const active = await tx.select({ amount: customsAllocations.amount, currency: customsAllocations.currency }).from(customsAllocations).where(and(eq(customsAllocations.documentId, d.id), eq(customsAllocations.status, "ativa")));
    const used = active.reduce((s, a) => s + n(a.amount), 0);
    if (active.length && currency !== cur.currency) throw new CustomsError("O documento já tem vínculos: a moeda não pode mudar. Estorne os vínculos antes.");
    if (d.eligibleAmount + 0.004 < used) throw new CustomsError(`O valor elegível não pode ficar abaixo do já vinculado (${cur.currency} ${used.toFixed(2)}).`);
    const status = d.status ?? cur.status;
    if (status === "cancelado" && active.length) throw new CustomsError("Estorne os vínculos ativos antes de cancelar o documento.");
    const changed: Record<string, { antes: unknown; depois: unknown }> = {};
    for (const [k, v] of Object.entries({ ...fields, status })) { const before = (cur as any)[k]; if (String(before ?? "") !== String(v ?? "")) changed[k] = { antes: before, depois: v }; }
    if (!Object.keys(changed).length) return cur;
    const [row] = await tx.update(customsDocuments).set({ ...fields, status, version: cur.version + 1, updatedAt: new Date() }).where(eq(customsDocuments.id, d.id)).returning();
    await logEv(tx, { documentId: d.id, action: status !== cur.status ? `documento.${status}` : "documento.alterado", detail: { versao: row.version, ...changed }, actor: user.email });
    return row;
  });
}

/** Vincula parte de um documento a uma operação (parcela), dentro do saldo. Trava o documento para não estourar o saldo em paralelo. */
export async function allocate(a: { inquiryId: number; documentId: number; amount: number; currency: string; installment: number; fxNote?: string | null }, user: User) {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select id from ${customsDocuments} where ${customsDocuments.id} = ${a.documentId} for update`);
    const [doc] = await tx.select().from(customsDocuments).where(eq(customsDocuments.id, a.documentId)).limit(1);
    if (!doc) throw new CustomsError("Documento não encontrado.");
    const [inq] = await tx.select().from(inquiries).where(eq(inquiries.id, a.inquiryId)).limit(1);
    if (!inq) throw new CustomsError("Operação não encontrada.");
    if (inq.clientId !== doc.clientId) throw new CustomsError("O documento é de outro cliente.");
    const [op] = await tx.select({ status: operations.status }).from(operations).where(eq(operations.inquiryId, a.inquiryId)).limit(1);
    if (!op || !["contratada", "liquidada"].includes(op.status)) throw new CustomsError("Só uma operação fechada com a instituição recebe vínculo de documento.");
    const active = (await tx.select().from(customsAllocations).where(and(eq(customsAllocations.documentId, a.documentId), eq(customsAllocations.status, "ativa"))))
      .map((x) => ({ amount: n(x.amount), inquiryId: x.inquiryId, installment: x.installment }));
    const err = allocationError({ amount: a.amount, currency: a.currency, installment: a.installment, fxNote: a.fxNote }, { eligibleAmount: n(doc.eligibleAmount), currency: doc.currency, status: doc.status }, active, a.inquiryId, String((inq.params as any)?.currency ?? doc.currency));
    if (err) throw new CustomsError(err);
    const [row] = await tx.insert(customsAllocations).values({ inquiryId: a.inquiryId, documentId: a.documentId, installment: a.installment, currency: doc.currency, amount: a.amount.toFixed(2), fxNote: a.fxNote?.trim() || null, createdBy: user.email }).returning();
    const saldo = balanceOf(n(doc.eligibleAmount), [...active, { amount: a.amount }]);
    await logEv(tx, { documentId: doc.id, allocationId: row.id, inquiryId: a.inquiryId, action: "vinculo.criado", detail: { protocolo: inq.protocol, parcela: a.installment, valor: a.amount, moeda: doc.currency, saldoDepois: saldo, criterio: a.fxNote ?? null }, actor: user.email });
    return { row, balance: saldo };
  });
}

/** Estorno de vínculo (Master): o registro fica, com o motivo; o saldo volta ao documento. */
export async function reverseAllocation(id: number, reason: string, user: User) {
  if (reason.trim().length < 5) throw new CustomsError("Explique o motivo do estorno (mínimo de 5 caracteres).");
  return db.transaction(async (tx) => {
    const [row] = await tx.update(customsAllocations).set({ status: "estornada", reversedAt: new Date(), reversedBy: user.email, reverseReason: reason.trim() })
      .where(and(eq(customsAllocations.id, id), eq(customsAllocations.status, "ativa"))).returning();
    if (!row) throw new CustomsError("Vínculo não encontrado ou já estornado.");
    await logEv(tx, { documentId: row.documentId, allocationId: row.id, inquiryId: row.inquiryId, action: "vinculo.estornado", detail: { valor: n(row.amount), moeda: row.currency, parcela: row.installment, motivo: reason.trim() }, actor: user.email });
    return row;
  });
}

/** Entrega ao banco: protocolo obrigatório. Sem protocolo, o documento não conta como entregue só por estar na plataforma. */
export async function deliverAllocation(id: number, protocol: string, bankReturn: string | null, user: User) {
  if (protocol.trim().length < 3) throw new CustomsError("Informe o protocolo da entrega no banco.");
  const [row] = await db.update(customsAllocations).set({ bankProtocol: protocol.trim(), deliveredAt: new Date(), bankReturn: bankReturn?.trim() || null })
    .where(and(eq(customsAllocations.id, id), eq(customsAllocations.status, "ativa"))).returning();
  if (!row) throw new CustomsError("Vínculo não encontrado ou estornado.");
  await logEv(db, { documentId: row.documentId, allocationId: row.id, inquiryId: row.inquiryId, action: "vinculo.entregue_ao_banco", detail: { protocolo: protocol.trim(), retorno: bankReturn ?? null }, actor: user.email });
  return row;
}

export interface PendencySave {
  id?: number; inquiryId: number; expected: "DI_DUIMP" | "DUE" | "INVOICE" | "OUTRO"; bankRequired?: boolean; dueDate?: string | null; owner?: string | null; contact?: string | null;
  criticality?: "baixa" | "media" | "alta"; status: PendencyStatus; reason?: string | null; evidence?: string | null;
}

/** Cria ou atualiza uma pendência. Baixa só com evidência. Cada mudança vai ao histórico com o antes e o depois. */
export async function savePendency(p: PendencySave, user: User) {
  const err = pendencyChangeError(p.status, p.evidence); if (err) throw new CustomsError(err);
  const t = (s?: string | null) => s?.trim() || null;
  const fields = { expected: p.expected, bankRequired: p.bankRequired ?? true, dueDate: p.dueDate || null, owner: t(p.owner), contact: t(p.contact), criticality: p.criticality ?? "media", status: p.status, reason: t(p.reason), evidence: t(p.evidence) };
  const [inq] = await db.select({ id: inquiries.id }).from(inquiries).where(eq(inquiries.id, p.inquiryId)).limit(1);
  if (!inq) throw new CustomsError("Operação não encontrada.");
  if (!p.id) {
    const [row] = await db.insert(customsPendencies).values({ inquiryId: p.inquiryId, ...fields, createdBy: user.email }).returning();
    await logEv(db, { pendencyId: row.id, inquiryId: p.inquiryId, action: "pendencia.criada", detail: { ...fields }, actor: user.email });
    return row;
  }
  const [cur] = await db.select().from(customsPendencies).where(and(eq(customsPendencies.id, p.id), eq(customsPendencies.inquiryId, p.inquiryId))).limit(1);
  if (!cur) throw new CustomsError("Pendência não encontrada.");
  const changed: Record<string, { antes: unknown; depois: unknown }> = {};
  for (const [k, v] of Object.entries(fields)) { const before = (cur as any)[k]; if (String(before ?? "") !== String(v ?? "")) changed[k] = { antes: before, depois: v }; }
  if (!Object.keys(changed).length) return cur;
  const [row] = await db.update(customsPendencies).set({ ...fields, updatedAt: new Date() }).where(eq(customsPendencies.id, p.id)).returning();
  await logEv(db, { pendencyId: row.id, inquiryId: p.inquiryId, action: changed.status ? "pendencia.estado" : "pendencia.alterada", detail: changed, actor: user.email });
  return row;
}

/** Registra um contato de cobrança (cliente, despachante ou banco). */
export async function followup(id: number, note: string, user: User) {
  if (note.trim().length < 3) throw new CustomsError("Descreva o contato.");
  const [row] = await db.update(customsPendencies).set({ lastFollowupAt: new Date(), updatedAt: new Date() }).where(eq(customsPendencies.id, id)).returning();
  if (!row) throw new CustomsError("Pendência não encontrada.");
  await logEv(db, { pendencyId: id, inquiryId: row.inquiryId, action: "pendencia.contato", detail: { nota: note.trim() }, actor: user.email });
  return row;
}

/** Pendência criada no fechamento quando a natureza é de comércio exterior de bens (12xxx). Sem prazo inventado. */
export async function ensureAutoPendency(inquiryId: number, actor: string) {
  try {
    const [inq] = await db.select().from(inquiries).where(eq(inquiries.id, inquiryId)).limit(1);
    const [op] = await db.select({ nature: operations.nature }).from(operations).where(eq(operations.inquiryId, inquiryId)).limit(1);
    const exp = expectedPendency((op?.nature as any)?.code, String((inq?.params as any)?.direction ?? ""));
    if (!inq || !exp) return null;
    const [has] = await db.select({ id: customsPendencies.id }).from(customsPendencies).where(eq(customsPendencies.inquiryId, inquiryId)).limit(1);
    if (has) return null;
    const [row] = await db.insert(customsPendencies).values({ inquiryId, expected: exp.expected, status: exp.status, reason: exp.reason, criticality: "media", createdBy: "sistema" }).returning();
    await logEv(db, { pendencyId: row.id, inquiryId, action: "pendencia.criada", detail: { automatica: true, esperado: EXPECTED_LABEL[exp.expected], estado: exp.status }, actor });
    return row;
  } catch (e) { console.error(`[aduaneiro] consulta ${inquiryId}:`, (e as Error)?.message ?? e); return null; }
}

/** Tudo do controle aduaneiro de uma operação, para a tela da consulta. */
export async function customsPanel(inquiryId: number) {
  const [inq] = await db.select().from(inquiries).where(eq(inquiries.id, inquiryId)).limit(1);
  if (!inq) throw new CustomsError("Operação não encontrada.");
  const [op] = await db.select({ status: operations.status, nature: operations.nature, settledAt: operations.settledAt }).from(operations).where(eq(operations.inquiryId, inquiryId)).limit(1);
  const pend = await db.select().from(customsPendencies).where(eq(customsPendencies.inquiryId, inquiryId)).orderBy(desc(customsPendencies.id));
  const docs = await db.select().from(customsDocuments).where(eq(customsDocuments.clientId, inq.clientId)).orderBy(desc(customsDocuments.id)).limit(100);
  const docIds = docs.map((d) => d.id);
  const allocs = docIds.length ? await db.select().from(customsAllocations).where(inArray(customsAllocations.documentId, docIds)) : [];
  const activeBy = (id: number) => allocs.filter((a) => a.documentId === id && a.status === "ativa").map((a) => ({ amount: n(a.amount) }));
  const evs = await db.select().from(customsEvents)
    .where(or(eq(customsEvents.inquiryId, inquiryId), docIds.length ? inArray(customsEvents.documentId, docIds) : sql`false`))
    .orderBy(desc(customsEvents.id)).limit(80);
  const p = inq.params as any;
  return {
    operation: { status: op?.status ?? null, nature: (op?.nature as any)?.code ?? null, natureLabel: (op?.nature as any)?.label ?? null, settled: !!op?.settledAt, currency: p?.currency ?? null, amount: n(p?.amountForeign), direction: p?.direction ?? null },
    pendencies: pend,
    documents: docs.map((d) => ({ ...d, eligibleAmount: n(d.eligibleAmount), balance: balanceOf(n(d.eligibleAmount), activeBy(d.id)) })),
    allocations: allocs.filter((a) => a.inquiryId === inquiryId).map((a) => ({ ...a, amount: n(a.amount), document: docs.find((d) => d.id === a.documentId) ? { type: docs.find((d) => d.id === a.documentId)!.type, number: docs.find((d) => d.id === a.documentId)!.number } : null })),
    events: evs,
  };
}

/** Relatório da equipe (manual 10.3): pendências abertas com prazo, responsável, último contato, valor vinculado e saldo. */
export async function customsReport() {
  const open = await db.select({ p: customsPendencies, inq: inquiries, cli: hubClients.name, op: operations.status, settledAt: operations.settledAt })
    .from(customsPendencies).innerJoin(inquiries, eq(inquiries.id, customsPendencies.inquiryId)).innerJoin(hubClients, eq(hubClients.id, inquiries.clientId))
    .leftJoin(operations, eq(operations.inquiryId, inquiries.id));
  const rows = open.filter((r) => !PENDENCY_CLOSED.includes(r.p.status as PendencyStatus));
  const ids = [...new Set(rows.map((r) => r.inq.id))];
  const allocs = ids.length ? await db.select().from(customsAllocations).where(and(inArray(customsAllocations.inquiryId, ids), eq(customsAllocations.status, "ativa"))) : [];
  return rows.map((r) => {
    const p = r.inq.params as any;
    const linked = allocs.filter((a) => a.inquiryId === r.inq.id).reduce((s, a) => s + n(a.amount), 0);
    return {
      id: r.p.id, inquiryId: r.inq.id, protocol: r.inq.protocol, client: r.cli, opStatus: r.op, settled: !!r.settledAt, currency: p?.currency ?? null, amount: n(p?.amountForeign),
      linked: Math.round(linked * 100) / 100, expected: r.p.expected, status: r.p.status, dueDate: r.p.dueDate, owner: r.p.owner, criticality: r.p.criticality, lastFollowupAt: r.p.lastFollowupAt,
    };
  });
}
