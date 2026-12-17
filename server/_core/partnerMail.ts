/** Disparo de e-mail para parceiros e instituições, um por destinatário. Só Master. O endereço vem sempre do cadastro. */
import fs from "node:fs";
import path from "node:path";
import { and, desc, eq, gte, inArray, isNull, or } from "drizzle-orm";
import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { db } from "../db";
import { env } from "../env";
import { partners, crmRecords, partnerEmails, sentMessages } from "../schema";
import { router, masterProcedure, audit } from "./trpc";
import { takeAttachments, MAX_FILES } from "./mailAttachments";
import { sendMail, mailLayout } from "./integrations/notify";
import { tooManyTries } from "./google";
import { isHouse } from "./hub/manual";
import { PARTNER_MAIL_TEMPLATES, MAX_COPIES, fillMail, firstEmail, isEmail, parseCopies, type PartnerMailPurpose } from "../../shared/partnerEmail";

export const MAX_RECIPIENTS = 30;
const REPEAT_WINDOW_MS = 10 * 60_000;
const source = z.enum(["cadastro", "base"]);
const content = z.object({
  purpose: z.enum(Object.keys(PARTNER_MAIL_TEMPLATES) as [PartnerMailPurpose, ...PartnerMailPurpose[]]),
  subject: z.string().trim().min(3, "Escreva o assunto.").max(200),
  body: z.string().trim().min(10, "Escreva a mensagem.").max(20000),
  attachContract: z.boolean().default(false),
  fileIds: z.array(z.string().max(40)).max(MAX_FILES, "No máximo 5 arquivos.").default([]),
});

const copies = z.string().max(600).default("").transform((raw, ctx) => {
  const { list, invalid } = parseCopies(raw);
  if (invalid.length) ctx.addIssue({ code: z.ZodIssueCode.custom, message: `E-mail inválido na cópia: ${invalid.join(", ")}` });
  if (list.length > MAX_COPIES) ctx.addIssue({ code: z.ZodIssueCode.custom, message: `No máximo ${MAX_COPIES} endereços em cada campo de cópia.` });
  return list;
});

type Target = { id: number; name: string; contact: string; email: string | null };

async function targets(src: z.infer<typeof source>, ids: number[]): Promise<Target[]> {
  if (src === "cadastro") {
    const rows = await db.select().from(partners).where(inArray(partners.id, ids));
    return rows.filter((p) => !isHouse(p)).map((p) => ({ id: p.id, name: p.name, contact: "", email: firstEmail(p.email) }));
  }
  const rows = await db.select().from(crmRecords).where(and(inArray(crmRecords.id, ids), inArray(crmRecords.kind, ["partner", "institution"])));
  return rows.map((r) => { const d = r.data as Record<string, any>; return { id: r.id, name: String(d.name ?? ""), contact: /@|\d{4}/.test(String(d.contact ?? "")) ? "" : String(d.contact ?? "").trim(), email: firstEmail(d.email) }; });
}

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Assunto e HTML já preenchidos para um destinatário. */
export function renderPartnerMail(subject: string, body: string, to: Pick<Target, "name" | "contact">, sender: string) {
  const v = { nome: (to.contact || to.name).replace(/[\r\n]+/g, " ").trim(), remetente: sender };
  const title = fillMail(subject, v).replace(/[\r\n]+/g, " ");
  const text = fillMail(body, v);
  const blocks = text.split(/\n{2,}/).map((p) => `<p style="margin:0 0 14px;line-height:1.55">${esc(p).replace(/\n/g, "<br>")}</p>`).join("");
  const html = mailLayout(esc(title), `${blocks}<p style="color:#5b6b82;font-size:12px;margin-top:22px">Se não quiser receber mensagens como esta, é só responder avisando.</p>`);
  return { subject: title, text, html };
}

function contractAttachment() {
  const file = path.resolve("server/assets/contrato-cotacao-v1.pdf");
  if (!fs.existsSync(file)) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "O PDF do contrato não foi encontrado no servidor." });
  return [{ filename: "Contrato de Cotacao Proposito Hub v1.pdf", content: fs.readFileSync(file).toString("base64") }];
}

/** Respostas voltam para a caixa de entrada; sem endereço configurado, voltam para quem enviou. */
function mailOpts(actor: { id: number; email: string }, input: { attachContract: boolean; fileIds: string[] }) {
  const from = env.mailInboxFrom || undefined;
  const extra = takeAttachments(actor.id, input.fileIds);
  if (!extra.ok) throw new TRPCError({ code: "BAD_REQUEST", message: extra.reason });
  const attachments = [...(input.attachContract ? contractAttachment() : []), ...extra.files.map((f) => ({ filename: f.filename, content: f.content.toString("base64") }))];
  return { opts: { from, replyTo: from ? from.replace(/^.*<([^>]+)>.*$/, "$1") : actor.email, ...(attachments.length ? { attachments } : {}) }, files: extra.files.map((f) => f.filename).join(", ") };
}

