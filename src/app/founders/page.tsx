import type { ReactNode } from "react";
import Link from "next/link";
import { asc, desc, eq } from "drizzle-orm";
import { notFound, redirect } from "next/navigation";
import { getUser } from "@/lib/session";
import { isAdmin } from "@/lib/admin";
import { foundersConfigured, foundersDb, foundersSchema } from "@/db/founders";
import { PIPELINE_STAGES, type FoundersWeek, type Ticket } from "@/lib/founders/week";
import { deletePipelineAction, savePipelineAction } from "./actions";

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

  return (
    <Page>
      <nav aria-label="Weeks" className="mt-4 flex flex-wrap gap-2">
        {all.map((x) => (
          <Link key={x.weekEnd} href={`/founders?week=${x.weekEnd}`} aria-current={x.weekEnd === pick ? "page" : undefined} className={`rounded-full border px-3 py-1 text-sm ${x.weekEnd === pick ? "border-foreground bg-foreground text-background" : "border-foreground/15 text-foreground/80 hover:border-foreground/40"}`}>
            Week ending {nice(x.weekEnd)}
          </Link>
        ))}
      </nav>

      {!week ? (
        <p className="mt-8 text-foreground/75">No week written yet. Run npm run founders:week to write this week.</p>
      ) : (
        <>
          <p className="mt-3 text-sm text-foreground/65">
            {nice(week.window.start)} to {nice(week.window.end)} · written {new Date(week.generatedAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}
          </p>

          {week.missing.length > 0 && (
            <div role="status" className="mt-5 rounded-2xl bg-foreground/[0.05] px-4 py-3 text-sm text-foreground/85">
              <p className="font-medium">Not read this time</p>
              <ul className="mt-1 list-disc pl-5">{week.missing.map((m) => <li key={m}>{m}</li>)}</ul>
            </div>
          )}

          <Section title="Top priorities">
            {week.priorities.length || week.pipelineDue.length ? (
              <ol className="space-y-2">
                {week.priorities.map((t) => <TicketLine key={t.id} t={t} showPriority />)}
                {week.pipelineDue.map((p) => (
                  <li key={p.name} className="text-sm"><span className="font-medium">{p.name}</span>: {p.nextStep} <span className="text-foreground/60">· by {nice(p.nextDate)}</span></li>
                ))}
              </ol>
            ) : <Empty />}
          </Section>

          <Section title="Tickets">
            <div className="grid gap-6 md:grid-cols-3">
              <TicketList label="Closed" list={week.tickets.closed} />
              <TicketList label="Opened" list={week.tickets.opened} />
              <TicketList label="Moved" list={week.tickets.moved} />
            </div>
          </Section>

          <Section title={`Built · ${week.built.length} merged`}>
            {week.built.length ? (
              <ul className="space-y-1.5 text-sm">
                {week.built.map((p) => (
                  <li key={`${p.repo}${p.number}`}>
                    <span className="text-foreground/60">{repoName(p.repo)} </span>
                    <a href={p.url} className="underline-offset-2 hover:underline">#{p.number} {p.title}</a>
                  </li>
                ))}
              </ul>
            ) : <Empty />}
          </Section>

          <Section title="Shipped">
            {week.shipped.notDeployed.length > 0 && (
              <div className="mb-4 rounded-2xl bg-destructive/[0.07] px-4 py-3 text-sm text-destructive">
                <p className="font-medium">Merged, not deployed (needs fly deploy)</p>
                <ul className="mt-1 list-disc pl-5">{week.shipped.notDeployed.map((s) => <li key={s}>{s}</li>)}</ul>
              </div>
            )}
            <p className="text-sm text-foreground/70">The Builder, landing and Joyride deploy on Vercel when merged. Fly releases of the worker: {week.shipped.fly.length || "none"} this week.</p>
            {week.shipped.published.length > 0 && (
              <ul className="mt-3 space-y-1 text-sm">
                {week.shipped.published.map((s) => (
                  <li key={s.at + s.title}>{s.url ? <a href={s.url} className="underline-offset-2 hover:underline">{s.title}</a> : s.title} <span className="text-foreground/60">· site live {nice(s.at.slice(0, 10))}</span></li>
                ))}
              </ul>
            )}
          </Section>

          <Section title="Product numbers">
            {week.numbers ? (
              <dl className="grid grid-cols-2 gap-3 md:grid-cols-5">
                <Stat label="New owners" value={week.numbers.newOwners} />
                <Stat label="New projects" value={week.numbers.newProjects} />
                <Stat label="Sites built live" value={week.numbers.builds.live ?? 0} />
                <Stat label="Publishes" value={week.numbers.publishes} />
                <Stat label="Changes made" value={week.numbers.changes} />
              </dl>
            ) : <Empty />}
            <p className="mt-3 text-xs text-foreground/60">Waitlist signups for early.appnomics.dev are not counted here yet.</p>
          </Section>

          <Section title="Musings and decisions">
            <div className="grid gap-6 md:grid-cols-3">
              <Lines label="Decisions" list={week.musings.decisions} />
              <Lines label="Timeline" list={week.musings.timeline} />
              <Lines label="Parking lot, new" list={week.musings.parkingLot} />
            </div>
          </Section>
        </>
      )}

      <Section title={`Responses · ${answers.length}`} id="responses">
        <p className="mb-3 text-sm text-foreground/70">Answers sent from the pages at appnomics.dev/for/, newest first. Each one is also emailed to ADMIN_NOTIFY_EMAIL.</p>
        {answers.length ? (
          <div className="space-y-3">
            {answers.map((r, n) => (
              <details key={r.id} className="rounded-2xl border border-foreground/10 px-4 py-3" open={n === 0}>
                <summary className="cursor-pointer text-sm">
                  <span className="font-medium">{r.name}</span> <span className="text-foreground/60">· {r.email} · for/{r.page} · {r.createdAt.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}{r.emailed ? "" : " · not emailed"}</span>
                </summary>
                <dl className="mt-3 space-y-2 text-sm">
                  {(r.answers as { label: string; value: string }[]).map((a, i) => (
                    <div key={i}>
                      <dt className="font-medium">{a.label}</dt>
                      <dd className="whitespace-pre-wrap text-foreground/80">{a.value}</dd>
                    </div>
                  ))}
                </dl>
              </details>
            ))}
          </div>
        ) : <p className="text-sm text-foreground/55">No answers yet.</p>}
      </Section>

      <Section title="Pipeline" id="pipeline">
        <p className="mb-3 text-sm text-foreground/70">People we approached. Edit a row and save; it is kept across weeks.</p>
        <div className="space-y-3">
          {people.map((p) => <PipelineRow key={p.id} p={p} week={pick} />)}
          <PipelineRow week={pick} />
        </div>
      </Section>
    </Page>
  );
}

