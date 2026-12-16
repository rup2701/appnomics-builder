import { asc, desc, eq } from "drizzle-orm";
import { notFound, redirect } from "next/navigation";
import { getUser } from "@/lib/session";
import { isAdmin } from "@/lib/admin";
import { foundersConfigured, foundersDb, foundersSchema } from "@/db/founders";
import type { FoundersWeek } from "@/lib/founders/week";
import { loadStuck } from "@/lib/founders/stuck";
import { FoundersView, Page } from "./view";

export const dynamic = "force-dynamic";

/** The founders weekly dashboard (APP-57). Only accounts on ADMIN_EMAILS can open it; everyone else gets a 404. */
export default async function Founders({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await getUser();
  if (!user) redirect("/signin");
  if (!isAdmin(user)) notFound();

  if (!foundersConfigured()) {
    return (
      <Page>
        <p className="mt-6 text-foreground/75">The founders database is not connected yet. Set FOUNDERS_DATABASE_URL, run the migration, then write the first week.</p>
      </Page>
    );
  }

  const db = foundersDb();
  const all = await db.select({ weekEnd: foundersSchema.weeks.weekEnd }).from(foundersSchema.weeks).orderBy(desc(foundersSchema.weeks.weekEnd)).limit(52);
  const asked = (await searchParams).week;
  const pick = typeof asked === "string" && all.some((x) => x.weekEnd === asked) ? asked : all[0]?.weekEnd;
  const [row] = pick ? await db.select().from(foundersSchema.weeks).where(eq(foundersSchema.weeks.weekEnd, pick)).limit(1) : [];
  const week = row?.sections as FoundersWeek | undefined;
  const people = await db.select().from(foundersSchema.pipeline).orderBy(asc(foundersSchema.pipeline.stage), asc(foundersSchema.pipeline.name));
  const answers = await db.select().from(foundersSchema.responses).orderBy(desc(foundersSchema.responses.createdAt)).limit(50);

  const stuck = await loadStuck();

  return <FoundersView stuck={stuck} all={all} pick={pick} week={week} people={people} answers={answers} />;
}
