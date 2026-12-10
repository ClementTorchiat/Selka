import { sql } from "drizzle-orm";
import { getDb, getDbDriver } from "./index";

interface BootstrapState {
  initialized?: boolean;
  promise?: Promise<void>;
}

const globalForBootstrap = globalThis as unknown as {
  __selkaBootstrapState?: BootstrapState;
};
const bootstrapState: BootstrapState =
  (globalForBootstrap.__selkaBootstrapState ??= {});

/**
 * Ensures all GDD v1.1 + Better Auth PostgreSQL enums, tables, and indexes exist.
 * Idempotent and concurrency-safe on both PGlite (embedded Postgres) and external PostgreSQL.
 */
export async function ensureSchemaInitialized(): Promise<void> {
  if (bootstrapState.initialized) return;
  if (bootstrapState.promise) return bootstrapState.promise;

  bootstrapState.promise = runSchemaInit()
    .then(() => {
      bootstrapState.initialized = true;
    })
    .catch((err) => {
      bootstrapState.promise = undefined;
      throw err;
    });

  return bootstrapState.promise;
}

async function runSchemaInit(): Promise<void> {
  const db = getDb();

  await db.execute(sql`
    DO $$ BEGIN
      CREATE TYPE rarity AS ENUM ('common', 'uncommon', 'rare', 'epic', 'legendary', 'mythic', 'iconic');
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
  `);

  await db.execute(sql`
    DO $$ BEGIN
      CREATE TYPE trade_status AS ENUM ('pending', 'accepted', 'rejected', 'cancelled');
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS groups (
      id SERIAL PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      wikidata_id TEXT,
      wiki_en_slug TEXT,
      wiki_ko_slug TEXT,
      kprofiles_url TEXT,
      accent_color TEXT NOT NULL DEFAULT '#f43f5e'
    );
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS idols (
      id SERIAL PRIMARY KEY,
      group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
      stage_name TEXT NOT NULL,
      wikidata_id TEXT,
      wiki_en_slug TEXT,
      wiki_ko_slug TEXT
    );
  `);
  await db.execute(sql`
    CREATE UNIQUE INDEX IF NOT EXISTS idols_group_stage_unique ON idols(group_id, stage_name);
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS comebacks (
      id SERIAL PRIMARY KEY,
      group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      release_date TEXT NOT NULL,
      youtube_mv_id TEXT,
      locked_at TIMESTAMPTZ
    );
  `);
  await db.execute(sql`
    CREATE UNIQUE INDEX IF NOT EXISTS comebacks_group_title_unique ON comebacks(group_id, title);
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS cards (
      id SERIAL PRIMARY KEY,
      idol_id INTEGER NOT NULL REFERENCES idols(id) ON DELETE CASCADE,
      comeback_id INTEGER REFERENCES comebacks(id) ON DELETE SET NULL,
      rarity rarity NOT NULL,
      score_total REAL NOT NULL DEFAULT 0,
      score_snapshot JSONB,
      image_key TEXT NOT NULL,
      media_type TEXT NOT NULL DEFAULT 'webp',
      media_url TEXT,
      poster_url TEXT,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      iconic_title TEXT,
      iconic_category TEXT,
      iconic_description TEXT,
      custom_design_key TEXT,
      custom_design_config JSONB
    );
  `);
  await db.execute(sql`
    CREATE INDEX IF NOT EXISTS cards_rarity_active_idx ON cards(rarity, is_active);
  `);
  await db.execute(sql`
    CREATE INDEX IF NOT EXISTS cards_comeback_idx ON cards(comeback_id);
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      email_verified BOOLEAN NOT NULL DEFAULT FALSE,
      image TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      discord_id TEXT UNIQUE,
      username TEXT,
      avatar_url TEXT,
      renaissance_level INTEGER NOT NULL DEFAULT 0,
      ult_group_id INTEGER REFERENCES groups(id) ON DELETE SET NULL,
      booster_charges INTEGER NOT NULL DEFAULT 3,
      last_charge_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      expires_at TIMESTAMPTZ NOT NULL,
      token TEXT NOT NULL UNIQUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      ip_address TEXT,
      user_agent TEXT,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE
    );
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL,
      provider_id TEXT NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      access_token TEXT,
      refresh_token TEXT,
      id_token TEXT,
      access_token_expires_at TIMESTAMPTZ,
      refresh_token_expires_at TIMESTAMPTZ,
      scope TEXT,
      password TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS verifications (
      id TEXT PRIMARY KEY,
      identifier TEXT NOT NULL,
      value TEXT NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS user_cards (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      card_id INTEGER NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
      quantity INTEGER NOT NULL DEFAULT 1,
      first_obtained_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (user_id, card_id)
    );
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS binders (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      theme_id TEXT NOT NULL DEFAULT 'rose-quartz',
      title TEXT NOT NULL DEFAULT 'Mon Binder Selka',
      is_public BOOLEAN NOT NULL DEFAULT TRUE,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS binder_slots (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      page_number INTEGER NOT NULL,
      slot_index INTEGER NOT NULL,
      card_id INTEGER REFERENCES cards(id) ON DELETE SET NULL,
      toploader_style TEXT NOT NULL DEFAULT 'clear',
      PRIMARY KEY (user_id, page_number, slot_index)
    );
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS wishlists (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      card_id INTEGER NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
      priority INTEGER NOT NULL DEFAULT 1,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (user_id, card_id)
    );
  `);
  await db.execute(sql`
    CREATE INDEX IF NOT EXISTS wishlists_card_user_idx ON wishlists(card_id, user_id);
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS trades (
      id SERIAL PRIMARY KEY,
      sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      receiver_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status trade_status NOT NULL DEFAULT 'pending',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      resolved_at TIMESTAMPTZ
    );
  `);
  await db.execute(sql`
    CREATE INDEX IF NOT EXISTS trades_sender_idx ON trades(sender_id, status);
  `);
  await db.execute(sql`
    CREATE INDEX IF NOT EXISTS trades_receiver_idx ON trades(receiver_id, status);
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS trade_items (
      id SERIAL PRIMARY KEY,
      trade_id INTEGER NOT NULL REFERENCES trades(id) ON DELETE CASCADE,
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      card_id INTEGER NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
      quantity INTEGER NOT NULL DEFAULT 1
    );
  `);
  await db.execute(sql`
    CREATE INDEX IF NOT EXISTS trade_items_trade_idx ON trade_items(trade_id);
  `);

  if (getDbDriver() === "pglite") {
    await db.execute(sql`CHECKPOINT`);
  }
}
