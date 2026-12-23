import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import type { Request, Response } from "express";
import { eq } from "drizzle-orm";
import { env } from "../env";
import { db } from "../db";
import { users } from "../schema";

export const COOKIE = "ph_session";

export function hashPassword(pw: string) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(pw, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}
export function verifyPassword(pw: string, stored: string) {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const test = crypto.scryptSync(pw, salt, 64);
  const ref = Buffer.from(hash, "hex");
  return ref.length === test.length && crypto.timingSafeEqual(ref, test);
}
/** sv = versão de sessão do usuário. Sessões com versão diferente da atual são recusadas. */
export function signSession(userId: number, role: string, sv = 0) {
  return jwt.sign({ uid: userId, role, sv }, env.jwtSecret, { expiresIn: "7d" });
}
export function setSession(res: Response, token: string) {
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: "lax", secure: env.isProd, maxAge: 7 * 24 * 3600 * 1000, path: "/" });
}
export async function userFromRequest(req: Request) {
  const token = req.cookies?.[COOKIE];
  if (!token) return null;
  try {
    const p = jwt.verify(token, env.jwtSecret) as { uid: number; sv?: number };
    const [u] = await db.select().from(users).where(eq(users.id, p.uid)).limit(1);
    // sessão aberta antes de troca de senha, redefinição, desativação ou mudança de papel não vale mais
    return u && u.active && (p.sv ?? 0) === u.sessionVersion ? u : null;
  } catch { return null; }
}
export { TEAM_ROLES as STAFF } from "../../shared/staff";