const sending = new Set<string>();
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const partnerMailRouter = router({
  recipients: masterProcedure.input(z.object({ source, ids: z.array(z.number().int()).min(1).max(MAX_RECIPIENTS) })).query(async ({ input }) => targets(input.source, input.ids)),

  history: masterProcedure.input(z.object({ source, id: z.number().int() })).query(({ input }) =>
    db.select().from(partnerEmails).where(and(eq(partnerEmails.source, input.source), eq(partnerEmails.refId, input.id))).orderBy(desc(partnerEmails.id)).limit(20)),

  /** Preenche o e-mail que falta no cadastro, sem substituir um que já exista. */
  saveEmail: masterProcedure.input(z.object({ source, id: z.number().int(), email: z.string().trim().max(160).refine(isEmail, "E-mail inválido.") })).mutation(async ({ input, ctx }) => {
    const [t] = await targets(input.source, [input.id]);
    if (!t) throw new TRPCError({ code: "NOT_FOUND", message: "Cadastro não encontrado." });
    if (t.email) throw new TRPCError({ code: "CONFLICT", message: "Esse cadastro já tem e-mail. Para trocar, edite o cadastro." });
    const email = input.email.toLowerCase();
    if (input.source === "cadastro") await db.update(partners).set({ email }).where(eq(partners.id, t.id));
    else {
      const [r] = await db.select().from(crmRecords).where(eq(crmRecords.id, t.id)).limit(1);
      // manualKeys: a reimportação da planilha não apaga o que foi digitado aqui
      await db.update(crmRecords).set({ data: { ...(r.data as Record<string, any>), email }, manualKeys: [...new Set([...(r.manualKeys ?? []), "email"])], updatedAt: new Date(), updatedBy: ctx.user.email }).where(eq(crmRecords.id, r.id));
      if (r.partnerId) await db.update(partners).set({ email }).where(and(eq(partners.id, r.partnerId), or(isNull(partners.email), eq(partners.email, ""))));
    }
    await audit(ctx.user.email, "partner.email.save", input.source, t.id, { nome: t.name, email });
    return { email };
  }),

  preview: masterProcedure.input(content.extend({ source, id: z.number().int() })).mutation(async ({ input, ctx }) => {
    const [t] = await targets(input.source, [input.id]);
    if (!t) throw new TRPCError({ code: "NOT_FOUND", message: "Cadastro não encontrado." });
    const m = renderPartnerMail(input.subject, input.body, t, ctx.user.name);
    return { subject: m.subject, html: m.html };
  }),

  /** Manda o mesmo e-mail só para quem está logado, para conferir antes. */
  test: masterProcedure.input(content.extend({ source, id: z.number().int() })).mutation(async ({ input, ctx }) => {
    if (tooManyTries(`partnermailtest:${ctx.user.id}`, 20)) throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "Muitos testes seguidos. Aguarde alguns minutos." });
    const [t] = await targets(input.source, [input.id]);
    if (!t) throw new TRPCError({ code: "NOT_FOUND", message: "Cadastro não encontrado." });
    const m = renderPartnerMail(input.subject, input.body, t, ctx.user.name);
    const r = await sendMail(ctx.user.email, `[Teste] ${m.subject}`, m.html, mailOpts(ctx.user, input).opts);
    if (!r.ok) throw new TRPCError({ code: "BAD_GATEWAY", message: "O teste não saiu. Veja o motivo no Registro do sistema, em E-mails." });
    return { to: ctx.user.email, simulated: !!r.dev };
  }),

  send: masterProcedure.input(content.extend({ source, ids: z.array(z.number().int()).min(1).max(MAX_RECIPIENTS), repeat: z.boolean().default(false), cc: copies, bcc: copies })).mutation(async ({ input, ctx }) => {
    if (tooManyTries(`partnermail:${ctx.user.id}`, 20)) throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "Muitos envios seguidos. Aguarde alguns minutos." });
    const list = await targets(input.source, [...new Set(input.ids)]);
    const { opts, files } = mailOpts(ctx.user, input);
    const results: { id: number; name: string; status: "enviado" | "falhou" | "simulado" | "sem_email" | "repetido" }[] = [];
    const seen = new Set<string>();
    for (const t of list) {
      if (!t.email) { results.push({ id: t.id, name: t.name, status: "sem_email" }); continue; }
      const m = renderPartnerMail(input.subject, input.body, t, ctx.user.name);
      const key = `${t.email}|${m.subject}`;
      const recent = input.repeat ? [] : await db.select({ id: partnerEmails.id }).from(partnerEmails)
        .where(and(eq(partnerEmails.toAddress, t.email), eq(partnerEmails.subject, m.subject), inArray(partnerEmails.status, ["enviado", "simulado"]), gte(partnerEmails.createdAt, new Date(Date.now() - REPEAT_WINDOW_MS)))).limit(1);
      if (seen.has(key) || sending.has(key) || recent.length) { results.push({ id: t.id, name: t.name, status: "repetido" }); continue; }
      seen.add(key); sending.add(key);
      try {
        // quem já é o destinatário não entra de novo como cópia
        const cc = input.cc.filter((e) => e !== t.email), bcc = input.bcc.filter((e) => e !== t.email && !cc.includes(e));
        const r = await sendMail(t.email, m.subject, m.html, { ...opts, cc, bcc });
        const status = !r.ok ? "falhou" : r.dev ? "simulado" : "enviado";
        await db.insert(partnerEmails).values({ source: input.source, refId: t.id, toAddress: t.email, purpose: input.purpose, subject: m.subject, body: m.text, attachContract: input.attachContract, cc: cc.join(", "), bcc: bcc.join(", "), files, status, sentBy: ctx.user.email });
        if (r.ok) await db.insert(sentMessages).values({ toAddress: t.email, subject: m.subject, body: m.text, sentBy: ctx.user.email });
        results.push({ id: t.id, name: t.name, status });
        if (!r.dev) await pause(600); // limite do Resend: 2 envios por segundo
      } finally { sending.delete(key); }
    }
    await audit(ctx.user.email, "partner.email", input.source, input.ids.join(",").slice(0, 100), { purpose: input.purpose, total: results.length, ok: results.filter((r) => r.status === "enviado" || r.status === "simulado").length });
    return { results };
  }),
});
