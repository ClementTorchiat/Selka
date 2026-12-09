import { defineConfig } from "drizzle-kit";

const dbUrl =
  process.env.DATABASE_URL || "postgresql://selka:selka_dev@localhost:5432/selka";

export default defineConfig({
  out: "./drizzle",
  schema: "./src/db/schema.ts",
  dialect: "postgresql",
  dbCredentials: {
    url: dbUrl,
  },
});
