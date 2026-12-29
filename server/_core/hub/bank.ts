/**
 * Aprovação do cliente por instituição (Gate 1) e instruções bancárias de câmbio.
 * Manual operacional de câmbio v001, itens 3.5 e 4. Regras puras em shared/fxbank.ts.
 * Dados bancários só para a equipe; conta inteira só para o Master. Auditoria sem dado bancário.
 */
import { and, desc, eq, ne } from "drizzle-orm";
import { db } from "../../db";
import { appSettings, fxBankApprovals, fxBankInstructions, hubClients, partners, users } from "../../schema";
import { gate1Error, taxRuleError, instructionError, confirmError, maskAccount, normalizeRules, manualFxError, fullyExempt, type TaxExempt, type FxRules, type InstructionInput, type BankApprovalStatus } from "../../../shared/fxbank";
import { isHouse } from "./manual";
import { taxFor } from "./taxes";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type User = typeof users.$inferSelect;
export class BankError extends Error {}
const RULES_KEY = "fx_rules";

export async function getFxRules(tx: Tx | typeof db = db): Promise<FxRules> {
  const [row] = await tx.select().from(appSettings).where(eq(appSettings.key, RULES_KEY)).limit(1);
  return normalizeRules(row?.value);
}
/** Grava só as travas enviadas; as outras ficam como estão. */
export async function saveFxRules(rules: Partial<FxRules>, by: string) {
  const value = normalizeRules({ ...(await getFxRules()), ...Object.fromEntries(Object.entries(rules).filter(([, v]) => v !== undefined)) });
  await db.insert(appSettings).values({ key: RULES_KEY, value, updatedBy: by, updatedAt: new Date() })
    .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedBy: by, updatedAt: new Date() } });
  return value;
}

async function checkPair(clientId: number, partnerId: number) {
  const [c] = await db.select({ id: hubClients.id }).from(hubClients).where(eq(hubClients.id, clientId)).limit(1);
  if (!c) throw new BankError("Cliente não encontrado.");
  const [p] = await db.select().from(partners).where(eq(partners.id, partnerId)).limit(1);
  if (!p || isHouse(p) || !(p.roles ?? []).includes("instituicao")) throw new BankError("Escolha a instituição financeira.");
}

export interface ApprovalSave {
  clientId: number; partnerId: number; status: BankApprovalStatus; protocol?: string | null; submittedAt?: string | null;
  limitAmount?: number | null; limitCurrency?: string | null; validUntil?: string | null; purposes?: string | null; representative?: string | null; note?: string | null;
}

/** Master grava a situação do cadastro do cliente numa instituição. Um registro por par, atualizado no lugar e auditado. */
export async function saveApproval(a: ApprovalSave, user: User) {
  await checkPair(a.clientId, a.partnerId);
  const values = {
    status: a.status, protocol: a.protocol?.trim() || null, submittedAt: a.submittedAt ? new Date(a.submittedAt) : null,
    limitAmount: a.limitAmount != null ? String(a.limitAmount) : null, limitCurrency: a.limitCurrency?.trim().toUpperCase() || null,
    validUntil: a.validUntil || null, purposes: a.purposes?.trim() || null, representative: a.representative?.trim() || null, note: a.note?.trim() || null,
    updatedBy: user.email, updatedAt: new Date(),
  };
  if (a.status === "aprovado" && !values.representative) throw new BankError("Para aprovar, registre o representante autorizado do cliente.");
  const [before] = await db.select().from(fxBankApprovals).where(and(eq(fxBankApprovals.clientId, a.clientId), eq(fxBankApprovals.partnerId, a.partnerId))).limit(1);
  const [row] = await db.insert(fxBankApprovals).values({ clientId: a.clientId, partnerId: a.partnerId, ...values })
    .onConflictDoUpdate({ target: [fxBankApprovals.clientId, fxBankApprovals.partnerId], set: values }).returning();
  return { row, before: before ? { status: before.status, validUntil: before.validUntil, limitAmount: before.limitAmount } : null };
}

export async function addInstruction(clientId: number, partnerId: number, i: InstructionInput, user: User) {
  await checkPair(clientId, partnerId);
  const err = instructionError(i); if (err) throw new BankError(err);
  const t = (s?: string | null) => s?.trim() || null;
  const [row] = await db.insert(fxBankInstructions).values({
    clientId, partnerId, direction: i.direction, counterpartyName: i.counterpartyName.trim(), country: i.country.trim(), bankName: t(i.bankName),
    account: t(i.account)?.replace(/\s/g, "") ?? null, swift: t(i.swift)?.toUpperCase().replace(/\s/g, "") ?? null, routing: t(i.routing), intermediary: t(i.intermediary),
    charges: t(i.charges), details: t(i.details), createdBy: user.email,
  }).returning();
  return row;
}

