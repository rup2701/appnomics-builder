// Writes the founders weekly record (APP-57) to the founders database: one row for the week ending Friday.
//
//   npm run founders:week                 the week ending on the last Friday (today, on a Friday)
//   npm run founders:week -- --dry        print the record, write nothing
//   npm run founders:week -- --week 2026-12-11 --linear linear.json
//   npm run founders:week -- --seed people.json   adds people to an empty pipeline first (a local file, never in git)
//
// Sources, each read-only. One that cannot be read is listed under "missing" on the page, never guessed:
// - Linear: LINEAR_API_KEY (a personal key, local .env only), or --linear with a JSON list of issues.
// - Merged pull requests: gh, for each repo in REPOS.
// - Fly releases: fly, for the worker app.
// - Builder numbers and published sites: DATABASE_URL, read only.
// - Parking lot (runner git history), vault Decisions and Timeline.
// Writes with FOUNDERS_DATABASE_URL. Never prints a key or a connection string.
import { execFileSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { Pool } from "pg";
import { asc } from "drizzle-orm";
import { closeFoundersDb, foundersDb, foundersSchema } from "../src/db/founders";
import {
  builtThisWeek,
  parsePipelineSeed,
  datedEntries,
  mergedNotDeployed,
  parkingLotAdditions,
  pipelineDue,
  ticketsOfWeek,
  topPriorities,
  weekWindow,
  type FlyRelease,
  type FoundersWeek,
  type LinearIssue,
  type MergedPr,
  type Numbers,
  type Published,
  type Window,
} from "../src/lib/founders/week";

const OWNER = "rup2701";
const REPOS = ["appnomics-builder", "appnomics-runner", "appnomics-landing", "joyride-mobile", "daily12mins-mobile"];
const FLY_APP = "appnomics-worker";
const RUNNER = resolve("../appnomics-runner");
const VAULT = existsSync(resolve("../appnomics-vault")) ? resolve("../appnomics-vault") : join(homedir(), "appnomics-vault");

const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const dry = args.includes("--dry");
const weekArg = flag("--week");
const w: Window = weekWindow(weekArg ? new Date(`${weekArg}T12:00:00`) : new Date());
const missing: string[] = [];

const run = (cmd: string, a: string[], cwd?: string) => execFileSync(cmd, a, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 32 * 1024 * 1024 });
const short = (e: unknown) => (e instanceof Error ? e.message : String(e)).split("\n")[0].slice(0, 120);

async function linearIssues(): Promise<LinearIssue[]> {
  const file = flag("--linear");
  if (file) return JSON.parse(readFileSync(file, "utf8")) as LinearIssue[];
  const key = process.env.LINEAR_API_KEY;
  if (!key) {
    missing.push("Linear: set LINEAR_API_KEY in the local .env to include tickets and priorities.");
    return [];
  }
  const fields = "identifier title url priority createdAt updatedAt completedAt dueDate state { name type }";
  const query = `query($since: DateTimeOrDuration!) {
    week: issues(first: 250, filter: { updatedAt: { gte: $since } }) { nodes { ${fields} } }
    top: issues(first: 100, filter: { priority: { in: [1, 2] }, state: { type: { nin: ["completed", "canceled"] } } }) { nodes { ${fields} } }
  }`;
  try {
    const res = await fetch("https://api.linear.app/graphql", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: key },
      body: JSON.stringify({ query, variables: { since: `${w.start}T00:00:00Z` } }),
    });
    const json = (await res.json()) as { data?: Record<string, { nodes: Array<Record<string, unknown> & { state: { name: string; type: string } }> }>; errors?: { message: string }[] };
    if (!json.data) throw new Error(json.errors?.[0]?.message ?? `HTTP ${res.status}`);
    const byId = new Map<string, LinearIssue>();
    for (const n of [...json.data.week.nodes, ...json.data.top.nodes]) {
      byId.set(n.identifier as string, { ...(n as unknown as LinearIssue), status: n.state.name, statusType: n.state.type });
    }
    return [...byId.values()];
  } catch (e) {
    missing.push(`Linear: ${short(e)}`);
    return [];
  }
}

function mergedPrs(): MergedPr[] {
  const out: MergedPr[] = [];
  for (const repo of REPOS) {
    try {
      const fields = repo === "appnomics-builder" ? "number,title,url,mergedAt,files" : "number,title,url,mergedAt";
      const raw = run("gh", ["pr", "list", "-R", `${OWNER}/${repo}`, "--state", "merged", "--search", `merged:>=${w.start}`, "--json", fields, "--limit", "100"]);
      for (const p of JSON.parse(raw) as Array<{ number: number; title: string; url: string; mergedAt: string; files?: { path: string }[] }>) {
        out.push({ repo, number: p.number, title: p.title, url: p.url, mergedAt: p.mergedAt, files: p.files?.map((f) => f.path) });
      }
    } catch (e) {
      missing.push(`Pull requests in ${repo}: ${short(e)}`);
    }
  }
  return out;
}

function flyReleases(): FlyRelease[] {
  try {
    const raw = JSON.parse(run("fly", ["releases", "-a", FLY_APP, "--json"])) as Array<Record<string, unknown>>;
    return raw
      .map((r) => ({
        version: Number(r.Version ?? r.version ?? 0),
        at: String(r.CreatedAt ?? r.createdAt ?? r.created_at ?? ""),
        description: String(r.Description ?? r.description ?? r.Reason ?? r.reason ?? ""),
      }))
      .filter((r) => r.at);
  } catch (e) {
    missing.push(`Fly releases: ${short(e)}`);
    return [];
  }
}

