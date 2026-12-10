import {
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  real,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

import type {
  CardMediaType,
  IconicCategory,
  IconicDesignConfig,
} from "@/lib/iconic-designs";

export const rarityEnum = pgEnum("rarity", [
  "common",
  "uncommon",
  "rare",
  "epic",
  "legendary",
  "mythic",
  "iconic",
]);

export const tradeStatusEnum = pgEnum("trade_status", [
  "pending",
  "accepted",
  "rejected",
  "cancelled",
]);

export type Rarity = (typeof rarityEnum.enumValues)[number];
export type TradeStatus = (typeof tradeStatusEnum.enumValues)[number];

export interface ScoreSnapshot {
  formula_version: string;
  captured_at: string;
  wiki: {
    views_annual: number;
    used_group_fallback: boolean;
    group_views_annual: number | null;
    source: string;
    score_i: number;
  };
  comeback: {
    mv_views: number;
    age_years: number;
    adjusted_mv_views: number;
    youtube_source: string;
    youtube_mv_id?: string | null;
    youtube_mv_title?: string | null;
    score_c_youtube: number | null;
    deezer_rank?: number | null;
    deezer_source?: string;
    deezer_track_title?: string | null;
    score_c_deezer?: number | null;
    lastfm_listeners: number | null;
    lastfm_source: string;
    score_c_lastfm: number | null;
    score_c: number;
  };
  kprofiles: {
    active_members: number;
    share: number;
    source: string;
    score_b: number;
  };
  balance?: {
    mode: string;
    s_global: number;
    r_group: number;
    s_final: number;
    global_weight: number;
    group_weight: number;
  };
  score_total: number;
  rarity: string;
}

// =============================================================================
// 1. Catalogue (GDD 8.2 — Chemin 2: 1 Idol x 1 Comeback)
// =============================================================================

export const groups = pgTable("groups", {
  id: serial("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  wikidataId: text("wikidata_id"),
  wikiEnSlug: text("wiki_en_slug"),
  wikiKoSlug: text("wiki_ko_slug"),
  kprofilesUrl: text("kprofiles_url"),
  accentColor: text("accent_color").notNull().default("#f43f5e"),
});

export const idols = pgTable(
  "idols",
  {
    id: serial("id").primaryKey(),
    groupId: integer("group_id")
      .notNull()
      .references(() => groups.id, { onDelete: "cascade" }),
    stageName: text("stage_name").notNull(),
    wikidataId: text("wikidata_id"),
    wikiEnSlug: text("wiki_en_slug"),
    wikiKoSlug: text("wiki_ko_slug"),
  },
  (table) => [
    uniqueIndex("idols_group_stage_unique").on(table.groupId, table.stageName),
  ]
);

export const comebacks = pgTable(
  "comebacks",
  {
    id: serial("id").primaryKey(),
    groupId: integer("group_id")
      .notNull()
      .references(() => groups.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    releaseDate: text("release_date").notNull(),
    youtubeMvId: text("youtube_mv_id"),
    lockedAt: timestamp("locked_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("comebacks_group_title_unique").on(table.groupId, table.title),
  ]
);

export const cards = pgTable(
  "cards",
  {
    id: serial("id").primaryKey(),
    idolId: integer("idol_id")
      .notNull()
      .references(() => idols.id, { onDelete: "cascade" }),
    comebackId: integer("comeback_id").references(() => comebacks.id, {
      onDelete: "set null",
    }),
    rarity: rarityEnum("rarity").notNull(),
    scoreTotal: real("score_total").notNull().default(0),
    scoreSnapshot: jsonb("score_snapshot").$type<ScoreSnapshot | null>(),
    imageKey: text("image_key").notNull(),
    mediaType: text("media_type").$type<CardMediaType>().notNull().default("webp"),
    mediaUrl: text("media_url"),
    posterUrl: text("poster_url"),
    isActive: boolean("is_active").notNull().default(true),
    iconicTitle: text("iconic_title"),
    iconicCategory: text("iconic_category").$type<IconicCategory | null>(),
    iconicDescription: text("iconic_description"),
    customDesignKey: text("custom_design_key"),
    customDesignConfig: jsonb("custom_design_config").$type<IconicDesignConfig | null>(),
  },
  (table) => [
    index("cards_rarity_active_idx").on(table.rarity, table.isActive),
    index("cards_comeback_idx").on(table.comebackId),
  ]
);

// =============================================================================
// 2. Joueurs, Inventaire & Better Auth (GDD 8.2)
// =============================================================================

export const users = pgTable("users", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),

  // Selka player fields
  discordId: text("discord_id").unique(),
  username: text("username"),
  avatarUrl: text("avatar_url"),
  renaissanceLevel: integer("renaissance_level").notNull().default(0),
  ultGroupId: integer("ult_group_id").references(() => groups.id, {
    onDelete: "set null",
  }),
  boosterCharges: integer("booster_charges").notNull().default(3),
  lastChargeAt: timestamp("last_charge_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const sessions = pgTable("sessions", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  token: text("token").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
});

export const accounts = pgTable("accounts", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at", {
    withTimezone: true,
  }),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at", {
    withTimezone: true,
  }),
  scope: text("scope"),
  password: text("password"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const verifications = pgTable("verifications", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow(),
});

export const userCards = pgTable(
  "user_cards",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    cardId: integer("card_id")
      .notNull()
      .references(() => cards.id, { onDelete: "cascade" }),
    quantity: integer("quantity").notNull().default(1),
    firstObtainedAt: timestamp("first_obtained_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.cardId] })]
);

// =============================================================================
// 3. Binders & Wishlist (GDD 8.2)
// =============================================================================

export const binders = pgTable("binders", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  themeId: text("theme_id").notNull().default("rose-quartz"),
  title: text("title").notNull().default("Mon Binder Selka"),
  isPublic: boolean("is_public").notNull().default(true),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const binderSlots = pgTable(
  "binder_slots",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    pageNumber: integer("page_number").notNull(), // 1..10
    slotIndex: integer("slot_index").notNull(), // 0..8
    cardId: integer("card_id").references(() => cards.id, {
      onDelete: "set null",
    }),
    toploaderStyle: text("toploader_style").notNull().default("clear"),
  },
  (table) => [
    primaryKey({
      columns: [table.userId, table.pageNumber, table.slotIndex],
    }),
  ]
);

export const wishlists = pgTable(
  "wishlists",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    cardId: integer("card_id")
      .notNull()
      .references(() => cards.id, { onDelete: "cascade" }),
    priority: integer("priority").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.cardId] }),
    index("wishlists_card_user_idx").on(table.cardId, table.userId),
  ]
);

// =============================================================================
// 4. Marché d'échanges (GDD 8.2)
// =============================================================================

export const trades = pgTable(
  "trades",
  {
    id: serial("id").primaryKey(),
    senderId: text("sender_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    receiverId: text("receiver_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: tradeStatusEnum("status").notNull().default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  },
  (table) => [
    index("trades_sender_idx").on(table.senderId, table.status),
    index("trades_receiver_idx").on(table.receiverId, table.status),
  ]
);

export const tradeItems = pgTable(
  "trade_items",
  {
    id: serial("id").primaryKey(),
    tradeId: integer("trade_id")
      .notNull()
      .references(() => trades.id, { onDelete: "cascade" }),
    ownerId: text("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    cardId: integer("card_id")
      .notNull()
      .references(() => cards.id, { onDelete: "cascade" }),
    quantity: integer("quantity").notNull().default(1),
  },
  (table) => [index("trade_items_trade_idx").on(table.tradeId)]
);
