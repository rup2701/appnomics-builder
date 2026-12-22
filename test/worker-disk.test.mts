import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, rm, utimes, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { assertDiskRoom, emailDiskProblem, foldersInUse, freeBytes, isNoSpace, LOW_DISK_MESSAGE, LowDiskError, minFreeBytes, pruneOnStart, pruneRuns } from "../worker/disk";

/** Room on the worker's disk: the check before a job, the clearing of build folders no site uses, and the email to the team. */
let failed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  try { await fn(); console.log("PASS", name); } catch (e) { failed++; console.log("FAIL", name, e); }
}
const GB = 1024 ** 3;

await test("a job needs 3 GB free by default, or WORKER_MIN_FREE_GB", () => {
  assert.equal(minFreeBytes({}), 3 * GB);
  assert.equal(minFreeBytes({ WORKER_MIN_FREE_GB: "5" }), 5 * GB);
  assert.equal(minFreeBytes({ WORKER_MIN_FREE_GB: "nonsense" }), 3 * GB);
});

await test("short on room stops the job with a kind message for the owner; a disk that cannot be read does not block", async () => {
  await assert.rejects(assertDiskRoom("/x", {}, async () => 1.25 * GB), (e: unknown) => e instanceof LowDiskError && e.freeGb === 1.3 && e.message === LOW_DISK_MESSAGE);
  await assertDiskRoom("/x", {}, async () => 10 * GB);
  await assertDiskRoom("/x", {}, async () => null);
  assert.doesNotMatch(LOW_DISK_MESSAGE, /disk|GB|ENOSPC/, "no technical words for the owner");
  assert.ok((await freeBytes(os.tmpdir()))! > 0, "free space is read from the real disk");
});

await test("a full disk is recognized from Node errors and from a child process's output", () => {
  assert.ok(isNoSpace(Object.assign(new Error("write failed"), { code: "ENOSPC" })));
  assert.ok(isNoSpace(new Error("npm ERR! nospc ENOSPC: no space left on device, write")));
  assert.ok(isNoSpace("cp: error writing 'x': No space left on device"));
  assert.ok(isNoSpace(new LowDiskError(1)));
  assert.ok(!isNoSpace(new Error("The preview build did not pass its checks.")));
  assert.ok(!isNoSpace(undefined));
});

await test("only folders no site uses, older than a day, with plain names, are removed", async () => {
  const runs = await mkdtemp(path.join(os.tmpdir(), "runs-"));
  try {
    const day = 24 * 60 * 60 * 1000, now = Date.now();
    const make = async (name: string, ageMs: number) => {
      const dir = path.join(runs, name);
      await mkdir(path.join(dir, "app"), { recursive: true });
      await writeFile(path.join(dir, "app", "index.html"), "x");
      const t = new Date(now - ageMs);
      await utimes(dir, t, t);
    };
    await make("20261101-old-unused", 30 * day);
    await make("20261102-live-site", 30 * day);
    await make("20261220-building-now", 60 * 1000);
    await make("preview-abc", 3 * day);
    await make("odd name", 30 * day);
    await writeFile(path.join(runs, "notes.txt"), "a file, not a folder");
    const removed = await pruneRuns(runs, new Set(["20261102-live-site"]), { now });
    assert.deepEqual(removed.sort(), ["20261101-old-unused", "preview-abc"]);
    assert.deepEqual((await readdir(runs)).sort(), ["20261102-live-site", "20261220-building-now", "notes.txt", "odd name"]);
    assert.deepEqual(await pruneRuns(path.join(runs, "missing"), new Set()), [], "a missing folder is not an error");
  } finally {
    await rm(runs, { recursive: true, force: true });
  }
});

await test("the folders in use are the saved builds of every project, by folder name, archived ones included", async () => {
  let sql = "";
  const db = { query: async (q: string) => { sql = q; return { rows: [{ dir: "/app/runner/runs/20261102-live-site" }, { dir: "/data/runs/20261103-other" }] }; } };
  assert.deepEqual([...(await foldersInUse(db))].sort(), ["20261102-live-site", "20261103-other"]);
  assert.doesNotMatch(sql, /archived_at/, "archived projects can be restored, so their folders are kept");
});

await test("clearing runs only when WORKER_PRUNE_RUNS=1 and never throws", async () => {
  let asked = false;
  const db = { query: async () => { asked = true; return { rows: [] }; } };
  assert.deepEqual(await pruneOnStart(db, { RUNNER_DIR: "/somewhere" }), []);
  assert.equal(asked, false, "off by default: a local runs folder holds hand-made builds no site points to");
  const broken = { query: async () => { throw new Error("database down"); } };
  assert.deepEqual(await pruneOnStart(broken, { WORKER_PRUNE_RUNS: "1", RUNNER_DIR: os.tmpdir() }), []);
});

await test("the team gets the real cause by email, with the project and how to check; no admin address, no email", async () => {
  const sent: { to: string; subject: string; text: string }[] = [];
  const send = async (_env: unknown, to: string, m: { subject: string; text: string }) => { sent.push({ to, ...m }); return { ok: true }; };
  const job = { id: "j1", project_id: "p1", type: "site_change" };
  assert.equal(await emailDiskProblem({}, job, "Only 1.2 GB was free.", send as never), false);
  assert.equal(sent.length, 0);
  assert.equal(await emailDiskProblem({ ADMIN_NOTIFY_EMAIL: "team@example.com", APP_URL: "https://b.example" }, job, "Only 1.2 GB was free.", send as never), true);
  assert.equal(sent[0].to, "team@example.com");
  assert.match(sent[0].subject, /short on disk space/);
  assert.match(sent[0].text, /Only 1\.2 GB was free\./);
  assert.match(sent[0].text, /https:\/\/b\.example\/projects\/p1/);
  assert.match(sent[0].text, /df -h \/data/);
});

if (failed) { console.log(`${failed} failed`); process.exit(1); }
