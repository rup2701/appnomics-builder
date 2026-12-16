import "server-only";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { stuckRows, type StuckRow } from "./present";
import type { WorkspaceState } from "@/lib/workspace/types";

/** Approved changes on owners' sites that are still not live, read from the Builder database now (not from the weekly record). */
export async function loadStuck(): Promise<StuckRow[]> {
  const rows = await db
    .select({ id: schema.projects.id, title: schema.projects.title, state: schema.projects.state, email: schema.users.email })
    .from(schema.projects)
    .innerJoin(schema.users, eq(schema.users.id, schema.projects.ownerId))
    .where(and(eq(schema.projects.kind, "site"), isNull(schema.projects.archivedAt), sql`${schema.projects.state}::text LIKE '%"publishFailures"%'`))
    .orderBy(desc(schema.projects.updatedAt))
    .limit(50);
  return stuckRows(rows.map((r) => ({ ...r, state: r.state as WorkspaceState })));
}
