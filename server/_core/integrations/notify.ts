import crypto from "node:crypto";
import { and, eq, lte } from "drizzle-orm";
import { env } from "../../env";
import { db } from "../../db";
import { webhooks, outbox, mailLog } from "../../schema";

/** E-mail transacional via Resend. Sem chave, só registra no log (modo desenvolvimento). */
async function logMail(toEmail: string, subject: string, status: "enviado" | "falhou" | "simulado", providerId?: string | null, error?: string | null) {
  try { await db.insert(mailLog).values({ toEmail: toEmail.slice(0, 200), subject: subject.slice(0, 300), status, providerId: providerId ?? null, error: error ? error.slice(0, 300) : null }); } catch { /* o histórico nunca derruba o envio */ }
}

export async function sendMail(to: string, subject: string, html: string, opts: { from?: string; replyTo?: string; cc?: string[]; bcc?: string[]; attachments?: { filename: string; content: string }[] } = {}) {
  if (!env.resendKey) { console.log(`[mail:dev] para=${to} assunto=${subject}`); await logMail(to, subject, "simulado"); return { ok: true, dev: true }; }
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.resendKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: opts.from || env.mailFrom, to, subject, html, ...(opts.replyTo ? { reply_to: opts.replyTo } : {}), ...(opts.attachments ? { attachments: opts.attachments } : {}), ...(opts.cc?.length ? { cc: opts.cc } : {}), ...(opts.bcc?.length ? { bcc: opts.bcc } : {}) }),
      signal: AbortSignal.timeout(opts.attachments ? 20000 : 10000),
    });
    const j: any = await r.json().catch(() => ({}));
    await logMail(to, subject, r.ok ? "enviado" : "falhou", j?.id, r.ok ? null : j?.message ?? `HTTP ${r.status}`);
    return { ok: r.ok };
  } catch (e) { await logMail(to, subject, "falhou", null, e instanceof Error ? e.message : "erro de rede"); return { ok: false }; }
}

/** Aviso interno por WhatsApp Cloud API (opcional). */
export async function whatsappNotify(text: string) {
  if (!env.whatsappToken || !env.whatsappPhoneId || !env.whatsappNotify) return { ok: false, skipped: true };
  try {
    const r = await fetch(`https://graph.facebook.com/v21.0/${env.whatsappPhoneId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${env.whatsappToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", to: env.whatsappNotify, type: "text", text: { body: text } }),
      signal: AbortSignal.timeout(10000),
    });
    return { ok: r.ok };
  } catch { return { ok: false }; }
}

export const mailLayout = (title: string, body: string) => `<div style="font-family:system-ui,sans-serif;max-width:560px;margin:auto;color:#192943"><div style="background:#000f2e;color:#fff;padding:18px 22px;font-size:14px;letter-spacing:.12em">PROPÓSITO · HUB FINANCEIRO</div><div style="padding:22px;border:1px solid #dce4ed;border-top:0"><h2 style="margin:0 0 12px;font-size:20px">${title}</h2>${body}</div></div>`;

/**
 * Eventos para CRM, ERP e automações. Cada evento vira linhas na fila (outbox), uma por webhook interessado,
 * entregues com assinatura HMAC-SHA256 e retentativa. Falha esgotada fica visível para tratar na mão.
 */
export async function emitEvent(event: string, data: unknown) {
  try {
    const hooks = await db.select().from(webhooks).where(eq(webhooks.active, true));
    const rows = hooks.filter((h) => h.events.includes(event) || h.events.includes("*")).map((h) => ({ event, webhookId: h.id, payload: { event, data, at: new Date().toISOString() } as Record<string, any> }));
    if (rows.length) { await db.insert(outbox).values(rows); void processOutbox(); }
  } catch { /* evento nunca derruba a operação */ }
}

let processing = false;
export async function processOutbox() {
  if (processing) return { delivered: 0, failed: 0 };
  processing = true; let delivered = 0, failed = 0;
  try {
    const due = await db.select().from(outbox).where(and(eq(outbox.status, "pendente"), lte(outbox.nextAttemptAt, new Date()))).limit(25);
    for (const o of due) {
      const [h] = o.webhookId ? await db.select().from(webhooks).where(eq(webhooks.id, o.webhookId)).limit(1) : [];
      if (!h || !h.active) { await db.update(outbox).set({ status: "falhou", lastError: "webhook removido ou inativo" }).where(eq(outbox.id, o.id)); failed++; continue; }
      const body = JSON.stringify(o.payload);
      const ts = String(Math.floor(Date.now() / 1000));
      const sig = crypto.createHmac("sha256", h.secret).update(`${ts}.${body}`).digest("hex");
      try {
        const r = await fetch(h.url, { method: "POST", headers: { "Content-Type": "application/json", "X-Hub-Timestamp": ts, "X-Hub-Signature": `sha256=${sig}`, "X-Hub-Event": o.event, "X-Hub-Delivery": String(o.id) }, body, signal: AbortSignal.timeout(8000) });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        await db.update(outbox).set({ status: "entregue", attempts: o.attempts + 1, deliveredAt: new Date(), lastError: null }).where(eq(outbox.id, o.id));
        await db.update(webhooks).set({ lastStatus: "200" }).where(eq(webhooks.id, h.id)); delivered++;
      } catch (e: any) {
        const attempts = o.attempts + 1; const dead = attempts >= 5;
        await db.update(outbox).set({ attempts, status: dead ? "falhou" : "pendente", lastError: String(e.message).slice(0, 120), nextAttemptAt: new Date(Date.now() + Math.min(3600, 30 * 2 ** attempts) * 1000) }).where(eq(outbox.id, o.id));
        await db.update(webhooks).set({ lastStatus: `erro: ${String(e.message).slice(0, 50)}` }).where(eq(webhooks.id, h.id)); if (dead) failed++;
      }
    }
  } finally { processing = false; }
  return { delivered, failed };
}

export async function verifyTurnstile(token: string | undefined, ip?: string) {
  if (!env.turnstileSecret) return true; // desligado sem segredo
  if (!token) return false;
  try {
    const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ secret: env.turnstileSecret, response: token, ...(ip ? { remoteip: ip } : {}) }),
    });
    return ((await r.json()) as { success?: boolean }).success === true;
  } catch { return false; }
}
