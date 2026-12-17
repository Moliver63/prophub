/** Anexos do e-mail a parceiros. Ficam só na memória, por pouco tempo, presos a quem enviou o arquivo. */
import crypto from "node:crypto";
import path from "node:path";
import { verifyUpload } from "../../shared/uploadcheck";

export const MAX_FILES = 5;
export const MAX_TOTAL_BYTES = 10 * 1024 * 1024;
const TTL_MS = 60 * 60_000;
const MAX_STORE_BYTES = 60 * 1024 * 1024;

type Item = { userId: number; filename: string; content: Buffer; expires: number };
const store = new Map<string, Item>();

const sweep = () => { const now = Date.now(); for (const [k, v] of store) if (v.expires < now) store.delete(k); };

export function keepAttachment(userId: number, originalName: string, content: Buffer): { ok: true; id: string; filename: string; size: number } | { ok: false; reason: string } {
  sweep();
  // nome sem caminho, quebra de linha ou caracteres de controle
  const filename = path.basename(originalName).replace(/[\x00-\x1f"\\/<>:|?*]+/g, " ").trim().slice(-120) || "arquivo";
  const verdict = verifyUpload(path.extname(filename).toLowerCase(), content);
  if (!verdict.ok) return { ok: false, reason: verdict.reason };
  if (content.length > MAX_TOTAL_BYTES) return { ok: false, reason: "O arquivo passa de 10 MB." };
  let used = content.length; for (const v of store.values()) used += v.content.length;
  if (used > MAX_STORE_BYTES) return { ok: false, reason: "Muitos anexos na fila agora. Tente daqui a pouco." };
  const id = crypto.randomBytes(16).toString("hex");
  store.set(id, { userId, filename, content, expires: Date.now() + TTL_MS });
  return { ok: true, id, filename, size: content.length };
}

/** Devolve os anexos de quem pediu, ou o motivo para recusar o envio. */
export function takeAttachments(userId: number, ids: string[]): { ok: true; files: { filename: string; content: Buffer }[] } | { ok: false; reason: string } {
  sweep();
  const files: { filename: string; content: Buffer }[] = [];
  for (const id of new Set(ids)) {
    const it = store.get(id);
    if (!it || it.userId !== userId) return { ok: false, reason: "Um anexo expirou. Remova e anexe de novo." };
    files.push({ filename: it.filename, content: it.content });
  }
  if (files.reduce((n, f) => n + f.content.length, 0) > MAX_TOTAL_BYTES) return { ok: false, reason: "Os anexos somam mais de 10 MB." };
  return { ok: true, files };
}
