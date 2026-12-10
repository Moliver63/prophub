/** Verificação do conteúdo real de um upload: assinatura (magic bytes) coerente com a extensão. */
export type Kind = "pdf" | "jpg" | "png" | "webp" | "docx" | "xlsx" | "kmz";

export const KIND_EXT: Record<string, Kind> = {
  ".pdf": "pdf", ".jpg": "jpg", ".jpeg": "jpg", ".png": "png", ".webp": "webp", ".docx": "docx", ".xlsx": "xlsx", ".kmz": "kmz",
};

const startsWith = (b: Buffer, ...bytes: number[]) => bytes.every((x, i) => b[i] === x);
const text = (b: Buffer, s: string) => b.includes(Buffer.from(s, "latin1"));

export type Verdict = { ok: true; kind: Kind } | { ok: false; reason: string };

/** `ext` em minúsculas com ponto (.pdf). `buf` é o arquivo inteiro (limite de 15 MB). */
export function verifyUpload(ext: string, buf: Buffer): Verdict {
  const kind = KIND_EXT[ext.toLowerCase()];
  if (!kind) return { ok: false, reason: "Extensão não permitida." };
  if (buf.length < 12) return { ok: false, reason: "Arquivo vazio ou corrompido." };
  switch (kind) {
    case "pdf":
      if (!startsWith(buf.subarray(0, 1024), 0x25, 0x50, 0x44, 0x46)) return { ok: false, reason: "Não é um PDF válido." };
      if (text(buf, "/Launch")) return { ok: false, reason: "PDF com ação de execução não é aceito." };
      return { ok: true, kind };
    case "jpg":
      return startsWith(buf, 0xff, 0xd8, 0xff) ? { ok: true, kind } : { ok: false, reason: "Não é uma imagem JPEG válida." };
    case "png":
      return startsWith(buf, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a) ? { ok: true, kind } : { ok: false, reason: "Não é uma imagem PNG válida." };
    case "webp":
      return buf.subarray(0, 4).toString("latin1") === "RIFF" && buf.subarray(8, 12).toString("latin1") === "WEBP" ? { ok: true, kind } : { ok: false, reason: "Não é uma imagem WebP válida." };
    case "docx":
    case "xlsx":
    case "kmz": {
      if (!startsWith(buf, 0x50, 0x4b, 0x03, 0x04)) return { ok: false, reason: "Arquivo Office/KMZ inválido." };
      const mark = kind === "docx" ? "word/" : kind === "xlsx" ? "xl/" : ".kml";
      if (!text(buf, mark)) return { ok: false, reason: "O conteúdo não corresponde ao tipo do arquivo." };
      if (kind !== "kmz" && !text(buf, "[Content_Types].xml")) return { ok: false, reason: "O conteúdo não corresponde ao tipo do arquivo." };
      if (text(buf, "vbaProject.bin")) return { ok: false, reason: "Arquivos com macros não são aceitos." };
      return { ok: true, kind };
    }
  }
}

/** Content-Type gravado no armazenamento, derivado do conteúdo verificado e não do que o navegador declarou. */
export const KIND_MIME: Record<Kind, string> = {
  pdf: "application/pdf", jpg: "image/jpeg", png: "image/png", webp: "image/webp",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  kmz: "application/vnd.google-earth.kmz",
};
export const SAFE_NAME = (kind: Kind) => (kind === "jpg" ? ".jpg" : "." + kind);
