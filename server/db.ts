import path from "node:path";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import { env } from "./env";
import * as schema from "./schema";

/**
 * Produção: PostgreSQL via DATABASE_URL (Render).
 * Desenvolvimento e testes: PGlite (Postgres real embarcado), zero instalação.
 * As migrações são SQL versionado e aditivo. Nunca use `drizzle-kit push` em produção.
 */
type Db = import("drizzle-orm/node-postgres").NodePgDatabase<typeof schema>;
export let db: Db;
export let dbDriver: "postgres" | "pglite" = "pglite";

export async function initDb() {
  const migrationsFolder = path.resolve(path.dirname(fileURLToPath(import.meta.url)), fs.existsSync(path.resolve("server/migrations")) ? "../server/migrations" : "./migrations");
  const folder = fs.existsSync(path.resolve("server/migrations")) ? path.resolve("server/migrations") : migrationsFolder;
  if (!env.databaseUrl && process.env.NODE_ENV === "production") {
    throw new Error("DATABASE_URL não definida. Em produção o hub exige um Postgres (o banco embutido é só para desenvolvimento e estoura a memória do plano gratuito).");
  }
  if (env.databaseUrl) {
    const { Pool } = await import("pg");
    const { drizzle } = await import("drizzle-orm/node-postgres");
    const { migrate } = await import("drizzle-orm/node-postgres/migrator");
    const pool = new Pool({ connectionString: env.databaseUrl, ssl: env.databaseUrl.includes("render.com") ? { rejectUnauthorized: false } : undefined });
    db = drizzle(pool, { schema });
    await migrate(db, { migrationsFolder: folder });
    dbDriver = "postgres";
  } else {
    const { PGlite } = await import("@electric-sql/pglite");
    const { drizzle } = await import("drizzle-orm/pglite");
    const { migrate } = await import("drizzle-orm/pglite/migrator");
    fs.mkdirSync(path.dirname(env.pglitePath), { recursive: true });
    const client = new PGlite(env.pglitePath);
    const d = drizzle(client, { schema });
    await migrate(d, { migrationsFolder: folder });
    db = d as unknown as Db;
    dbDriver = "pglite";
  }
}
