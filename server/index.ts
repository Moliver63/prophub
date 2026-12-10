import path from "node:path";
import fs from "node:fs";
import crypto from "node:crypto";
import express from "express";
import cookieParser from "cookie-parser";
import multer from "multer";
import { and, eq } from "drizzle-orm";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { env } from "./env";
import { initDb, db, dbDriver } from "./db";
import { appRouter } from "./_core/router";
import { createContext } from "./_core/trpc";
import { mcpHandler } from "./_core/mcp";
import { users, demands, demandDocs } from "./schema";
import { hashPassword } from "./_core/auth";
import { ensureChecklistRows } from "./_core/services";
import { buildChecklist, type Profile, type ServiceKey } from "../shared/catalog";
import { emitEvent } from "./_core/integrations/notify";
import { registerGoogleRoutes } from "./_core/google";
import { RateLimiter, APP_RULES } from "../shared/ratelimit";
import { verifyUpload, KIND_EXT, KIND_MIME, SAFE_NAME } from "../shared/uploadcheck";
import { putFile, locateFile, storageDriver } from "./_core/storage";

async function bootstrap() {
  await initDb();
  // Master inicial: só cria se não existir nenhum. Senha vem do ambiente; em dev gera e imprime uma vez.
  const [anyMaster] = await db.select({ id: users.id }).from(users).where(eq(users.role, "master")).limit(1);
  if (!anyMaster) {
    const pw = env.masterPassword || crypto.randomBytes(9).toString("base64url");
    await db.insert(users).values({ email: env.masterEmail.toLowerCase(), username: "admin", name: "Master", role: "master", passwordHash: hashPassword(pw), emailVerifiedAt: new Date() });
    console.log(env.masterPassword ? `[bootstrap] Master criado: ${env.masterEmail}` : `[bootstrap] Master criado: ${env.masterEmail} | senha temporária: ${pw}`);
  }
  if (process.env.SEED_DEMO === "1") { const m = await import("./seed"); await m.seedDemo(); await m.seedHubDemo(); }

  const app = express();
  app.set("trust proxy", 1);
  app.use(express.json({ limit: "1mb" }));
  app.use(cookieParser());

  // Cabeçalhos de segurança básicos.
  app.use((_q, r, n) => { r.setHeader("X-Content-Type-Options", "nosniff"); r.setHeader("X-Frame-Options", "SAMEORIGIN"); r.setHeader("Referrer-Policy", "strict-origin-when-cross-origin"); n(); });

  // Limite de requisições por IP (login, cadastro, demanda, acompanhamento, upload).
  const limiter = new RateLimiter(APP_RULES);
  setInterval(() => limiter.sweep(), 5 * 60_000).unref();
  app.use(["/api", "/uploads"], (req, res, next) => {
    if (req.path === "/health") return next();
    const full = req.baseUrl + req.path;
    const key = full.startsWith("/api/trpc") ? full.slice("/api/trpc".length) : full; // tRPC: nome do procedimento; demais: caminho completo
    const hit = limiter.check(req.ip || "?", key);
    if (!hit) return next();
    res.setHeader("Retry-After", String(hit.retryAfter));
    const msg = "Muitas tentativas. Aguarde alguns minutos e tente de novo.";
    if (full.startsWith("/api/trpc")) {
      const err = { error: { message: msg, code: -32600, data: { code: "TOO_MANY_REQUESTS", httpStatus: 429 } } };
      const n = key.split(",").length;
      return res.status(429).json(n > 1 ? Array(n).fill(err) : err);
    }
    res.status(429).json({ error: msg });
  });

  app.get("/api/health", (_q, r) => r.json({ ok: true, db: dbDriver, storage: storageDriver() }));
  registerGoogleRoutes(app);
  app.use("/api/trpc", createExpressMiddleware({ router: appRouter, createContext }));
  app.post("/mcp", mcpHandler);

  // Upload de documentos. Acesso: protocolo + e-mail de contato (sem login) ou usuário logado dono da demanda.
  fs.mkdirSync(env.uploadDir, { recursive: true });
  // O arquivo é lido em memória (máx. 15 MB), verificado pelo conteúdo real e só então gravado com extensão derivada do tipo.
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024, files: 1 }, fileFilter: (_q, f, cb) => cb(null, path.extname(f.originalname).toLowerCase() in KIND_EXT) });
  app.post("/api/upload", upload.single("file"), async (req, res) => {
    try {
      const { protocol, email, itemId } = req.body as Record<string, string>;
      if (!req.file) return res.status(400).json({ error: "Arquivo inválido. Envie PDF, imagem, Word, Excel ou KMZ de até 15 MB." });
      const verdict = verifyUpload(path.extname(req.file.originalname).toLowerCase(), req.file.buffer);
      if (!verdict.ok) return res.status(400).json({ error: verdict.reason });
      const [d] = await db.select().from(demands).where(and(eq(demands.protocol, String(protocol).toUpperCase()), eq(demands.contactEmail, String(email).toLowerCase()))).limit(1);
      if (!d) { return res.status(404).json({ error: "Demanda não encontrada." }); }
      const valid = buildChecklist(d.profile as Profile, d.services as ServiceKey[]).some((i) => i.id === itemId);
      if (!valid) { return res.status(400).json({ error: "Documento não faz parte do checklist." }); }
      await ensureChecklistRows(d.id, d.profile as Profile, d.services as ServiceKey[]);
      const stored = `${Date.now()}-${crypto.randomBytes(8).toString("hex")}${SAFE_NAME(verdict.kind)}`;
      await putFile(stored, req.file.buffer, KIND_MIME[verdict.kind]);
      const url = `/uploads/${stored}`;
      const [blank] = await db.select().from(demandDocs).where(and(eq(demandDocs.demandId, d.id), eq(demandDocs.itemId, itemId))).limit(1);
      const name = req.file.originalname.slice(0, 160);
      if (blank && !blank.fileName) await db.update(demandDocs).set({ fileName: name, fileUrl: url, status: "recebido", updatedAt: new Date() }).where(eq(demandDocs.id, blank.id));
      else await db.insert(demandDocs).values({ demandId: d.id, itemId, fileName: name, fileUrl: url, status: "recebido" });
      emitEvent("document.received", { protocol: d.protocol, itemId });
      res.json({ ok: true });
    } catch (e: any) { res.status(500).json({ error: "Falha no envio." }); }
  });
  // Importação da base do CRM. Master, ou analista com a permissão liberada pelo Master. Os arquivos têm dados pessoais: ficam só na memória e vão direto ao banco.
  const crmUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 30 * 1024 * 1024, files: 1 } });
  const masterOnly = async (req: express.Request, res: express.Response) => {
    const { userFromRequest } = await import("./_core/auth");
    const { canImportCrm } = await import("../shared/staff");
    const u = await userFromRequest(req);
    if (!u || !canImportCrm(u)) { res.status(403).json({ error: "Importar a base exige permissão do Master." }); return null; }
    return u;
  };
  /** HTML ou JSON do CRM de origem. mode=merge (padrão) ou replace. */
  app.post("/api/admin/crm-import", crmUpload.single("file"), async (req, res) => {
    const u = await masterOnly(req, res); if (!u) return;
    if (!req.file) return res.status(400).json({ error: "Envie o arquivo .html ou .json do CRM." });
    try {
      const { importCrm } = await import("./_core/crm/import");
      const { audit } = await import("./_core/trpc");
      const mode = req.body?.mode === "replace" ? "replace" : "merge";
      const out = await importCrm(req.file.buffer.toString("utf8"), u.email, mode);
      await audit(u.email, "crm.import", "crm", undefined, { mode, ...out.counts });
      res.json({ ok: true, ...out });
    } catch (e: any) { res.status(400).json({ error: String(e?.message ?? "Falha na importação.").slice(0, 300) }); }
  });
  /** Planilha .xlsx por aba. step=headers (lê e sugere o mapeamento), preview (simula) ou commit (grava). */
  app.post("/api/admin/crm-sheet", crmUpload.single("file"), async (req, res) => {
    const u = await masterOnly(req, res); if (!u) return;
    if (!req.file || !/\.xlsx$/i.test(req.file.originalname)) return res.status(400).json({ error: "Envie um arquivo .xlsx." });
    try {
      const { readWorkbook, sheetHeaders, importSheet } = await import("./_core/crm/import");
      const { specOf } = await import("../shared/crmsheet");
      const { audit } = await import("./_core/trpc");
      const kind = String(req.body?.kind ?? "");
      if (!specOf(kind)) return res.status(400).json({ error: "Escolha o tipo de dado." });
      const rows = await readWorkbook(req.file.buffer);
      const step = String(req.body?.step ?? "headers");
      if (step === "headers") return res.json({ ok: true, ...sheetHeaders(rows, kind as any) });
      let mapping: Record<string, number> = {};
      try { mapping = JSON.parse(String(req.body?.mapping ?? "{}")); } catch { return res.status(400).json({ error: "Mapeamento inválido." }); }
      const mode = req.body?.mode === "replace" ? "replace" : "merge";
      const out = await importSheet(rows, kind as any, mapping, mode, step !== "commit", u.email, req.file.originalname.slice(0, 120));
      if (step === "commit") await audit(u.email, "crm.sheet", "crm", kind, { mode, novos: out.novos, atualizados: out.atualizados, removidos: out.removidos });
      res.json({ ok: true, ...out });
    } catch (e: any) { res.status(400).json({ error: String(e?.message ?? "Falha na importação.").slice(0, 300) }); }
  });
  /** Master: copia para o R2 os documentos que ainda estão no disco local. Não apaga o disco. */
  app.post("/api/admin/storage-migrate", async (req, res) => {
    const { userFromRequest } = await import("./_core/auth");
    const u = await userFromRequest(req);
    if (!u || u.role !== "master") return res.status(403).json({ error: "Só o Master." });
    if (storageDriver() !== "r2") return res.status(400).json({ error: "R2 não configurado." });
    try {
      const { migrateLocalToR2 } = await import("./_core/storage");
      const { audit } = await import("./_core/trpc");
      const out = await migrateLocalToR2();
      await audit(u.email, "storage.migrate", "storage", undefined, out);
      res.json({ ok: true, ...out });
    } catch (e: any) { res.status(502).json({ error: String(e?.message ?? "Falha").slice(0, 200) }); }
  });
  // Arquivos só para equipe autenticada.
  app.get("/uploads/:f", async (req, res) => {
    const { userFromRequest } = await import("./_core/auth");
    const u = await userFromRequest(req);
    if (!u || !["master", "analista"].includes(u.role)) return res.status(403).end();
    const f = path.basename(req.params.f);
    const [doc] = await db.select({ name: demandDocs.fileName }).from(demandDocs).where(eq(demandDocs.fileUrl, `/uploads/${f}`)).limit(1);
    try {
      const where = await locateFile(f, doc?.name ?? undefined);
      if (!where) return res.status(404).send("Arquivo não encontrado. Se foi enviado antes da migração para o armazenamento persistente, pode ter sido perdido num reinício do servidor.");
      res.setHeader("Cache-Control", "private, no-store");
      if ("redirect" in where) return res.redirect(302, where.redirect);
      res.sendFile(where.local);
    } catch (e: any) { console.error("[storage] falha ao abrir arquivo:", e?.message ?? e); res.status(502).send("Armazenamento indisponível. Tente de novo."); }
  });

  const pub = path.resolve("dist/public");
  if (fs.existsSync(pub)) {
    app.use(express.static(pub, { maxAge: "1h", index: false }));
    app.get(/^\/(?!api|mcp|uploads).*/, (_q, r) => r.sendFile(path.join(pub, "index.html")));
  }
  // rotinas de fundo: fila de webhooks e alertas
  setInterval(() => { void import("./_core/integrations/notify").then((m) => m.processOutbox()); }, 30_000).unref();
  setInterval(() => { void import("./_core/hub/alerts").then((m) => m.evaluateAlerts()); }, 5 * 60_000).unref();
  app.listen(env.port, () => console.log(`[hub] http://localhost:${env.port} | banco: ${dbDriver}`));
}
bootstrap().catch((e) => { console.error(e); process.exit(1); });
