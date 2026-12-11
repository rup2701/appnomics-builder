import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as foundersSchema from "./founders-schema";

/**
 * The founders database (APP-57), at FOUNDERS_DATABASE_URL. Opened on first use, so the Builder runs without it;
 * /founders says plainly when it is not set. Never log the connection string.
 */
const g = globalThis as unknown as { foundersPool?: Pool };

export const foundersConfigured = () => !!process.env.FOUNDERS_DATABASE_URL;

export function foundersDb() {
  const url = process.env.FOUNDERS_DATABASE_URL;
  if (!url) throw new Error("FOUNDERS_DATABASE_URL is not set.");
  g.foundersPool ??= new Pool({ connectionString: url, max: 2 });
  return drizzle(g.foundersPool, { schema: foundersSchema });
}

export async function closeFoundersDb() {
  await g.foundersPool?.end();
  g.foundersPool = undefined;
}

export { foundersSchema };
