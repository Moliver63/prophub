/** Cifra de credenciais guardadas no banco (AES-256-GCM). A chave vem do JWT_SECRET, separada por contexto. */
import crypto from "node:crypto";
import { env } from "../../env";

const key = (context: string) => crypto.createHash("sha256").update(`${context}:${env.jwtSecret}`).digest();

export function seal(value: string, context: string) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", key(context), iv);
  const data = Buffer.concat([c.update(value, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), data].map((b) => b.toString("base64")).join(".");
}

/** null quando o valor foi alterado ou a chave do servidor mudou. */
export function unseal(sealed: string, context: string): string | null {
  try {
    const [iv, tag, data] = sealed.split(".").map((p) => Buffer.from(p, "base64"));
    const d = crypto.createDecipheriv("aes-256-gcm", key(context), iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(data), d.final()]).toString("utf8");
  } catch { return null; }
}
