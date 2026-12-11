import { migrate } from "drizzle-orm/node-postgres/migrator";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

/** Applies ./drizzle-founders to the founders database. Run: npm run founders:migrate */
async function main() {
  const url = process.env.FOUNDERS_DATABASE_URL;
  if (!url) throw new Error("FOUNDERS_DATABASE_URL is not set.");
  const pool = new Pool({ connectionString: url, max: 1 });
  await migrate(drizzle(pool), { migrationsFolder: "./drizzle-founders" });
  await pool.end();
  console.log("Founders migrations applied.");
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
