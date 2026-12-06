import { NextResponse } from "next/server";
import { getUser } from "@/lib/session";
import { loadProject } from "@/lib/projects";
import { and, asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { shouldWakeAgain, wakeWorker } from "@/lib/wake-worker";

export const dynamic = "force-dynamic";

/** Current state. The workspace polls this while a build runs. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { id } = await ctx.params;
  const p = await loadProject(id, user.id);
  if (!p) return NextResponse.json({ error: "Not found." }, { status: 404 });
  // A job of this project still waiting after a while: the worker was falling asleep as it was queued, so wake it again.
  const [waiting] = await db.select({ createdAt: schema.jobs.createdAt }).from(schema.jobs).where(and(eq(schema.jobs.projectId, p.id), eq(schema.jobs.status, "queued"))).orderBy(asc(schema.jobs.createdAt)).limit(1);
  if (shouldWakeAgain(p.id, waiting?.createdAt ?? null)) await wakeWorker();
  return NextResponse.json({ state: p.state, status: p.status });
}
