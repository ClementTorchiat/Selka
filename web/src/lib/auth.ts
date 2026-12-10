import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { getDb } from "@/db";
import { ensureSchemaInitialized } from "@/db/bootstrap";
import { accounts, sessions, users, verifications } from "@/db/schema";

const discordClientId = process.env.DISCORD_CLIENT_ID?.trim();
const discordClientSecret = process.env.DISCORD_CLIENT_SECRET?.trim();

export const isDiscordConfigured = Boolean(
  discordClientId && discordClientSecret
);

export const isDevAuthEnabled =
  process.env.ENABLE_DEV_AUTH === "true" ||
  process.env.NODE_ENV !== "production";

export const auth = betterAuth({
  baseURL: process.env.BETTER_AUTH_URL || "http://localhost:3000",
  secret:
    process.env.BETTER_AUTH_SECRET ||
    "selka-local-dev-secret-change-me-in-production-32chars",
  database: drizzleAdapter(getDb(), {
    provider: "pg",
    schema: {
      user: users,
      session: sessions,
      account: accounts,
      verification: verifications,
    },
  }),
  emailAndPassword: {
    enabled: isDevAuthEnabled,
    minPasswordLength: 6,
  },
  socialProviders: isDiscordConfigured
    ? {
        discord: {
          clientId: discordClientId!,
          clientSecret: discordClientSecret!,
        },
      }
    : {},
  user: {
    additionalFields: {
      discordId: { type: "string", required: false },
      username: { type: "string", required: false },
      avatarUrl: { type: "string", required: false },
      renaissanceLevel: { type: "number", required: false, defaultValue: 0 },
      ultGroupId: { type: "number", required: false },
      boosterCharges: { type: "number", required: false, defaultValue: 3 },
      lastChargeAt: { type: "date", required: false },
    },
  },
  plugins: [nextCookies()],
});

export async function getServerSession(hdrs: Headers) {
  await ensureSchemaInitialized();
  return auth.api.getSession({ headers: hdrs });
}
