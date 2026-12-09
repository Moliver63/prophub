import { test } from "node:test";
import assert from "node:assert/strict";
import { RateLimiter, APP_RULES } from "./ratelimit";
import { verifyUpload } from "./uploadcheck";

const pad = (b: Buffer) => Buffer.concat([b, Buffer.alloc(64)]);

test("login: 10 por 15 min por IP, depois bloqueia, e libera com o tempo", () => {
  let t = 0; const rl = new RateLimiter(APP_RULES, () => t);
  for (let i = 0; i < 10; i++) assert.equal(rl.check("1.1.1.1", "/auth.login"), null);
  const hit = rl.check("1.1.1.1", "/auth.login");
  assert.ok(hit && hit.rule === "login" && hit.retryAfter > 0);
  assert.equal(rl.check("2.2.2.2", "/auth.login"), null, "outro IP não é afetado");
  t += 15 * 60_000 + 1;
  assert.equal(rl.check("1.1.1.1", "/auth.login"), null);
});

test("lote de procedimentos conta em cada regra; acompanhamento tem limite próprio", () => {
  let t = 0; const rl = new RateLimiter(APP_RULES, () => t);
  for (let i = 0; i < 30; i++) assert.equal(rl.check("9.9.9.9", "/public.track"), null);
  assert.equal(rl.check("9.9.9.9", "/public.track")?.rule, "acompanhar");
  assert.equal(rl.check("8.8.8.8", "/public.config,auth.login")?.rule ?? null, null);
  for (let i = 0; i < 9; i++) rl.check("8.8.8.8", "/public.config,auth.login");
  assert.equal(rl.check("8.8.8.8", "/public.config,auth.login")?.rule, "login");
});

test("tráfego normal não é bloqueado e a memória é limpa", () => {
  let t = 0; const rl = new RateLimiter(APP_RULES, () => t);
  for (let i = 0; i < 200; i++) assert.equal(rl.check("3.3.3.3", "/public.config"), null);
  t += 3_600_000; rl.sweep(); assert.equal(rl.size(), 0);
});

test("upload: aceita arquivos reais", () => {
  assert.equal(verifyUpload(".pdf", pad(Buffer.from("%PDF-1.7\n"))).ok, true);
  assert.equal(verifyUpload(".jpg", pad(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).ok, true);
  assert.equal(verifyUpload(".png", pad(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).ok, true);
  assert.equal(verifyUpload(".webp", pad(Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBP")]))).ok, true);
  const zip = (n: string) => pad(Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), Buffer.from(`[Content_Types].xml ${n}`)]));
  assert.equal(verifyUpload(".docx", zip("word/document.xml")).ok, true);
  assert.equal(verifyUpload(".xlsx", zip("xl/workbook.xml")).ok, true);
  assert.equal(verifyUpload(".kmz", pad(Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), Buffer.from("doc.kml")]))).ok, true);
});

test("upload: rejeita executável disfarçado, extensão perigosa e ZIP genérico", () => {
  const exe = pad(Buffer.from("MZ\x90\x00"));
  assert.equal(verifyUpload(".pdf", exe).ok, false);
  assert.equal(verifyUpload(".png", pad(Buffer.from("<script>alert(1)</script>"))).ok, false);
  assert.equal(verifyUpload(".exe", exe).ok, false);
  assert.equal(verifyUpload(".html", pad(Buffer.from("<html>"))).ok, false);
  assert.equal(verifyUpload(".zip", pad(Buffer.from([0x50, 0x4b, 3, 4]))).ok, false);
  assert.equal(verifyUpload(".docx", pad(Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), Buffer.from("qualquer coisa")]))).ok, false, "ZIP qualquer renomeado para docx");
  assert.equal(verifyUpload(".xlsx", pad(Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), Buffer.from("[Content_Types].xml xl/ vbaProject.bin")]))).ok, false, "macros");
  assert.equal(verifyUpload(".pdf", pad(Buffer.from("%PDF-1.4 /Launch"))).ok, false);
  assert.equal(verifyUpload(".pdf", Buffer.from("%PDF")).ok, false, "arquivo vazio");
});
