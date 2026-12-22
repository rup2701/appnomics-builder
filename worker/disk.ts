import { readdir, rm, stat, statfs } from "node:fs/promises";
import path from "node:path";
import { projectLink, sendEmail } from "../src/lib/notify";

/**
 * Room on the worker's disk. Every build leaves a folder of about 1 GB in the runner's runs folder (/data/runs on Fly), and when
 * the disk filled up during the RedRuby work it showed up only as "preview not available". So a job that writes there checks
 * for room first and says plainly what is wrong, and the worker clears out build folders no site uses any more.
 */

type Env = Record<string, string | undefined>;
type Db = { query: (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> };

/** The job types that write into the runs folder. */
export const DISK_JOBS = new Set(["site_build", "site_change", "site_publish", "site_admin", "idea_preview"]);

/** Free space a job needs before it starts: WORKER_MIN_FREE_GB, 3 GB by default (a build needs about 1 GB). */
export const minFreeBytes = (env: Env = process.env) => (Number(env.WORKER_MIN_FREE_GB) > 0 ? Number(env.WORKER_MIN_FREE_GB) : 3) * 1024 ** 3;

/** Bytes free for this process on the disk that holds dir, or null when it cannot be read. */
export async function freeBytes(dir: string): Promise<number | null> {
  try {
    const s = await statfs(dir);
    return Number(s.bavail) * Number(s.bsize);
  } catch {
    return null;
  }
}

/** What the owner is told. Kind and plain; the detail goes to the team by email. */
export const LOW_DISK_MESSAGE = "The builder is short on space right now, so I couldn't start this. Nothing was lost, and the team has been told. Please try again a little later.";

export class LowDiskError extends Error {
  constructor(readonly freeGb: number) {
    super(LOW_DISK_MESSAGE);
    this.name = "LowDiskError";
  }
}

/** True for an error that says the disk is full, from Node itself or in a child process's output. */
export function isNoSpace(e: unknown): boolean {
  if (e instanceof LowDiskError) return true;
  const code = (e as { code?: unknown } | null)?.code;
  const text = e instanceof Error ? e.message : typeof e === "string" ? e : "";
  return code === "ENOSPC" || /ENOSPC|no space left on device/i.test(text);
}

const gb = (bytes: number) => Math.round((bytes / 1024 ** 3) * 10) / 10;

/** Throws LowDiskError when the disk holding dir has less than the minimum free. A disk that cannot be read is not blocked. */
export async function assertDiskRoom(dir: string, env: Env = process.env, free: (dir: string) => Promise<number | null> = freeBytes): Promise<void> {
  const bytes = await free(dir);
  if (bytes !== null && bytes < minFreeBytes(env)) throw new LowDiskError(gb(bytes));
}

/** Emails the person who runs the builder (ADMIN_NOTIFY_EMAIL) the real cause. Never throws. */
export async function emailDiskProblem(env: Env, job: { id: string; project_id: string; type: string }, detail: string, send: typeof sendEmail = sendEmail): Promise<boolean> {
  const to = env.ADMIN_NOTIFY_EMAIL?.trim();
  if (!to) return false;
  const link = projectLink(env, job.project_id);
  const text = `The worker is short on disk space. ${detail}\n\nJob: ${job.type} ${job.id}\nProject: ${link}\n\nCheck with: fly ssh console -C "df -h /data"\nOld build folders are cleared when the worker starts (WORKER_PRUNE_RUNS=1). If most of the space is sites still in use, extend the volume.`;
  const r = await send(env, to, { subject: "Builder: the worker is short on disk space", text, html: text.split("\n").map((l) => `<p>${l.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</p>`).join("") }).catch(() => ({ ok: false }));
  return r.ok;
}

/** The build folders sites still use: the folder name of every project's saved build, archived projects included (they can be restored). */
export async function foldersInUse(db: Db): Promise<Set<string>> {
  const { rows } = await db.query(`SELECT DISTINCT state->'site'->'build'->>'runDir' AS dir FROM projects WHERE state->'site'->'build'->>'runDir' IS NOT NULL`);
  return new Set(rows.map((r) => path.basename(String(r.dir))));
}

/**
 * Deletes build folders in runsDir that no site uses and that have not changed for a day (so a build that is running, whose
 * folder no site points to yet, is never touched). Only plain folder names are considered. Returns the names deleted.
 */
export async function pruneRuns(runsDir: string, inUse: Set<string>, opts: { now?: number; minAgeMs?: number; remove?: (dir: string) => Promise<void> } = {}): Promise<string[]> {
  const now = opts.now ?? Date.now();
  const minAge = opts.minAgeMs ?? 24 * 60 * 60 * 1000;
  const remove = opts.remove ?? ((dir: string) => rm(dir, { recursive: true, force: true }));
  const removed: string[] = [];
  let entries: import("node:fs").Dirent[];
  try {
    entries = await readdir(runsDir, { withFileTypes: true });
  } catch {
    return removed;
  }
  for (const e of entries) {
    if (!e.isDirectory() || !/^[A-Za-z0-9_-]+$/.test(e.name) || inUse.has(e.name)) continue;
    const dir = path.join(runsDir, e.name);
    try {
      if (now - (await stat(dir)).mtimeMs < minAge) continue;
      await remove(dir);
      removed.push(e.name);
    } catch (err) {
      console.warn(`worker: could not remove old build folder ${e.name}: ${err instanceof Error ? err.message : err}`);
    }
  }
  return removed;
}

/** At start, when WORKER_PRUNE_RUNS=1 (set on Fly only: a local runs folder holds hand-made builds no site points to). Never throws. */
export async function pruneOnStart(db: Db, env: Env = process.env): Promise<string[]> {
  if (env.WORKER_PRUNE_RUNS !== "1" || !env.RUNNER_DIR) return [];
  try {
    const runsDir = path.join(env.RUNNER_DIR, "runs");
    const before = await freeBytes(runsDir);
    const removed = await pruneRuns(runsDir, await foldersInUse(db));
    const after = await freeBytes(runsDir);
    console.log(`worker: removed ${removed.length} old build folder${removed.length === 1 ? "" : "s"}${before !== null && after !== null ? `, ${gb(after - before)} GB freed, ${gb(after)} GB free` : ""}`);
    return removed;
  } catch (e) {
    console.warn(`worker: clearing old build folders failed: ${e instanceof Error ? e.message : e}`);
    return [];
  }
}
