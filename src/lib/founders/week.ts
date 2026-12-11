/**
 * The founders weekly record (APP-57): what happened this week and what comes next. Pure functions from raw inputs
 * (Linear issues, merged pull requests, Fly releases, Builder counts, notes) to the sections shown on /founders.
 * scripts/founders-week.mts collects the inputs and writes one row a week. Money is left out for now.
 */

export const PIPELINE_STAGES = ["Idea", "Approached", "Talking", "Proposal", "Won", "On hold", "Lost"] as const;

export type Window = { start: string; end: string };

export type LinearIssue = {
  identifier: string;
  title: string;
  url: string;
  /** Linear priority: 0 none, 1 urgent, 2 high, 3 medium, 4 low. */
  priority: number;
  status: string;
  /** started, unstarted, backlog, completed, canceled, triage */
  statusType: string;
  createdAt: string;
  updatedAt: string;
  completedAt?: string | null;
  dueDate?: string | null;
};

export type MergedPr = { repo: string; number: number; title: string; url: string; mergedAt: string; files?: string[] };
export type FlyRelease = { version: number; at: string; description: string };
export type Published = { title: string; url?: string; at: string };
export type Numbers = { newOwners: number; newProjects: number; builds: Record<string, number>; publishes: number; changes: number };
export type PipelineDue = { name: string; nextStep: string; nextDate: string };

export type Ticket = { id: string; title: string; url: string; status: string; priority?: string; due?: string | null };

export type FoundersWeek = {
  window: Window;
  generatedAt: string;
  priorities: Ticket[];
  pipelineDue: PipelineDue[];
  tickets: { opened: Ticket[]; closed: Ticket[]; moved: Ticket[] };
  built: MergedPr[];
  shipped: { fly: FlyRelease[]; published: Published[]; notDeployed: string[] };
  numbers: Numbers | null;
  musings: { parkingLot: string[]; decisions: string[]; timeline: string[] };
  /** Sources that could not be read this time, said plainly on the page. */
  missing: string[];
};

const PRIORITY = ["None", "Urgent", "High", "Medium", "Low"];
const day = (iso: string) => iso.slice(0, 10);
const inWindow = (iso: string | null | undefined, w: Window) => !!iso && day(iso) >= w.start && day(iso) <= w.end;

/** The week that ends on the Friday on or before `now` (local date), Saturday to Friday. */
export function weekWindow(now: Date): Window {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const back = (d.getDay() - 5 + 7) % 7; // days since Friday
  const end = new Date(d);
  end.setDate(d.getDate() - back);
  const start = new Date(end);
  start.setDate(end.getDate() - 6);
  const f = (x: Date) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
  return { start: f(start), end: f(end) };
}

const ticket = (i: LinearIssue): Ticket => ({ id: i.identifier, title: i.title, url: i.url, status: i.status, priority: PRIORITY[i.priority] ?? "None", due: i.dueDate ?? null });

