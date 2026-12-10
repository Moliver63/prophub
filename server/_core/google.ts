import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import type { Express, Request, Response } from "express";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { and, eq, isNull } from "drizzle-orm";
import { env } from "../env";
import { db } from "../db";
import { users, authIdentities, staffInvites } from "../schema";
import { inviteState } from "../../shared/staff";
import { signSession, setSession, userFromRequest } from "./auth";
import { audit } from "./trpc";
import { decideGoogle, type GoogleProfile } from "../../shared/oauth";

/** Em produção os endereços do Google são fixos. Os overrides existem só para testar com um Google simulado. */
const dev = !env.isProd;
const URLS = {
  auth: (dev && process.env.GOOGLE_AUTH_URL) || "https://accounts.google.com/o/oauth2/v2/auth",
  token: (dev && process.env.GOOGLE_TOKEN_URL) || "https://oauth2.googleapis.com/token",
  jwks: (dev && process.env.GOOGLE_JWKS_URL) || "https://www.googleapis.com/oauth2/v3/certs",
  issuers: dev && process.env.GOOGLE_ISSUER ? [process.env.GOOGLE_ISSUER] : ["https://accounts.google.com", "accounts.google.com"],
};
let jwks: ReturnType<typeof createRemoteJWKSet> | null = null;

export const googleEnabled = () => !!(env.googleClientId && env.googleClientSecret);
export const googleCallbackUrl = () => env.googleCallbackUrl || `${env.appUrl.replace(/\/$/, "")}/api/auth/google/callback`;

const OAUTH_COOKIE = "ph_goauth";
const PENDING_COOKIE = "ph_gpend";
const b64url = (b: Buffer) => b.toString("base64url");
const rand = (n: number) => crypto.randomBytes(n).toString("base64url");
const cookieBase = { httpOnly: true, sameSite: "lax" as const, secure: env.isProd };

export const homeFor = (role: string) => (["master", "analista"].includes(role) ? "/admin" : role === "indicador" ? "/portal" : "/hub");

export type Pending = { typ: "link" | "signup"; sub: string; email: string; name: string; uid?: number; inv?: number };
export function setPending(res: Response, p: Pending) {
  res.cookie(PENDING_COOKIE, jwt.sign(p, env.jwtSecret, { expiresIn: "15m" }), { ...cookieBase, path: "/", maxAge: 15 * 60 * 1000 });
}
export function readPending(req: Request): Pending | null {
  const t = req.cookies?.[PENDING_COOKIE];
  if (!t) return null;
  try { const { typ, sub, email, name, uid, inv } = jwt.verify(t, env.jwtSecret) as Pending; return { typ, sub, email, name, uid, inv }; } catch { return null; }
}
export const clearPending = (res: Response) => { res.clearCookie(PENDING_COOKIE, { path: "/" }); };

/** Limite simples em memória para tentativas de senha ao confirmar vínculo. */
const tries = new Map<string, { n: number; until: number }>();
export function tooManyTries(key: string, max = 5, windowMs = 15 * 60_000) {
  const now = Date.now(); const t = tries.get(key);
  if (!t || t.until < now) { tries.set(key, { n: 1, until: now + windowMs }); return false; }
  t.n += 1; return t.n > max;
}
export const resetTries = (key: string) => tries.delete(key);

export async function linkIdentity(userId: number, p: { sub: string; email: string }) {
  await db.insert(authIdentities).values({ userId, provider: "google", subject: p.sub, email: p.email, lastLoginAt: new Date() });
  await markVerifiedIfSame(userId, p.email);
}
/** O Google só entrega e-mail verificado; se for o mesmo e-mail da conta, ela fica confirmada. */
export async function markVerifiedIfSame(userId: number, googleEmail: string) {
  await db.update(users).set({ emailVerifiedAt: new Date() }).where(and(eq(users.id, userId), eq(users.email, googleEmail.toLowerCase()), isNull(users.emailVerifiedAt)));
}

async function exchange(code: string, verifier: string, nonce: string): Promise<GoogleProfile> {
  const body = new URLSearchParams({ code, client_id: env.googleClientId, client_secret: env.googleClientSecret, redirect_uri: googleCallbackUrl(), grant_type: "authorization_code", code_verifier: verifier });
  const r = await fetch(URLS.token, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body, signal: AbortSignal.timeout(10_000) });
  if (!r.ok) throw new Error(`token ${r.status}`);
  const { id_token } = (await r.json()) as { id_token?: string };
  if (!id_token) throw new Error("sem id_token");
  jwks ||= createRemoteJWKSet(new URL(URLS.jwks));
  // Assinatura, emissor, público (client_id) e validade são conferidos aqui, no servidor.
  const { payload } = await jwtVerify(id_token, jwks, { issuer: URLS.issuers, audience: env.googleClientId });
  if (payload.nonce !== nonce) throw new Error("nonce inválido");
  const email = String(payload.email ?? "").trim().toLowerCase();
  if (!payload.sub || !email) throw new Error("perfil sem e-mail");
  return { sub: String(payload.sub), email, emailVerified: payload.email_verified === true || payload.email_verified === "true", name: String(payload.name ?? email.split("@")[0]).slice(0, 120) };
}

