/** "Falta fazer" do Master: junta os fatos do banco, mostra no painel e manda o resumo por e-mail. Regras em shared/pending.ts. */
import { and, eq, isNull, isNotNull, inArray, lt, notInArray, sql } from "drizzle-orm";
import { db } from "../../db";
import { appSettings, closings, customsPendencies, fxBankApprovals, fxBankInstructions, fxBankTaxRates, fxTaxRates, inquiries, operations, partners, users } from "../../schema";
import { env } from "../../env";
import { sendMail, mailLayout } from "../integrations/notify";
import { getFxRules } from "./bank";
import { isHouse } from "./manual";
import { PENDENCY_CLOSED } from "../../../shared/customs";
import { buildPending, reminderDue, type ReminderState } from "../../../shared/pending";

const KEY = "pending_reminder";
const count = sql<number>`count(*)::int`;

export async function pendingItems() {
  const rules = await getFxRules();
  const rates = [
    ...(await db.select({ purpose: fxTaxRates.purpose, direction: fxTaxRates.direction }).from(fxTaxRates).where(eq(fxTaxRates.active, true))),
    ...(await db.select({ purpose: fxBankTaxRates.purpose, direction: fxBankTaxRates.direction }).from(fxBankTaxRates).where(eq(fxBankTaxRates.active, true))),
  ];
  const rows = await db.select({ protocol: inquiries.protocol, params: inquiries.params, clientId: inquiries.clientId, mode: inquiries.requestMode, op: operations.status })
    .from(inquiries).leftJoin(operations, eq(operations.inquiryId, inquiries.id)).where(eq(inquiries.product, "cambio"));
  const requests = rows.filter((r) => r.mode === "manual" && !r.op);
  const openClients = [...new Set(rows.filter((r) => (r.mode === "manual" && !r.op) || (r.op && !["contratada", "liquidada", "cancelada"].includes(r.op))).map((r) => r.clientId))];
  const approved = openClients.length ? await db.selectDistinct({ id: fxBankApprovals.clientId }).from(fxBankApprovals).where(and(inArray(fxBankApprovals.clientId, openClients), eq(fxBankApprovals.status, "aprovado"))) : [];
  const insts = (await db.select().from(partners).where(eq(partners.active, true))).filter((p) => !isHouse(p) && (p.roles ?? []).includes("instituicao"));
  const [ins] = await db.select({ n: count }).from(fxBankInstructions).where(eq(fxBankInstructions.status, "a_confirmar"));
  const [ref] = await db.select({ n: count }).from(operations).where(and(eq(operations.bankReferenceTemp, true), inArray(operations.status, ["contratada", "liquidada"])));
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const [cus] = await db.select({ n: count }).from(customsPendencies).where(and(isNotNull(customsPendencies.dueDate), lt(customsPendencies.dueDate, today), notInArray(customsPendencies.status, [...PENDENCY_CLOSED])));
  const [com] = await db.select({ n: count }).from(closings).where(and(isNull(closings.reversedAt), sql`jsonb_typeof(${closings.economics}->'missingRules') = 'array'`, sql`${closings.economics}->'missingRules' <> '[]'::jsonb`));
  return buildPending({
    taxRequired: rules.requireTaxRule, rates, requests: requests.map((r) => ({ protocol: r.protocol, purpose: (r.params as any)?.purpose, direction: (r.params as any)?.direction })),
    activeInstitutions: insts.length, approvalRequired: rules.requireBankApproval, clientsWithoutApproval: openClients.length - approved.length,
    instructionsToConfirm: ins.n, provisionalReferences: ref.n, customsOverdue: cus.n, closingsWithoutCommissionRule: com.n,
  });
}

/** Um e-mail de resumo para cada Master ativo, quando for a hora. Sem dados de clientes. Devolve para quantos saiu. */
export async function sendPendingReminder(now = new Date()): Promise<number> {
  const items = await pendingItems(); const keys = items.map((i) => i.key);
  const [row] = await db.select().from(appSettings).where(eq(appSettings.key, KEY)).limit(1);
  if (!reminderDue(keys, (row?.value ?? {}) as ReminderState, now)) return 0;
  const masters = await db.select({ email: users.email }).from(users).where(and(eq(users.role, "master"), eq(users.active, true)));
  const body = `<p>Falta concluir no Hub para o câmbio operar:</p><ul>${items.map((i) => `<li><b>${i.title}.</b> ${i.detail} <a href="${env.appUrl}${i.link}">${i.action}</a></li>`).join("")}</ul><p>A lista completa fica no Início do painel e some conforme cada item é resolvido.</p>`;
  let sent = 0;
  for (const m of masters) if ((await sendMail(m.email, `Falta fazer no Hub: ${items.length === 1 ? items[0].title : `${items.length} pendências`}`, mailLayout("Falta fazer no Hub", body))).ok) sent++;
  if (sent) {
    const value: ReminderState = { lastSentAt: now.toISOString(), keys };
    await db.insert(appSettings).values({ key: KEY, value, updatedBy: "sistema" }).onConflictDoUpdate({ target: appSettings.key, set: { value, updatedBy: "sistema", updatedAt: now } });
  }
  return sent;
}
