import crypto from "node:crypto";
import type { Request, Response } from "express";
import { and, desc, eq, isNull } from "drizzle-orm";
import { db } from "../db";
import { apiKeys, demands } from "../schema";
import { demandReadiness, moveDemandStage } from "./services";
import { getQuote, getPtaxD2, SYMBOLS } from "./integrations/ptax";
import { calcBoleta } from "../../shared/boleta";
import { institutionFeeByName } from "./hub/commissionRules";
import { STAGES } from "../../shared/catalog";
import { emitEvent } from "./integrations/notify";
import { brand } from "../../shared/brand";

/**
 * Servidor MCP (Model Context Protocol) sobre HTTP, JSON-RPC 2.0.
 * Permite que Claude, ChatGPT e outros agentes consultem o hub com chave de API e escopos read/write.
 */
interface Tool { name: string; description: string; scope: "read" | "write"; schema: object; run: (a: any) => Promise<unknown> }

const TOOLS: Tool[] = [
  { name: "list_demands", description: "Lista demandas recentes, com filtro opcional por etapa.", scope: "read",
    schema: { type: "object", properties: { stage: { type: "string", enum: STAGES.map((s) => s.key) }, limit: { type: "number" } } },
    run: async (a) => db.select({ id: demands.id, protocol: demands.protocol, stage: demands.stage, services: demands.services, profile: demands.profile, name: demands.companyOrPerson, amount: demands.amount }).from(demands).where(a.stage ? eq(demands.stage, a.stage) : undefined).orderBy(desc(demands.updatedAt)).limit(Math.min(a.limit ?? 30, 100)) },
  { name: "get_demand", description: "Detalhe de uma demanda, com prontidão e documentos faltantes, pelo protocolo.", scope: "read",
    schema: { type: "object", required: ["protocol"], properties: { protocol: { type: "string" } } },
    run: async (a) => { const [d] = await db.select({ id: demands.id }).from(demands).where(eq(demands.protocol, String(a.protocol).toUpperCase())).limit(1); if (!d) throw new Error("Demanda não encontrada."); const r = await demandReadiness(d.id); return { protocol: r!.demand.protocol, stage: r!.demand.stage, services: r!.demand.services, profile: r!.demand.profile, readiness: r!.readiness }; } },
  { name: "get_ptax", description: "Cotação PTAX oficial do Banco Central para uma moeda.", scope: "read",
    schema: { type: "object", required: ["symbol"], properties: { symbol: { type: "string", enum: [...SYMBOLS] } } },
    run: async (a) => getQuote(a.symbol) },
  { name: "simulate_boleta", description: "Simula uma operação de câmbio (boletador): taxa, IOF, IR, tarifa e total.", scope: "read",
    schema: { type: "object", required: ["type", "currency", "amount", "priceMode", "bank", "fixedIof", "quoteIof", "ir"], properties: { type: { type: "string", enum: ["Entrada", "Saída"] }, currency: { type: "string" }, amount: { type: "number" }, priceMode: { type: "string", enum: ["spread", "client"] }, rate: { type: "number" }, spread: { type: "number" }, clientRate: { type: "number" }, bank: { type: "string" }, fixedIof: { type: "number" }, quoteIof: { type: "number" }, ir: { type: "string", enum: ["0", "15", "25"] }, tariffMode: { type: "string" }, tariff: { type: "number" }, ptax: { type: "number" } } },
    run: async (a) => calcBoleta({ ...a, irPtaxD2: String(a.ir) === "0" || a.type === "Entrada" ? null : (await getPtaxD2(String(a.currency).toUpperCase()))?.sell }, await institutionFeeByName(a.bank)) },
  { name: "move_demand_stage", description: "Move uma demanda de etapa no pipeline.", scope: "write",
    schema: { type: "object", required: ["protocol", "stage"], properties: { protocol: { type: "string" }, stage: { type: "string", enum: STAGES.map((s) => s.key) } } },
    run: async (a) => {
      if (!STAGES.some((s) => s.key === a.stage)) throw new Error("Etapa inválida.");
      const r = await moveDemandStage({ protocol: String(a.protocol) }, a.stage, "mcp"); if (!r) throw new Error("Demanda não encontrada.");
      return { protocol: r.demand.protocol, stage: r.demand.stage, ...(r.needsClosing ? { aviso: "Etapa Fechado sem fechamento lançado: o faturamento só conta depois que a equipe registrar o fechamento." } : {}) };
    } },
];

async function authKey(req: Request) {
  const raw = (req.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
  if (!raw.startsWith("phk_")) return null;
  const hash = crypto.createHash("sha256").update(raw).digest("hex");
  const [k] = await db.select().from(apiKeys).where(and(eq(apiKeys.hash, hash), isNull(apiKeys.revokedAt))).limit(1);
  if (k) await db.update(apiKeys).set({ lastUsedAt: new Date() }).where(eq(apiKeys.id, k.id));
  return k ?? null;
}

export async function mcpHandler(req: Request, res: Response) {
  const key = await authKey(req);
  const body = req.body ?? {};
  const id = body.id ?? null;
  const reply = (result: unknown) => res.json({ jsonrpc: "2.0", id, result });
  const fail = (code: number, message: string) => res.json({ jsonrpc: "2.0", id, error: { code, message } });
  if (!key) return res.status(401).set("WWW-Authenticate", `Bearer realm="${brand.id}-hub"`).json({ jsonrpc: "2.0", id, error: { code: -32001, message: "Chave de API ausente ou inválida." } });
  switch (body.method) {
    case "initialize": return reply({ protocolVersion: "2025-03-26", capabilities: { tools: {} }, serverInfo: { name: `${brand.id}-hub`, version: "0.1.0" } });
    case "notifications/initialized": return res.status(202).end();
    case "ping": return reply({});
    case "tools/list": return reply({ tools: TOOLS.filter((t) => key.scopes.includes(t.scope) || (t.scope === "read" && key.scopes.includes("write"))).map((t) => ({ name: t.name, description: t.description, inputSchema: t.schema })) });
    case "tools/call": {
      const t = TOOLS.find((x) => x.name === body.params?.name);
      if (!t) return fail(-32602, "Ferramenta desconhecida.");
      if (t.scope === "write" && !key.scopes.includes("write")) return reply({ isError: true, content: [{ type: "text", text: "Esta chave não tem escopo de escrita." }] });
      try { const out = await t.run(body.params?.arguments ?? {}); return reply({ content: [{ type: "text", text: JSON.stringify(out) }] }); }
      catch (e: any) { return reply({ isError: true, content: [{ type: "text", text: String(e.message ?? e) }] }); }
    }
    default: return fail(-32601, "Método não suportado.");
  }
}
