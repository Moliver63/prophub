import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { env } from "../../env";
import { db } from "../../db";
import { TRPCError } from "@trpc/server";
import { inboxMessages, sentMessages } from "../../schema";
import { sendMail } from "./notify";

/** Verifica a assinatura Svix que o Resend usa nos webhooks (HMAC-SHA256 sobre id.timestamp.corpo). Sem dependência extra. */
export function verifySvix(secret: string, h: { id?: string; timestamp?: string; signature?: string }, raw: Buffer, now = Date.now()): boolean {
  if (!secret || !h.id || !h.timestamp || !h.signature) return false;
  const ts = Number(h.timestamp);
  if (!Number.isFinite(ts) || Math.abs(now / 1000 - ts) > 300) return false;
  let key: Buffer;
  try { key = Buffer.from(secret.replace(/^whsec_/, ""), "base64"); } catch { return false; }
  const expected = crypto.createHmac("sha256", key).update(`${h.id}.${h.timestamp}.${raw.toString("utf8")}`).digest();
  return h.signature.split(" ").some((part) => {
    const [ver, sig] = part.split(",");
    if (ver !== "v1" || !sig) return false;
    const got = Buffer.from(sig, "base64");
    return got.length === expected.length && crypto.timingSafeEqual(got, expected);
  });
}

const stripHtml = (h: string) => h.replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>/gi, "\n").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/[ \t]+/g, " ").trim();

/** Resultado: "ok" (salvo ou já existia), "ignorado" (evento que não é e-mail recebido) ou "falhou" (o Resend deve tentar de novo). */
export async function handleResendEvent(event: any, fetchImpl: typeof fetch = fetch): Promise<"ok" | "ignorado" | "falhou"> {
  const data = event?.data ?? {};
  if (event?.type !== "email.received" || !data.email_id || !env.resendKey) return "ignorado";
  try {
    const exists = await db.select({ id: inboxMessages.id }).from(inboxMessages).where(eq(inboxMessages.resendEmailId, String(data.email_id))).limit(1);
    if (exists.length) return "ok";
    const r = await fetchImpl(`https://api.resend.com/emails/receiving/${encodeURIComponent(String(data.email_id))}`, { headers: { Authorization: `Bearer ${env.resendKey}` }, signal: AbortSignal.timeout(8000) });
    const m: any = await r.json();
    if (!r.ok || m?.error) return "falhou";
    const attachments = Array.isArray(m.attachments) && m.attachments.length ? m.attachments.map((a: any) => ({ id: String(a.id), filename: String(a.filename || "arquivo").slice(0, 200), size: Number(a.size) || 0, contentType: String(a.content_type || "") })) : null;
    const text = (typeof m.text === "string" && m.text.trim()) ? m.text : typeof m.html === "string" ? stripHtml(m.html) : "";
    await db.insert(inboxMessages).values({
      resendEmailId: String(data.email_id),
      fromAddress: String(m.from || "desconhecido").slice(0, 300),
      toAddress: Array.isArray(m.to) ? m.to.join(", ").slice(0, 300) : String(m.to || "").slice(0, 300),
      subject: String(m.subject || "(sem assunto)").slice(0, 500),
      bodyText: text.slice(0, 200_000) || null,
      attachments,
    }).onConflictDoNothing();
    return "ok";
  } catch { return "falhou"; }
}

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Envia resposta ou e-mail novo pela caixa de entrada e guarda em Enviados. Erro de envio sobe para a tela. */
export async function sendInboxMail(actor: string, to: string, subject: string, body: string, quote?: { from: string; date: Date; body: string }, originId?: number) {
  const q = quote ? `<blockquote style="margin:16px 0 0;padding-left:12px;border-left:3px solid #c8d0dc;color:#5a6577;font-size:13px"><p>Em ${esc(quote.date.toLocaleString("pt-BR"))}, ${esc(quote.from)} escreveu:</p>${esc(quote.body.slice(0, 4000)).replace(/\n/g, "<br>")}</blockquote>` : "";
  const html = `<div style="font-family:system-ui,sans-serif;font-size:15px;color:#192943">${esc(body).replace(/\n/g, "<br>")}${q}</div>`;
  const from = env.mailInboxFrom || undefined;
  const r = await sendMail(to, subject, html, { from, replyTo: from ? from.replace(/^.*<([^>]+)>.*$/, "$1") : undefined });
  if (!r.ok) throw new TRPCError({ code: "BAD_GATEWAY", message: "Não foi possível enviar agora. Veja o motivo no Registro do sistema." });
  await db.insert(sentMessages).values({ originMessageId: originId ?? null, toAddress: to.slice(0, 300), subject: subject.slice(0, 500), body, sentBy: actor });
}
