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

async function bootstrap() {
  await initDb();
  // Master inicial: só cria se não existir nenhum. Senha vem do ambiente; em dev gera e imprime uma vez.
  const [anyMaster] = await db.select({ id: users.id }).from(users).where(eq(users.role, "master")).limit(1);
  if (!anyMaster) {
    const pw = env.masterPassword || crypto.randomBytes(9).toString("base64url");
    await db.insert(users).values({ email: env.masterEmail.toLowerCase(), username: "admin", name: "Master", role: "master", passwordHash: hashPassword(pw) });
    console.log(env.masterPassword ? `[bootstrap] Master criado: ${env.masterEmail}` : `[bootstrap] Master criado: ${env.masterEmail} | senha temporária: ${pw}`);
  }
  if (process.env.SEED_DEMO === "1") { const m = await import("./seed"); await m.seedDemo(); await m.seedHubDemo(); }

  const app = express();
  app.set("trust proxy", 1);
  app.use(express.json({ limit: "1mb" }));
  app.use(cookieParser());

  app.get("/api/health", (_q, r) => r.json({ ok: true, db: dbDriver }));
  registerGoogleRoutes(app);
  app.use("/api/trpc", createExpressMiddleware({ router: appRouter, createContext }));
  app.post("/mcp", mcpHandler);

  // Upload de documentos. Acesso: protocolo + e-mail de contato (sem login) ou usuário logado dono da demanda.
  fs.mkdirSync(env.uploadDir, { recursive: true });
  const ALLOWED = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/vnd.google-earth.kmz", "application/zip", "application/octet-stream"]);
  const upload = multer({ storage: multer.diskStorage({ destination: env.uploadDir, filename: (_q, f, cb) => cb(null, `${Date.now()}-${crypto.randomBytes(4).toString("hex")}${path.extname(f.originalname).slice(0, 8).replace(/[^.\w]/g, "")}`) }), limits: { fileSize: 15 * 1024 * 1024, files: 1 }, fileFilter: (_q, f, cb) => cb(null, ALLOWED.has(f.mimetype)) });
  app.post("/api/upload", upload.single("file"), async (req, res) => {
    try {
      const { protocol, email, itemId } = req.body as Record<string, string>;
      if (!req.file) return res.status(400).json({ error: "Arquivo inválido. Envie PDF, imagem, Word, Excel ou KMZ de até 15 MB." });
      const [d] = await db.select().from(demands).where(and(eq(demands.protocol, String(protocol).toUpperCase()), eq(demands.contactEmail, String(email).toLowerCase()))).limit(1);
      if (!d) { fs.rmSync(req.file.path, { force: true }); return res.status(404).json({ error: "Demanda não encontrada." }); }
      const valid = buildChecklist(d.profile as Profile, d.services as ServiceKey[]).some((i) => i.id === itemId);
      if (!valid) { fs.rmSync(req.file.path, { force: true }); return res.status(400).json({ error: "Documento não faz parte do checklist." }); }
      await ensureChecklistRows(d.id, d.profile as Profile, d.services as ServiceKey[]);
      const url = `/uploads/${req.file.filename}`;
      const [blank] = await db.select().from(demandDocs).where(and(eq(demandDocs.demandId, d.id), eq(demandDocs.itemId, itemId))).limit(1);
      const name = req.file.originalname.slice(0, 160);
      if (blank && !blank.fileName) await db.update(demandDocs).set({ fileName: name, fileUrl: url, status: "recebido", updatedAt: new Date() }).where(eq(demandDocs.id, blank.id));
      else await db.insert(demandDocs).values({ demandId: d.id, itemId, fileName: name, fileUrl: url, status: "recebido" });
      emitEvent("document.received", { protocol: d.protocol, itemId });
      res.json({ ok: true });
    } catch (e: any) { res.status(500).json({ error: "Falha no envio." }); }
  });
  // Arquivos só para equipe autenticada.
  app.get("/uploads/:f", async (req, res) => {
    const { userFromRequest } = await import("./_core/auth");
    const u = await userFromRequest(req);
    if (!u || !["master", "analista"].includes(u.role)) return res.status(403).end();
    const f = path.basename(req.params.f);
    res.sendFile(path.resolve(env.uploadDir, f));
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
