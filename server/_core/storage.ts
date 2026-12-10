/**
 * Armazenamento de documentos.
 * Com as quatro variáveis R2_* configuradas, grava no Cloudflare R2 (bucket privado).
 * Sem elas, grava no disco (UPLOAD_DIR), como antes. A leitura tenta o R2 e cai no disco,
 * para que arquivos antigos, gravados antes da troca, continuem abrindo.
 */
import path from "node:path";
import fs from "node:fs";
import { Readable } from "node:stream";
import { S3Client, PutObjectCommand, GetObjectCommand } from "@aws-sdk/client-s3";
import { env } from "../env";

const CONTENT_TYPE: Record<string, string> = {
  ".pdf": "application/pdf",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".kmz": "application/vnd.google-earth.kmz",
};
export const contentTypeOf = (name: string) => CONTENT_TYPE[path.extname(name).toLowerCase()] ?? "application/octet-stream";

/** Prefixo das chaves no bucket. Os arquivos ficam em documentos/<nome aleatório>. */
const PREFIX = "documentos/";

let client: S3Client | null = null;
function r2(): S3Client | null {
  if (!env.r2.enabled) return null;
  if (!client) {
    client = new S3Client({
      region: env.r2.region,
      endpoint: env.r2.endpoint,
      credentials: { accessKeyId: env.r2.accessKeyId, secretAccessKey: env.r2.secretAccessKey },
    });
  }
  return client;
}

export const storageDriver = () => (env.r2.enabled ? "r2" : "disk");

export function initStorage() {
  if (!env.r2.enabled) fs.mkdirSync(env.uploadDir, { recursive: true });
}

/** Grava o arquivo. `name` já é o nome aleatório e seguro gerado pelo servidor. */
export async function putFile(name: string, body: Buffer): Promise<void> {
  const c = r2();
  if (c) {
    await c.send(new PutObjectCommand({ Bucket: env.r2.bucket, Key: PREFIX + name, Body: body, ContentType: contentTypeOf(name) }));
    return;
  }
  fs.mkdirSync(env.uploadDir, { recursive: true });
  fs.writeFileSync(path.join(env.uploadDir, name), body, { mode: 0o640 });
}

/** Abre o arquivo para leitura. Devolve null se não existir em nenhum dos dois lugares. */
export async function openFile(name: string): Promise<{ stream: Readable; size?: number } | null> {
  const c = r2();
  if (c) {
    try {
      const out = await c.send(new GetObjectCommand({ Bucket: env.r2.bucket, Key: PREFIX + name }));
      if (out.Body) return { stream: out.Body as Readable, size: out.ContentLength };
    } catch (e: any) {
      const code = e?.name ?? e?.Code;
      if (code !== "NoSuchKey" && e?.$metadata?.httpStatusCode !== 404) throw e;
    }
  }
  const local = path.resolve(env.uploadDir, name);
  if (fs.existsSync(local)) return { stream: fs.createReadStream(local), size: fs.statSync(local).size };
  return null;
}