/** The five most important open things: Urgent and High tickets, Urgent first, then the nearest due date, then the newest. */
export function topPriorities(issues: LinearIssue[], limit = 5): Ticket[] {
  const open = issues.filter((i) => (i.priority === 1 || i.priority === 2) && !["completed", "canceled"].includes(i.statusType));
  open.sort((a, b) => a.priority - b.priority || (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999") || b.updatedAt.localeCompare(a.updatedAt));
  return open.slice(0, limit).map(ticket);
}

/** Opened, closed, and moved this week. A ticket opened and closed in the same week shows as closed. */
export function ticketsOfWeek(issues: LinearIssue[], w: Window) {
  const closed = issues.filter((i) => i.statusType === "completed" && inWindow(i.completedAt, w));
  const closedIds = new Set(closed.map((i) => i.identifier));
  const opened = issues.filter((i) => inWindow(i.createdAt, w) && !closedIds.has(i.identifier));
  const openedIds = new Set(opened.map((i) => i.identifier));
  const moved = issues.filter((i) => inWindow(i.updatedAt, w) && !closedIds.has(i.identifier) && !openedIds.has(i.identifier) && i.statusType !== "canceled");
  return { opened: opened.map(ticket), closed: closed.map(ticket), moved: moved.map(ticket) };
}

/** Merged pull requests in the window, newest first. */
export function builtThisWeek(prs: MergedPr[], w: Window): MergedPr[] {
  return prs.filter((p) => inWindow(p.mergedAt, w)).sort((a, b) => b.mergedAt.localeCompare(a.mergedAt));
}

/** Repos whose changes go live only with `fly deploy`: the runner, and the Builder worker folder. */
export function needsFly(pr: MergedPr) {
  if (pr.repo === "appnomics-runner") return true;
  return pr.repo === "appnomics-builder" && (pr.files ?? []).some((f) => f.startsWith("worker/"));
}

/** "Merged, not deployed": Fly changes merged after the latest Fly release. Vercel projects deploy on merge. */
export function mergedNotDeployed(prs: MergedPr[], fly: FlyRelease[]): string[] {
  const last = fly.map((r) => r.at).sort().at(-1) ?? "";
  return prs.filter((p) => needsFly(p) && p.mergedAt > last).map((p) => `${p.repo} #${p.number} ${p.title}`);
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/**
 * Entries in a vault note dated inside the window. Entries are top-level list items that start with a date:
 * "- 11 Dec: ..." or "- 7 to 9 Dec: ..." (the last day counts). Returns the first line of each, without the bullet.
 */
export function datedEntries(markdown: string, w: Window): string[] {
  const year = Number(w.end.slice(0, 4));
  const out: string[] = [];
  for (const line of markdown.split("\n")) {
    const m = /^- (?:\d{1,2} to )?(\d{1,2}) ([A-Za-z]{3})[a-z]*:\s*(.*)$/.exec(line);
    if (!m) continue;
    const mon = MONTHS.indexOf(m[2].toLowerCase());
    if (mon < 0) continue;
    // A December week that started in late November, or a January week, keeps the right year.
    let y = year;
    if (mon === 11 && w.end.slice(5, 7) === "01") y = year - 1;
    const iso = `${y}-${String(mon + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
    if (iso >= w.start && iso <= w.end) out.push(`${m[1]} ${m[2]}: ${m[3]}`.trim());
  }
  return out;
}

/** New top-level parking lot items from a `git log -p` of PARKING_LOT.md: added lines "- **Title.**". */
export function parkingLotAdditions(diff: string): string[] {
  const seen = new Set<string>();
  for (const line of diff.split("\n")) {
    const m = /^\+- \*\*(.+?)\*\*/.exec(line);
    if (m) seen.add(m[1].replace(/[.:]$/, ""));
  }
  return [...seen];
}

/** Next steps in the pipeline that are due by the end of next week. */
export function pipelineDue(rows: { name: string; nextStep: string; nextDate: string | null; stage: string }[], w: Window): PipelineDue[] {
  const horizon = new Date(`${w.end}T12:00:00`);
  horizon.setDate(horizon.getDate() + 7);
  const h = horizon.toISOString().slice(0, 10);
  return rows
    .filter((r) => r.nextDate && r.nextDate <= h && !["Won", "Lost"].includes(r.stage) && r.nextStep)
    .sort((a, b) => (a.nextDate ?? "").localeCompare(b.nextDate ?? ""))
    .map((r) => ({ name: r.name, nextStep: r.nextStep, nextDate: r.nextDate! }));
}

export type PipelineSeed = { name: string; org?: string; via?: string; stage?: string; nextStep?: string; notes?: string };

/**
 * Reads a pipeline seed file: a JSON list of people. The file stays on RP's Mac, never in git (contacts are private).
 * Rows without a name are dropped and an unknown stage becomes Approached.
 */
export function parsePipelineSeed(json: string): PipelineSeed[] {
  const list = JSON.parse(json) as unknown;
  if (!Array.isArray(list)) throw new Error("The seed file must be a JSON list.");
  return list
    .filter((r): r is PipelineSeed => !!r && typeof r === "object" && typeof (r as PipelineSeed).name === "string" && !!(r as PipelineSeed).name.trim())
    .map((r) => ({
      name: r.name.trim(),
      org: r.org ?? "",
      via: r.via ?? "",
      stage: (PIPELINE_STAGES as readonly string[]).includes(r.stage ?? "") ? r.stage : "Approached",
      nextStep: r.nextStep ?? "",
      notes: r.notes ?? "",
    }));
}
