import { defineConfig } from "drizzle-kit";

try {
  process.loadEnvFile(".env");
} catch {
  // .env is optional; FOUNDERS_DATABASE_URL may come from the shell
}

/** The founders database (APP-57), apart from the Builder's. npm run founders:generate, then founders:migrate. */
export default defineConfig({
  schema: "./src/db/founders-schema.ts",
  out: "./drizzle-founders",
  dialect: "postgresql",
  dbCredentials: { url: process.env.FOUNDERS_DATABASE_URL ?? "" },
});