async function builderNumbers(): Promise<{ numbers: Numbers | null; published: Published[] }> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    missing.push("Builder numbers: DATABASE_URL is not set.");
    return { numbers: null, published: [] };
  }
  const pool = new Pool({ connectionString: url, max: 1 });
  const inW = (col: string) => `${col} >= $1::date and ${col} < ($2::date + 1)`;
  const p = [w.start, w.end];
  try {
    const one = async (sql: string) => Number((await pool.query(sql, p)).rows[0].n);
    const newOwners = await one(`select count(*) n from users where ${inW("created_at")}`);
    const newProjects = await one(`select count(*) n from projects where not is_sample and ${inW("created_at")}`);
    const publishes = await one(`select count(*) n from jobs where type = 'site_publish' and status = 'done' and ${inW("finished_at")}`);
    const changes = await one(`select count(*) n from jobs where type = 'site_change' and status = 'done' and ${inW("finished_at")}`);
    const builds: Record<string, number> = {};
    for (const r of (await pool.query(`select outcome, count(*) n from build_records where ${inW("created_at")} group by outcome`, p)).rows) builds[r.outcome] = Number(r.n);
    const published = (
      await pool.query(
        `select p.title, p.state #>> '{site,build,url}' as url, b.created_at as at from build_records b join projects p on p.id = b.project_id
         where b.outcome = 'live' and ${inW("b.created_at")} order by b.created_at desc limit 50`,
        p,
      )
    ).rows.map((r) => ({ title: r.title as string, url: (r.url as string) ?? undefined, at: new Date(r.at).toISOString() }));
    return { numbers: { newOwners, newProjects, builds, publishes, changes }, published };
  } catch (e) {
    missing.push(`Builder numbers: ${short(e)}`);
    return { numbers: null, published: [] };
  } finally {
    await pool.end();
  }
}

function musings() {
  let parkingLot: string[] = [];
  try {
    const until = new Date(`${w.end}T12:00:00`);
    until.setDate(until.getDate() + 1);
    parkingLot = parkingLotAdditions(run("git", ["log", `--since=${w.start}`, `--until=${until.toISOString().slice(0, 10)}`, "-p", "--", "PARKING_LOT.md"], RUNNER));
  } catch (e) {
    missing.push(`Parking lot: ${short(e)}`);
  }
  const note = (rel: string) => {
    try {
      return datedEntries(readFileSync(join(VAULT, rel), "utf8"), w);
    } catch {
      missing.push(`Vault ${rel}: not found.`);
      return [];
    }
  };
  return { parkingLot, decisions: note("Decisions/Decisions.md"), timeline: note("Timeline/Timeline.md") };
}

async function main() {
  console.log(`Week ${w.start} to ${w.end}${dry ? " (dry run)" : ""}`);
  const [issues, prs, fly, builder] = [await linearIssues(), mergedPrs(), flyReleases(), await builderNumbers()];
  const built = builtThisWeek(prs, w);

  const db = dry ? null : foundersDb();
  let pipelineRows: { name: string; nextStep: string; nextDate: string | null; stage: string }[] = [];
  if (db) {
    let rows = await db.select().from(foundersSchema.pipeline).orderBy(asc(foundersSchema.pipeline.name));
    const seedFile = flag("--seed");
    if (seedFile && rows.length === 0) {
      const seed = parsePipelineSeed(readFileSync(seedFile, "utf8"));
      if (seed.length) await db.insert(foundersSchema.pipeline).values(seed);
      console.log(`Pipeline was empty: added ${seed.length} people from the seed file.`);
      rows = await db.select().from(foundersSchema.pipeline);
    } else if (seedFile) {
      console.log("Pipeline already has people; the seed file was not used.");
    }
    pipelineRows = rows;
  }

  const record: FoundersWeek = {
    window: w,
    generatedAt: new Date().toISOString(),
    priorities: topPriorities(issues),
    pipelineDue: pipelineDue(pipelineRows, w),
    tickets: ticketsOfWeek(issues, w),
    built,
    shipped: { fly: fly.filter((r) => r.at.slice(0, 10) >= w.start && r.at.slice(0, 10) <= w.end), published: builder.published, notDeployed: mergedNotDeployed(built, fly) },
    numbers: builder.numbers,
    musings: musings(),
    missing,
  };

  if (!db) {
    console.log(JSON.stringify(record, null, 2));
    return;
  }
  await db
    .insert(foundersSchema.weeks)
    .values({ weekEnd: w.end, sections: record })
    .onConflictDoUpdate({ target: foundersSchema.weeks.weekEnd, set: { sections: record, createdAt: new Date() } });
  console.log(
    `Saved the week ending ${w.end}: ${record.priorities.length} priorities, ${built.length} merged, ${record.tickets.closed.length} tickets closed, ${record.musings.decisions.length} decisions.` +
      (missing.length ? `\nNot read this time:\n- ${missing.join("\n- ")}` : ""),
  );
}

main()
  .catch((e) => {
    console.error(short(e));
    process.exitCode = 1;
  })
  .finally(() => closeFoundersDb());
