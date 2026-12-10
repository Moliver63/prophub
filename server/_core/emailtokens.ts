import crypto from "node:crypto";
import { and, eq, desc, isNull, gt } from "drizzle-orm";
import { db } from "../db";
import { env } from "../env";
import { users, emailTokens } from "../schema";
import { sendMail, mailLayout } from "./integrations/notify";
import { TOKEN_TTL_MS, RESEND_GAP_MS, tokenState, TOKEN_MESSAGE, mailStatus, type TokenPurpose, type MailStatus } from "../../shared/identity";

type User = typeof users.$inferSelect;
const hash = (raw: string) => crypto.createHash("sha256").update(raw).digest("hex");

/** Cria um link de uso único. Links anteriores do mesmo tipo deixam de valer. */
async function issue(u: User, purpose: TokenPurpose) {
  const raw = crypto.randomBytes(32).toString("base64url");
  const now = new Date();
  await db.update(emailTokens).set({ usedAt: now }).where(and(eq(emailTokens.userId, u.id), eq(emailTokens.purpose, purpose), isNull(emailTokens.usedAt)));
  await db.insert(emailTokens).values({ userId: u.id, purpose, tokenHash: hash(raw), email: u.email.toLowerCase(), expiresAt: new Date(now.getTime() + TOKEN_TTL_MS[purpose]) });
  return raw;
}

/** true se já saiu um link deste tipo para a conta há menos de RESEND_GAP_MS. */
export async function sentRecently(userId: number, purpose: TokenPurpose) {
  const [last] = await db.select({ at: emailTokens.createdAt }).from(emailTokens)
    .where(and(eq(emailTokens.userId, userId), eq(emailTokens.purpose, purpose), gt(emailTokens.createdAt, new Date(Date.now() - RESEND_GAP_MS))))
    .orderBy(desc(emailTokens.id)).limit(1);
  return !!last;
}

export async function sendVerification(u: User): Promise<MailStatus> {
  const raw = await issue(u, "verify");
  const link = `${env.appUrl}/confirmar-email?token=${raw}`;
  const r = await sendMail(u.email, "Confirme seu e-mail no Propósito Hub", mailLayout("Confirme seu e-mail",
    `<p>Olá, ${escapeHtml(u.name)}.</p><p>Para liberar suas demandas e consultas, confirme que este e-mail é seu:</p><p><a href="${link}">${link}</a></p><p style="color:#5b6b80;font-size:13px">O link vale por 48 horas. Se não foi você que criou a conta, ignore esta mensagem.</p>`));
  return mailStatus(r);
}

export async function sendReset(u: User): Promise<MailStatus> {
  const raw = await issue(u, "reset");
  const link = `${env.appUrl}/redefinir-senha?token=${raw}`;
  const r = await sendMail(u.email, "Redefinição de senha do Propósito Hub", mailLayout("Redefinir senha",
    `<p>Olá, ${escapeHtml(u.name)}.</p><p>Recebemos um pedido para redefinir a senha da sua conta. Para criar uma nova senha, abra:</p><p><a href="${link}">${link}</a></p><p style="color:#5b6b80;font-size:13px">O link vale por 1 hora e só pode ser usado uma vez. Se não foi você, ignore: sua senha atual continua valendo.</p>`));
  return mailStatus(r);
}

/** Confere e consome o link. Devolve o usuário ou a mensagem de erro para a tela. */
export async function consume(raw: string, purpose: TokenPurpose): Promise<{ user: User } | { error: string }> {
  const [t] = await db.select().from(emailTokens).where(eq(emailTokens.tokenHash, hash(raw))).limit(1);
  if (!t) return { error: "Link inválido." };
  const [u] = await db.select().from(users).where(eq(users.id, t.userId)).limit(1);
  if (!u || !u.active) return { error: "Conta indisponível." };
  const st = tokenState(t, purpose, u.email);
  if (st !== "ok") return { error: TOKEN_MESSAGE[st] };
  // Consome de forma atômica: dois cliques simultâneos não usam o mesmo link.
  const done = await db.update(emailTokens).set({ usedAt: new Date() }).where(and(eq(emailTokens.id, t.id), isNull(emailTokens.usedAt))).returning({ id: emailTokens.id });
  if (!done.length) return { error: TOKEN_MESSAGE.usado };
  return { user: u };
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}