export function registerGoogleRoutes(app: Express) {
  app.post("/api/auth/google/cancelar", (_req, res) => { clearPending(res); res.json({ ok: true }); });
  app.get("/api/auth/google", async (req, res) => {
    if (!googleEnabled()) return res.redirect("/entrar?google_erro=nao_configurado");
    const intent = req.query.intent === "link" ? "link" : "login";
    let uid: number | undefined;
    if (intent === "link") {
      const u = await userFromRequest(req);
      if (!u) return res.redirect("/entrar?google_erro=sessao_expirada");
      uid = u.id;
    }
    const state = rand(24), nonce = rand(24), verifier = rand(48);
    res.cookie(OAUTH_COOKIE, jwt.sign({ state, nonce, verifier, intent, uid }, env.jwtSecret, { expiresIn: "10m" }), { ...cookieBase, path: "/api/auth", maxAge: 10 * 60 * 1000 });
    const q = new URLSearchParams({ client_id: env.googleClientId, redirect_uri: googleCallbackUrl(), response_type: "code", scope: "openid email profile", state, nonce, code_challenge: b64url(crypto.createHash("sha256").update(verifier).digest()), code_challenge_method: "S256", prompt: "select_account" });
    res.redirect(`${URLS.auth}?${q}`);
  });

  app.get("/api/auth/google/callback", async (req, res) => {
    let intent: "login" | "link" = "login";
    const fail = (code: string) => res.redirect(`/${intent === "link" ? "conta" : "entrar"}?google_erro=${code}`);
    try {
      const raw = req.cookies?.[OAUTH_COOKIE];
      res.clearCookie(OAUTH_COOKIE, { path: "/api/auth" });
      if (!raw) return fail("sessao_expirada");
      const c = jwt.verify(raw, env.jwtSecret) as { state: string; nonce: string; verifier: string; intent: "login" | "link"; uid?: number };
      intent = c.intent;
      if (req.query.error) return fail("cancelado");
      const state = String(req.query.state ?? "");
      if (state.length !== c.state.length || !crypto.timingSafeEqual(Buffer.from(state), Buffer.from(c.state))) return fail("sessao_expirada");
      const code = String(req.query.code ?? "");
      if (!code) return fail("falha");
      const profile = await exchange(code, c.verifier, c.nonce);

      const [idRow] = await db.select().from(authIdentities).where(and(eq(authIdentities.provider, "google"), eq(authIdentities.subject, profile.sub))).limit(1);
      const [identityOwner] = idRow ? await db.select().from(users).where(eq(users.id, idRow.userId)).limit(1) : [];
      let sessionUser = null as typeof identityOwner | null; let sessionHasGoogle = false;
      if (c.intent === "link") {
        const u = await userFromRequest(req);
        if (!u || u.id !== c.uid) return fail("sessao_expirada");
        sessionUser = u;
        const [own] = await db.select({ id: authIdentities.id }).from(authIdentities).where(and(eq(authIdentities.userId, u.id), eq(authIdentities.provider, "google"))).limit(1);
        sessionHasGoogle = !!own;
      }
      const [emailOwner] = identityOwner ? [] : await db.select().from(users).where(eq(users.email, profile.email)).limit(1);
      const out = decideGoogle({ profile, intent: c.intent, identityOwner, sessionUser, emailOwner, sessionHasGoogle });

      switch (out.kind) {
        case "erro": await audit(profile.email, "google.recusado", "user", undefined, { code: out.code }); return fail(out.code);
        case "entrar": {
          await db.update(authIdentities).set({ lastLoginAt: new Date() }).where(eq(authIdentities.id, idRow.id));
          await markVerifiedIfSame(identityOwner.id, profile.email);
          setSession(res, signSession(identityOwner.id, identityOwner.role, identityOwner.sessionVersion));
          await audit(identityOwner.email, "google.login", "user", identityOwner.id);
          return res.redirect(homeFor(identityOwner.role));
        }
        case "vincular_logado":
          await linkIdentity(out.userId, profile);
          await audit(sessionUser!.email, "google.link", "user", out.userId, { googleEmail: profile.email });
          return res.redirect("/conta?google=vinculado");
        case "confirmar_vinculo": {
          const [has] = await db.select({ id: authIdentities.id }).from(authIdentities).where(and(eq(authIdentities.userId, out.userId), eq(authIdentities.provider, "google"))).limit(1);
          if (has) { await audit(profile.email, "google.recusado", "user", out.userId, { code: "google_ja_vinculado" }); return fail("google_ja_vinculado"); }
          setPending(res, { typ: "link", sub: profile.sub, email: profile.email, name: profile.name, uid: out.userId });
          return res.redirect("/entrar?google=vincular");
        }
        case "primeiro_acesso": {
          // Convite ativo para este e-mail (verificado pelo Google): oferece aceitar o convite em vez do cadastro de cliente.
          const invs = await db.select().from(staffInvites).where(eq(staffInvites.email, profile.email));
          const inv = invs.find((i) => inviteState(i) === "pendente");
          setPending(res, { typ: "signup", sub: profile.sub, email: profile.email, name: profile.name, inv: inv?.id });
          return res.redirect("/entrar?google=cadastro");
        }
      }
    } catch (e: any) {
      console.error("[google] falha no callback:", e?.message ?? e);
      return fail("falha");
    }
  });
}
