import type { ReactNode } from "react";
import Link from "next/link";
import type { foundersSchema } from "@/db/founders";
import { PIPELINE_STAGES, type FoundersWeek, type Ticket } from "@/lib/founders/week";
import { dueState, groupBuilt, repoName, sortPipeline, splitDated, stageCounts, type StuckRow } from "@/lib/founders/present";
import { PROPOSALS, proposalRows } from "@/lib/founders/proposals";
import { deletePipelineAction, freeChangeAction, savePipelineAction } from "./actions";
import { CopyLink } from "./copy-link";

type Person = typeof foundersSchema.pipeline.$inferSelect;
type Response = typeof foundersSchema.responses.$inferSelect;

/**
 * What /founders draws, from data page.tsx has already loaded after the sign-in and admin check. Summary first: what needs
 * RP, then the week in numbers, then the detail, with long lists folded.
 */
export function FoundersView({ stuck = [], all, pick, week, people, answers, today = new Date().toISOString().slice(0, 10) }: { stuck?: StuckRow[]; all: { weekEnd: string }[]; pick?: string; week?: FoundersWeek; people: Person[]; answers: Response[]; today?: string }) {
  const pipeline = sortPipeline(people);
  const due = pipeline.map((p) => ({ p, s: dueState(p, today) })).filter((x) => x.s);
  const urgent = week?.priorities.filter((t) => t.priority === "Urgent" || (t.due && t.due <= today)) ?? [];
  const active = people.filter((p) => !["Won", "Lost", "On hold"].includes(p.stage)).length;
  const newAnswers = week ? answers.filter((a) => a.createdAt.toISOString().slice(0, 10) >= week.window.start) : answers;

  return (
    <Page>
      <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2">
        <nav aria-label="Weeks" className="flex flex-wrap gap-2">
          {all.slice(0, 8).map((x) => (
            <Link key={x.weekEnd} href={`/founders?week=${x.weekEnd}`} aria-current={x.weekEnd === pick ? "page" : undefined} className={`rounded-full border px-3 py-1 text-sm ${x.weekEnd === pick ? "border-foreground bg-foreground text-background" : "border-foreground/15 text-foreground/80 hover:border-foreground/40"}`}>
              Week ending {nice(x.weekEnd)}
            </Link>
          ))}
        </nav>
        {week && <span className="text-sm text-foreground/60">{nice(week.window.start)} to {nice(week.window.end)} · written {new Date(week.generatedAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}</span>}
      </div>

      {week?.missing.length ? (
        <div role="status" className="mt-5 rounded-2xl bg-foreground/[0.05] px-4 py-3 text-sm text-foreground/85">
          <span className="font-medium">Not read this time: </span>{week.missing.join(", ")}
        </div>
      ) : null}

      {/* What needs RP, only when something does. */}
      {(stuck.length || week?.shipped.notDeployed.length || due.length || urgent.length) ? (
        <section aria-labelledby="needs" className="mt-6 rounded-3xl border border-amber-300/70 bg-amber-50 p-5">
          <h2 id="needs" className="text-lg">Needs you</h2>
          <ul className="mt-3 grid gap-3 md:grid-cols-3">
            {stuck.length > 0 && (
              <li className="rounded-2xl bg-white/80 p-3 text-sm" data-testid="stuck-changes">
                <p className="font-medium">Changes that did not publish</p>
                <ul className="mt-1.5 space-y-2.5">
                  {stuck.map((s) => (
                    <li key={`${s.projectId}-${s.msgId}`}>
                      <span className="font-medium">{s.site}</span>: {s.change}
                      <span className="block text-xs text-foreground/70">
                        Tried {s.tries === 1 ? "once" : `${s.tries} times`}, last {nice(s.last.slice(0, 10))} · {s.emailed ? "email sent" : "no email was sent"}{s.ownerEmail ? <> · <a href={`mailto:${s.ownerEmail}`} className="underline">{s.ownerEmail}</a></> : null}
                      </span>
                      {s.needsUs && (
                        <form action={freeChangeAction} className="mt-1">
                          <input type="hidden" name="projectId" value={s.projectId} />
                          <input type="hidden" name="msgId" value={s.msgId} />
                          <button type="submit" className="rounded-full border border-foreground/25 px-3 py-1 text-xs hover:border-foreground/60">Fixed, let them try again</button>
                        </form>
                      )}
                    </li>
                  ))}
                </ul>
              </li>
            )}
            {week && week.shipped.notDeployed.length > 0 && (
              <li className="rounded-2xl bg-white/80 p-3 text-sm">
                <p className="font-medium">Run fly deploy</p>
                <p className="mt-0.5 text-foreground/70">Merged, not live on the worker:</p>
                <ul className="mt-1.5 space-y-1">{week.shipped.notDeployed.map((s) => <li key={s} className="text-foreground/85">{s.replace(/^appnomics-/, "")}</li>)}</ul>
              </li>
            )}
            {due.length > 0 && (
              <li className="rounded-2xl bg-white/80 p-3 text-sm">
                <p className="font-medium">Pipeline next steps</p>
                <ul className="mt-1.5 space-y-1.5">
                  {due.map(({ p, s }) => (
                    <li key={p.id}><span className="font-medium">{p.name}</span>: {p.nextStep || "next step not set"} <Due s={s} date={p.nextDate} /></li>
                  ))}
                </ul>
              </li>
            )}
            {urgent.length > 0 && (
              <li className="rounded-2xl bg-white/80 p-3 text-sm">
                <p className="font-medium">Urgent or past due</p>
                <ul className="mt-1.5 space-y-1.5">{urgent.map((t) => <li key={t.id}><a href={t.url} className="hover:underline">{t.id} {t.title}</a></li>)}</ul>
              </li>
            )}
          </ul>
        </section>
      ) : null}

      {!week ? (
        <p className="mt-8 text-foreground/75">No week written yet. Run npm run founders:week to write this week.</p>
      ) : (
        <>
          <dl className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <Stat label="Pull requests merged" value={week.built.length} />
            <Stat label="Tickets closed" value={week.tickets.closed.length} sub={`${week.tickets.opened.length} opened`} />
            <Stat label="Sites live" value={week.shipped.published.length} />
            <Stat label="Changes made" value={week.numbers?.changes ?? "–"} />
            <Stat label="New owners" value={week.numbers?.newOwners ?? "–"} sub={week.numbers ? `${week.numbers.newProjects} new projects` : undefined} />
            <Stat label="Pipeline, active" value={active} sub={newAnswers.length ? `${newAnswers.length} new answers` : undefined} />
          </dl>

          <div className="mt-6 grid gap-6 lg:grid-cols-3">
            <div className="flex min-w-0 flex-col gap-6 lg:col-span-2">
              <Card title="Top priorities">
                {week.priorities.length ? (
                  <ol className="divide-y divide-foreground/[0.07]">
                    {week.priorities.map((t) => (
                      <li key={t.id} className="flex flex-wrap items-start gap-x-3 gap-y-0.5 py-2.5 first:pt-0 last:pb-0 sm:flex-nowrap">
                        <Priority p={t.priority} />
                        <a href={t.url} className="min-w-0 flex-1 text-sm hover:underline">
                          <span className="text-foreground/55">{t.id}</span> {t.title}
                        </a>
                        <span className="basis-full pl-[76px] text-xs text-foreground/60 sm:basis-auto sm:shrink-0 sm:pl-0">{t.status}{t.due ? ` · due ${nice(t.due)}` : ""}</span>
                      </li>
                    ))}
                  </ol>
                ) : <Empty>No priorities set.</Empty>}
              </Card>

              <Card title="Built" note={`${week.built.length} pull requests merged`}>
                {week.built.length ? (
                  <div className="flex flex-col gap-4">
                    {groupBuilt(week.built).map((g) => (
                      <div key={g.repo}>
                        <h3 className="mb-1.5 flex items-baseline gap-2 text-sm font-medium">{g.name}<span className="font-normal text-foreground/55">{g.prs.length}</span></h3>
                        <PrList prs={g.prs.slice(0, 5)} />
                        {g.prs.length > 5 && (
                          <details className="group mt-1">
                            <summary className="cursor-pointer list-none text-xs text-foreground/60 hover:text-foreground"><span className="group-open:hidden">Show {g.prs.length - 5} more</span><span className="hidden group-open:inline">Show fewer</span></summary>
                            <PrList prs={g.prs.slice(5)} />
                          </details>
                        )}
                      </div>
                    ))}
                  </div>
                ) : <Empty>Nothing merged this week.</Empty>}
              </Card>
            </div>

            <div className="flex min-w-0 flex-col gap-6">
              <Card title="Shipped">
                {week.shipped.published.length ? (
                  <ul className="space-y-1.5 text-sm">
                    {week.shipped.published.map((s) => (
                      <li key={s.at + s.title} className="flex justify-between gap-3">
                        {s.url ? <a href={s.url} className="min-w-0 truncate hover:underline">{s.title}</a> : <span className="min-w-0 truncate">{s.title}</span>}
                        <span className="shrink-0 text-foreground/55">{nice(s.at.slice(0, 10))}</span>
                      </li>
                    ))}
                  </ul>
                ) : <Empty>No sites went live.</Empty>}
                <p className="mt-3 text-xs text-foreground/60">Worker releases on Fly: {week.shipped.fly.length || "none"}. The Builder, landing and Joyride go live on Vercel when merged.</p>
              </Card>

              <Card title="Tickets">
                <TicketGroup label="Closed" list={week.tickets.closed} />
                <TicketGroup label="Opened" list={week.tickets.opened} />
                {week.tickets.moved.length > 0 && <TicketGroup label="Moved" list={week.tickets.moved} />}
              </Card>

              <Card title="Pipeline" note={`${people.length} people`}>
                <div className="flex flex-wrap gap-1.5">
                  {stageCounts(people).map((s) => <span key={s.stage} className={`rounded-full px-2.5 py-0.5 text-xs ${STAGE_TONE[s.stage]}`}>{s.stage} {s.n}</span>)}
                </div>
                <a href="#pipeline" className="mt-3 inline-block text-sm text-foreground/70 hover:text-foreground">See and edit the pipeline ↓</a>
              </Card>
            </div>
          </div>

          <Card title="Musings and decisions" className="mt-6">
            <div className="grid gap-6 md:grid-cols-3">
              <Dated label="Decisions" list={week.musings.decisions} />
              <Dated label="Timeline" list={week.musings.timeline} />
              <Dated label="Parking lot, new" list={week.musings.parkingLot} />
            </div>
          </Card>
        </>
      )}

      <Card title="Responses" note={answers.length ? `${answers.length} from appnomics.dev/for` : undefined} id="responses" className="mt-6">
        {answers.length ? (
          <div className="space-y-2">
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
        ) : <Empty>No answers yet. Pages at appnomics.dev/for send them here and by email.</Empty>}
      </Card>

      <Card title="Pipeline" note="People we approached, kept across weeks" id="pipeline" className="mt-6">
        <div className="hidden grid-cols-[1.3fr_0.8fr_1.8fr_0.7fr_3.5rem] gap-3 border-b border-foreground/10 pb-2 text-xs text-foreground/55 md:grid">
          <span>Who</span><span>Stage</span><span>Next step</span><span>By</span><span />
        </div>
        <ul className="divide-y divide-foreground/[0.07]">
          {pipeline.map((p) => {
            const s = dueState(p, today);
            return (
              <li key={p.id}>
                <details className="group">
                  <summary className="grid cursor-pointer list-none grid-cols-[1fr_auto] gap-x-3 gap-y-1 py-3 md:grid-cols-[1.3fr_0.8fr_1.8fr_0.7fr_3.5rem] md:items-center">
                    <span className="min-w-0">
                      <span className="text-sm font-medium">{p.name}</span>
                      {(p.org && p.org !== p.name) || p.via ? <span className="block truncate text-xs text-foreground/55">{[p.org !== p.name ? p.org : "", p.via ? `via ${p.via}` : ""].filter(Boolean).join(" · ")}</span> : null}
                    </span>
                    <span className="justify-self-end md:justify-self-start"><span className={`rounded-full px-2.5 py-0.5 text-xs ${STAGE_TONE[p.stage] ?? STAGE_TONE.Idea}`}>{p.stage}</span></span>
                    <span className="col-span-2 min-w-0 text-sm text-foreground/80 md:col-span-1">{p.nextStep || <span className="text-foreground/45">{p.notes ? p.notes : "No next step"}</span>}</span>
                    <span className="text-sm">{p.nextDate ? <Due s={s} date={p.nextDate} plain /> : <span className="text-foreground/40">–</span>}</span>
                    <span className="justify-self-end text-xs text-foreground/55 group-open:text-foreground">Edit</span>
                  </summary>
                  <PipelineForm p={p} week={pick} />
                </details>
              </li>
            );
          })}
        </ul>
        <details className="mt-3">
          <summary className="cursor-pointer list-none text-sm text-foreground/70 hover:text-foreground">+ Add a person</summary>
          <PipelineForm week={pick} />
        </details>
      </Card>

      <Card title="Proposals sent" note={`${PROPOSALS.length} pages at appnomics.dev/for`} id="proposals" className="mt-6">
        <ul className="divide-y divide-foreground/[0.07]">
          {proposalRows(PROPOSALS, answers).map((p) => (
            <li key={p.page} className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 py-3 md:grid-cols-[1.2fr_1.6fr_0.9fr_auto]">
              <span className="min-w-0">
                <span className="block text-sm font-medium">{p.who}</span>
                <a href={p.url} target="_blank" rel="noreferrer" className="block truncate text-xs text-foreground/60 underline-offset-2 hover:underline">appnomics.dev/for/{p.page}</a>
              </span>
              <span className="col-span-2 row-start-2 text-sm text-foreground/75 md:col-span-1 md:row-start-auto">{p.what}</span>
              <span className="col-span-2 row-start-3 text-xs text-foreground/60 md:col-span-1 md:row-start-auto">
                Sent {nice(p.sent)} · {p.answers ? <a href="#responses" className="text-foreground hover:underline">{p.answers} {p.answers === 1 ? "answer" : "answers"}, last {p.lastAnswer!.toLocaleDateString("en-US", { month: "short", day: "numeric" })}</a> : "no answer yet"}
              </span>
              <span className="col-start-2 row-start-1 justify-self-end md:col-start-auto md:row-start-auto"><CopyLink url={p.url} /></span>
            </li>
          ))}
        </ul>
      </Card>
    </Page>
  );
}

const STAGE_TONE: Record<string, string> = {
  Idea: "bg-foreground/[0.06] text-foreground/70",
  Approached: "bg-sky-50 text-sky-900",
  Talking: "bg-sky-100 text-sky-950",
  Proposal: "bg-violet-100 text-violet-950",
  Won: "bg-emerald-100 text-emerald-950",
  "On hold": "bg-amber-50 text-amber-900",
  Lost: "bg-foreground/[0.04] text-foreground/50",
};

function Due({ s, date, plain }: { s: "overdue" | "soon" | null; date: string | null; plain?: boolean }) {
  if (!date) return null;
  const tone = s === "overdue" ? "text-destructive" : s === "soon" ? "text-amber-800" : "text-foreground/65";
  return <span className={tone}>{plain ? "" : "· "}{s === "overdue" ? "was due " : plain ? "" : "by "}{nice(date)}</span>;
}

function Priority({ p }: { p?: string }) {
  const tone = p === "Urgent" ? "bg-destructive/10 text-destructive" : p === "High" ? "bg-amber-50 text-amber-900" : "bg-foreground/[0.05] text-foreground/60";
  return <span className={`mt-0.5 w-16 shrink-0 rounded-full px-2 py-0.5 text-center text-[11px] ${tone}`}>{p && p !== "None" ? p : "No priority"}</span>;
}

function PrList({ prs }: { prs: FoundersWeek["built"] }) {
  return (
    <ul className="space-y-1 text-sm">
      {prs.map((p) => (
        <li key={`${p.repo}${p.number}`} className="flex gap-2">
          <span className="w-9 shrink-0 text-right tabular-nums text-foreground/50">#{p.number}</span>
          <a href={p.url} className="min-w-0 hover:underline" title={`${repoName(p.repo)} #${p.number}`}>{p.title}</a>
        </li>
      ))}
    </ul>
  );
}

function TicketGroup({ label, list }: { label: string; list: Ticket[] }) {
  return (
    <div className="mb-3 last:mb-0">
      <h3 className="mb-1 text-xs text-foreground/60">{label} · {list.length}</h3>
      {list.length ? (
        <ul className="space-y-1 text-sm">{list.map((t) => <li key={t.id}><a href={t.url} className="hover:underline"><span className="text-foreground/55">{t.id}</span> {t.title}</a></li>)}</ul>
      ) : <Empty>None.</Empty>}
    </div>
  );
}

/** Dated notes with the date apart, three lines each (the full note is in the vault); the first five shown, the rest folded. */
function Dated({ label, list }: { label: string; list: string[] }) {
  const item = (s: string) => {
    const d = splitDated(s);
    return (
      <li key={s} className="line-clamp-3 text-sm" title={d.text}>
        {d.date && <span className="mr-1.5 rounded bg-foreground/[0.06] px-1.5 py-0.5 text-[11px] text-foreground/65">{d.date}</span>}
        <span className="text-foreground/85">{d.text}</span>
      </li>
    );
  };
  return (
    <div className="min-w-0">
      <h3 className="mb-2 text-sm font-medium">{label} <span className="font-normal text-foreground/55">{list.length}</span></h3>
      {list.length ? (
        <>
          <ul className="space-y-2.5">{list.slice(0, 5).map(item)}</ul>
          {list.length > 5 && (
            <details className="group mt-2">
              <summary className="cursor-pointer list-none text-xs text-foreground/60 hover:text-foreground"><span className="group-open:hidden">Show {list.length - 5} more</span><span className="hidden group-open:inline">Show fewer</span></summary>
              <ul className="mt-2.5 space-y-2.5">{list.slice(5).map(item)}</ul>
            </details>
          )}
        </>
      ) : <Empty>None this week.</Empty>}
    </div>
  );
}

function PipelineForm({ p, week }: { p?: Person; week?: string }) {
  const input = "w-full rounded-lg border border-foreground/15 bg-white px-2.5 py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-ring";
  const label = "block text-xs text-foreground/60";
  return (
    <form action={savePipelineAction} className="mb-3 grid grid-cols-2 gap-2 rounded-2xl bg-foreground/[0.03] p-3 md:grid-cols-6">
      <input type="hidden" name="id" value={p?.id ?? ""} />
      <input type="hidden" name="week" value={week ?? ""} />
      <label><span className={label}>Name</span><input name="name" defaultValue={p?.name} required className={input} /></label>
      <label><span className={label}>Org</span><input name="org" defaultValue={p?.org} className={input} /></label>
      <label><span className={label}>Via</span><input name="via" defaultValue={p?.via} className={input} /></label>
      <label><span className={label}>Stage</span>
        <select name="stage" defaultValue={p?.stage ?? "Approached"} className={input}>{PIPELINE_STAGES.map((s) => <option key={s}>{s}</option>)}</select>
      </label>
      <label><span className={label}>Last contact</span><input type="date" name="lastContact" defaultValue={p?.lastContact ?? ""} className={input} /></label>
      <label><span className={label}>Next step by</span><input type="date" name="nextDate" defaultValue={p?.nextDate ?? ""} className={input} /></label>
      <label className="col-span-2 md:col-span-3"><span className={label}>Next step</span><input name="nextStep" defaultValue={p?.nextStep} className={input} /></label>
      <label className="col-span-2 md:col-span-3"><span className={label}>Notes</span><input name="notes" defaultValue={p?.notes} className={input} /></label>
      <div className="col-span-2 flex justify-end gap-2 md:col-span-6">
        {p && <button formAction={deletePipelineAction} className="rounded-lg px-3 py-1.5 text-sm text-foreground/60 hover:text-destructive">Remove</button>}
        <button className="rounded-lg bg-foreground px-3.5 py-1.5 text-sm text-background hover:opacity-90">{p ? "Save" : "Add"}</button>
      </div>
    </form>
  );
}

export function Page({ children }: { children: ReactNode }) {
  return (
    <main className="min-h-screen bg-background">
      <div className="mx-auto max-w-6xl px-4 py-10">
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

function Card({ title, note, id, className = "", children }: { title: string; note?: string; id?: string; className?: string; children: ReactNode }) {
  return (
    <section id={id} className={`min-w-0 rounded-3xl border border-foreground/10 bg-white p-5 ${className}`}>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 className="text-xl">{title}</h2>
        {note && <span className="text-sm text-foreground/55">{note}</span>}
      </div>
      {children}
    </section>
  );
}

function Stat({ label, value, sub }: { label: string; value: number | string; sub?: string }) {
  return (
    <div className="rounded-2xl border border-foreground/10 bg-white p-4">
      <dt className="text-xs text-foreground/60">{label}</dt>
      <dd className="mt-1 text-3xl tabular-nums">{value}</dd>
      {sub && <dd className="mt-0.5 text-xs text-foreground/55">{sub}</dd>}
    </div>
  );
}

const Empty = ({ children }: { children: ReactNode }) => <p className="text-sm text-foreground/55">{children}</p>;
const nice = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