type Person = typeof foundersSchema.pipeline.$inferSelect;

function PipelineRow({ p, week }: { p?: Person; week?: string }) {
  const input = "w-full rounded-lg border border-foreground/15 bg-white px-2.5 py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-ring";
  const label = "block text-xs text-foreground/60";
  return (
    <form action={savePipelineAction} className={`grid grid-cols-2 gap-2 rounded-2xl border p-3 md:grid-cols-8 ${p ? "border-foreground/10" : "border-dashed border-foreground/25"}`}>
      <input type="hidden" name="id" value={p?.id ?? ""} />
      <input type="hidden" name="week" value={week ?? ""} />
      <label className="md:col-span-1"><span className={label}>Name</span><input name="name" defaultValue={p?.name} required placeholder={p ? undefined : "Add a person"} className={input} /></label>
      <label><span className={label}>Org</span><input name="org" defaultValue={p?.org} className={input} /></label>
      <label><span className={label}>Via</span><input name="via" defaultValue={p?.via} className={input} /></label>
      <label><span className={label}>Stage</span>
        <select name="stage" defaultValue={p?.stage ?? "Approached"} className={input}>{PIPELINE_STAGES.map((s) => <option key={s}>{s}</option>)}</select>
      </label>
      <label><span className={label}>Last contact</span><input type="date" name="lastContact" defaultValue={p?.lastContact ?? ""} className={input} /></label>
      <label className="md:col-span-2"><span className={label}>Next step</span><input name="nextStep" defaultValue={p?.nextStep} className={input} /></label>
      <label><span className={label}>By</span><input type="date" name="nextDate" defaultValue={p?.nextDate ?? ""} className={input} /></label>
      <label className="col-span-2 md:col-span-6"><span className={label}>Notes</span><input name="notes" defaultValue={p?.notes} className={input} /></label>
      <div className="col-span-2 flex items-end justify-end gap-2">
        <button className="rounded-lg border border-foreground/25 px-3 py-1.5 text-sm hover:bg-foreground hover:text-background">{p ? "Save" : "Add"}</button>
        {p && <button formAction={deletePipelineAction} className="rounded-lg px-3 py-1.5 text-sm text-foreground/60 hover:text-destructive">Remove</button>}
      </div>
    </form>
  );
}

