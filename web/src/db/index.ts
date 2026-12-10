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
  shutdownHookRegistered?: boolean;
}

const globalForDb = globalThis as unknown as { __selkaDbState?: GlobalDbState };
const state: GlobalDbState = (globalForDb.__selkaDbState ??= {});

function registerShutdownHooks(): void {
  if (state.shutdownHookRegistered) return;
  state.shutdownHookRegistered = true;

  const handleSignal = (signal: NodeJS.Signals) => {
    const hasOtherListeners = process.listenerCount(signal) > 1;
    void closeDb().finally(() => {
      if (!hasOtherListeners) {
        process.exit(0);
      }
    });
  };

  process.once("beforeExit", () => {
    void closeDb();
  });
  process.once("SIGINT", () => handleSignal("SIGINT"));
  process.once("SIGTERM", () => handleSignal("SIGTERM"));
}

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
    registerShutdownHooks();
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
    const pglite = state.pglite;
    state.pglite = undefined;
    try {
      await pglite.exec("CHECKPOINT;");
    } catch {
      // Ignore checkpoint errors during shutdown
    }
    try {
      await pglite.close();
    } catch {
      // Ignore close errors if already closed
    }
  }
  if (state.pool) {
    const pool = state.pool;
    state.pool = undefined;
    try {
      await pool.end();
    } catch {
      // Ignore close errors if already ended
    }
  }
  state.db = undefined;
}
