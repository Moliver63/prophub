import fs from "node:fs";
import path from "node:path";
import { env } from "../env";

/**
 * Armazenamento dos documentos das demandas.
 * - Produção: Cloudflare R2 (API S3), bucket privado. Nada é público: a equipe recebe uma URL assinada de curta duração.
 * - Desenvolvimento ou sem credenciais: disco local em UPLOAD_DIR (some a cada deploy no Render sem disco).
 * A referência gravada no banco continua `/uploads/<nome>`, então arquivos antigos e novos convivem sem migração.
 */

type S3Bits = { client: import("@aws-sdk/client-s3").S3Client; mod: typeof import("@aws-sdk/client-s3"); presign: typeof import("@aws-sdk/s3-request-presigner").getSignedUrl };
let s3: S3Bits | null = null;

export const storageDriver = (): "r2" | "disco" => (env.r2.bucket && env.r2.accountId && env.r2.accessKeyId && env.r2.secretAccessKey ? "r2" : "disco");

async function client(): Promise<S3Bits> {
  if (s3) return s3;
  const mod = await import("@aws-sdk/client-s3");
  const { getSignedUrl } = await import("@aws-sdk/s3-request-presigner");
  const c = new mod.S3Client({
    region: "auto",
    endpoint: env.r2.endpoint || `https://${env.r2.accountId}.r2.cloudflarestorage.com`,
    forcePathStyle: !!env.r2.endpoint,
    credentials: { accessKeyId: env.r2.accessKeyId, secretAccessKey: env.r2.secretAccessKey },
  });
  s3 = { client: c, mod, presign: getSignedUrl };
  return s3;
}

const key = (name: string) => `${env.r2.prefix}${path.basename(name)}`;

/** Grava o arquivo. `name` já vem gerado pelo servidor (aleatório, extensão pelo conteúdo). */
export async function putFile(name: string, body: Buffer, contentType: string) {
  if (storageDriver() === "r2") {
    const { client: c, mod } = await client();
    await c.send(new mod.PutObjectCommand({ Bucket: env.r2.bucket, Key: key(name), Body: body, ContentType: contentType }));
    return;
  }
  fs.mkdirSync(env.uploadDir, { recursive: true });
  fs.writeFileSync(path.join(env.uploadDir, path.basename(name)), body, { mode: 0o640 });
}

/**
 * Como entregar o arquivo a quem já passou pela checagem de acesso.
 * R2: URL assinada que expira em `ttlSec`. Disco: caminho local. Arquivo gravado em disco antes do R2 continua servido do disco enquanto existir.
 */
export async function locateFile(name: string, downloadName?: string, ttlSec = 120): Promise<{ redirect: string } | { local: string } | null> {
  const base = path.basename(name);
  const local = path.resolve(env.uploadDir, base);
  if (storageDriver() === "r2") {
    const { client: c, mod, presign } = await client();
    try {
      await c.send(new mod.HeadObjectCommand({ Bucket: env.r2.bucket, Key: key(base) }));
      const disposition = downloadName ? `inline; filename*=UTF-8''${encodeURIComponent(downloadName)}` : undefined;
      const url = await presign(c, new mod.GetObjectCommand({ Bucket: env.r2.bucket, Key: key(base), ResponseContentDisposition: disposition }), { expiresIn: ttlSec });
      return { redirect: url };
    } catch (e: any) {
      if (e?.$metadata?.httpStatusCode !== 404 && e?.name !== "NotFound") throw e;
    }
  }
  return fs.existsSync(local) ? { local } : null;
}

/** Copia para o R2 os arquivos que ainda estão no disco local. Não apaga nada do disco. */
export async function migrateLocalToR2() {
  if (storageDriver() !== "r2" || !fs.existsSync(env.uploadDir)) return { copied: 0, skipped: 0 };
  const { client: c, mod } = await client();
  let copied = 0, skipped = 0;
  for (const f of fs.readdirSync(env.uploadDir)) {
    const full = path.join(env.uploadDir, f);
    if (!fs.statSync(full).isFile()) continue;
    try { await c.send(new mod.HeadObjectCommand({ Bucket: env.r2.bucket, Key: key(f) })); skipped++; continue; } catch { /* não existe: copia */ }
    await c.send(new mod.PutObjectCommand({ Bucket: env.r2.bucket, Key: key(f), Body: fs.readFileSync(full) }));
    copied++;
  }
  return { copied, skipped };
}
