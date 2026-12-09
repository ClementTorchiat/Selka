import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle as drizzlePg, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { Pool } from "pg";
import * as schema from "./schema";

export type SelkaDb = NodePgDatabase<typeof schema>;

interface GlobalDbState {
  db?: SelkaDb;
  pglite?: PGlite;
  pool?: Pool;
  driver?: "pglite" | "postgres";
}

const globalForDb = globalThis as unknown as { __selkaDbState?: GlobalDbState };
const state: GlobalDbState = (globalForDb.__selkaDbState ??= {});

function resolveDatabaseUrl(): string {
  return process.env.DATABASE_URL?.trim() || "pglite://.pglite-data";
}

export function getDbDriver(): "pglite" | "postgres" {
  const url = resolveDatabaseUrl();
  return url.startsWith("pglite://") ? "pglite" : "postgres";
}

export function getDb(): SelkaDb {
  if (state.db) return state.db;

  const url = resolveDatabaseUrl();
  if (url.startsWith("pglite://")) {
    const relPath = url.slice("pglite://".length) || ".pglite-data";
    const dataDir = path.isAbsolute(relPath)
      ? relPath
      : path.resolve(process.cwd(), relPath);
    const client = new PGlite(dataDir);
    state.pglite = client;
    state.driver = "pglite";
    state.db = drizzlePglite(client, { schema }) as unknown as SelkaDb;
    return state.db;
  }

  const pool = new Pool({ connectionString: url });
  state.pool = pool;
  state.driver = "postgres";
  state.db = drizzlePg(pool, { schema });
  return state.db;
}

export const db = getDb();

export async function closeDb(): Promise<void> {
  if (state.pglite) {
    await state.pglite.close();
    state.pglite = undefined;
  }
  if (state.pool) {
    await state.pool.end();
    state.pool = undefined;
  }
  state.db = undefined;
}