function Page({ children }: { children: ReactNode }) {
  return (
    <main className="min-h-screen bg-background">
      <div className="mx-auto max-w-5xl px-4 py-10">
        <div className="flex items-baseline justify-between gap-4">
          <h1 className="text-4xl">Founders</h1>
          <Link href="/projects" className="text-sm text-foreground/70 hover:text-foreground">Back to projects</Link>
        </div>
        <p className="mt-2 text-foreground/70">What happened this week, and what comes next.</p>
        {children}
      </div>
    </main>
  );
}

function Section({ title, id, children }: { title: string; id?: string; children: ReactNode }) {
  return (
    <section id={id} className="mt-8 rounded-3xl border border-foreground/10 bg-white p-5">
      <h2 className="mb-3 text-xl">{title}</h2>
      {children}
    </section>
  );
}

function TicketLine({ t, showPriority }: { t: Ticket; showPriority?: boolean }) {
  return (
    <li className="text-sm">
      <a href={t.url} className="underline-offset-2 hover:underline"><span className="text-foreground/60">{t.id}</span> {t.title}</a>
      <span className="text-foreground/60"> · {t.status}{showPriority && t.priority ? ` · ${t.priority}` : ""}{t.due ? ` · due ${nice(t.due)}` : ""}</span>
    </li>
  );
}

function TicketList({ label, list }: { label: string; list: Ticket[] }) {
  return (
    <div>
      <h3 className="mb-2 text-sm font-medium">{label} · {list.length}</h3>
      {list.length ? <ul className="space-y-1.5">{list.map((t) => <TicketLine key={t.id} t={t} />)}</ul> : <Empty />}
    </div>
  );
}

function Lines({ label, list }: { label: string; list: string[] }) {
  return (
    <div>
      <h3 className="mb-2 text-sm font-medium">{label} · {list.length}</h3>
      {list.length ? <ul className="space-y-2 text-sm">{list.map((s) => <li key={s} className="line-clamp-3" title={s}>{s}</li>)}</ul> : <Empty />}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-2xl bg-foreground/[0.04] p-3">
      <dt className="text-xs text-foreground/65">{label}</dt>
      <dd className="mt-1 text-2xl">{value}</dd>
    </div>
  );
}

const Empty = () => <p className="text-sm text-foreground/55">Nothing this week.</p>;
const nice = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const repoName = (r: string) => ({ "appnomics-builder": "Builder", "appnomics-runner": "Runner", "appnomics-landing": "Landing", "joyride-mobile": "Joyride", "daily12mins-mobile": "Daily12Mins" })[r] ?? r;