/** Confirmação por canal independente. A confirmada anterior do mesmo cliente, instituição e sentido vira substituída. */
export async function confirmInstruction(id: number, channel: string, user: User) {
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(fxBankInstructions).where(eq(fxBankInstructions.id, id)).limit(1);
    if (!row) throw new BankError("Instrução não encontrada.");
    if (row.status !== "a_confirmar") throw new BankError("Esta instrução não está aguardando confirmação.");
    const err = confirmError(row.createdBy, user, channel); if (err) throw new BankError(err);
    const replaced = await tx.update(fxBankInstructions).set({ status: "substituida" })
      .where(and(eq(fxBankInstructions.clientId, row.clientId), eq(fxBankInstructions.partnerId, row.partnerId), eq(fxBankInstructions.direction, row.direction), eq(fxBankInstructions.status, "confirmada"), ne(fxBankInstructions.id, row.id)))
      .returning({ id: fxBankInstructions.id });
    await tx.update(fxBankInstructions).set({ status: "confirmada", confirmChannel: channel.trim(), confirmedBy: user.email, confirmedAt: new Date() }).where(eq(fxBankInstructions.id, id));
    return { row, replaced: replaced.map((r) => r.id) };
  });
}

export async function discardInstruction(id: number) {
  const [row] = await db.update(fxBankInstructions).set({ status: "descartada" }).where(and(eq(fxBankInstructions.id, id), eq(fxBankInstructions.status, "a_confirmar"))).returning();
  if (!row) throw new BankError("Só uma instrução ainda não confirmada pode ser descartada.");
  return row;
}

/** Painel da equipe: aprovações e instruções do cliente por instituição. Conta inteira só para o Master. */
export async function bankPanel(clientId: number, user: User) {
  const full = user.role === "master";
  const approvals = await db.select({ a: fxBankApprovals, inst: partners.name }).from(fxBankApprovals).innerJoin(partners, eq(partners.id, fxBankApprovals.partnerId))
    .where(eq(fxBankApprovals.clientId, clientId)).orderBy(partners.name);
  const instructions = await db.select({ i: fxBankInstructions, inst: partners.name }).from(fxBankInstructions).innerJoin(partners, eq(partners.id, fxBankInstructions.partnerId))
    .where(and(eq(fxBankInstructions.clientId, clientId), ne(fxBankInstructions.status, "descartada"))).orderBy(desc(fxBankInstructions.id)).limit(50);
  return {
    rules: await getFxRules(),
    approvals: approvals.map(({ a, inst }) => ({ ...a, institution: inst, limitAmount: a.limitAmount != null ? Number(a.limitAmount) : null })),
    instructions: instructions.map(({ i, inst }) => ({ ...i, institution: inst, account: full ? i.account : maskAccount(i.account) })),
  };
}

/** Trava do lançamento à mão. Devolve o motivo da recusa, ou null. */
export async function manualFxGate(role: string, reason?: string | null) {
  return (await getFxRules()).restrictManualFx ? manualFxError(role, reason) : null;
}

/** Trava fiscal, ligada pelo Master: IOF e IR têm que vir da tabela por finalidade. Vale na proposta e no fechamento. */
export async function taxGateError(tx: Tx, a: { purpose?: string | null; direction: string; iofPct: number; irPct: number; exempt?: TaxExempt | null }): Promise<string | null> {
  if (!(await getFxRules(tx)).requireTaxRule) return null;
  if (fullyExempt(a.exempt, a.direction)) return null;
  const rule = await taxFor(a.purpose, a.direction as "saida" | "entrada", tx);
  return taxRuleError(rule && { iofPct: a.exempt?.iof ? 0 : rule.iofPct, irPct: a.exempt?.ir ? 0 : rule.irPct }, { iofPct: a.iofPct, irPct: a.irPct }, a.purpose);
}

/**
 * Travas do fechamento, ligadas pelo Master: aprovação vigente na instituição (Gate 1) e instrução confirmada.
 * Roda dentro da transação do fechamento.
 */
export async function closingGateError(tx: Tx, a: { clientId: number; partnerId: number | null; direction: string; amountForeign: number; currency: string }): Promise<string | null> {
  const rules = await getFxRules(tx);
  if (!rules.requireBankApproval && !rules.requireConfirmedInstruction) return null;
  if (!a.partnerId) return "A proposta confirmada não tem instituição de origem.";
  if (rules.requireBankApproval) {
    const [ap] = await tx.select().from(fxBankApprovals).where(and(eq(fxBankApprovals.clientId, a.clientId), eq(fxBankApprovals.partnerId, a.partnerId))).limit(1);
    const err = gate1Error(ap ?? null, { amountForeign: a.amountForeign, currency: a.currency });
    if (err) return err;
  }
  if (rules.requireConfirmedInstruction) {
    const [ins] = await tx.select({ id: fxBankInstructions.id }).from(fxBankInstructions)
      .where(and(eq(fxBankInstructions.clientId, a.clientId), eq(fxBankInstructions.partnerId, a.partnerId), eq(fxBankInstructions.direction, a.direction), eq(fxBankInstructions.status, "confirmada"))).limit(1);
    if (!ins) return a.direction === "saida" ? "Falta a instrução de remessa confirmada para esta instituição (beneficiário, banco e SWIFT)." : "Falta a instrução de recebimento confirmada para esta instituição.";
  }
  return null;
}
