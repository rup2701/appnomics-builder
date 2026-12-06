import assert from "node:assert/strict";
import { wakeWorker, shouldWakeAgain, WAIT_BEFORE_WAKE_MS, WAKE_AGAIN_MS } from "../src/lib/wake-worker";
import { idleStopMs } from "../worker/idle";

let failed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  try { await fn(); console.log("PASS", name); } catch (e) { failed++; console.log("FAIL", name, e); }
}
type Call = { url: string; method: string; auth: string };
const fly = (machines: { id: string; state: string }[], startStatus = 200) => {
  const calls: Call[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    calls.push({ url, method: init?.method ?? "GET", auth: String((init?.headers as Record<string, string>)?.Authorization ?? "") });
    if (url.endsWith("/machines")) return new Response(JSON.stringify(machines), { status: 200 });
    return new Response("{}", { status: startStatus });
  }) as typeof fetch;
  return { f, calls };
};
const env = { FLY_API_TOKEN: "tok", FLY_WORKER_APP: "appnomics-worker" } as NodeJS.ProcessEnv;

await test("no token: nothing is called, as on a worker that never sleeps", async () => {
  const { f, calls } = fly([{ id: "m1", state: "stopped" }]);
  assert.equal(await wakeWorker({} as NodeJS.ProcessEnv, f), "skipped");
  assert.equal(calls.length, 0);
});
await test("a stopped worker is started; one already running is left alone", async () => {
  const a = fly([{ id: "m1", state: "stopped" }]);
  assert.equal(await wakeWorker(env, a.f), "started");
  assert.deepEqual(a.calls.map((c) => `${c.method} ${c.url.replace("https://api.machines.dev/v1", "")}`), ["GET /apps/appnomics-worker/machines", "POST /apps/appnomics-worker/machines/m1/start"]);
  assert.ok(a.calls.every((c) => c.auth === "Bearer tok"));
  const b = fly([{ id: "m1", state: "started" }]);
  assert.equal(await wakeWorker(env, b.f), "awake");
  assert.equal(b.calls.length, 1);
});
await test("a FlyV1 deploy token is sent as it is; an older token gets Bearer", async () => {
  const a = fly([{ id: "m1", state: "started" }]);
  await wakeWorker({ FLY_API_TOKEN: "FlyV1 fm2_abc" } as NodeJS.ProcessEnv, a.f);
  assert.equal(a.calls[0].auth, "FlyV1 fm2_abc");
});
await test("a failed start is reported, never thrown, and the job stays queued for the next try", async () => {
  assert.equal(await wakeWorker(env, fly([{ id: "m1", state: "stopped" }], 500).f), "failed");
  assert.equal(await wakeWorker(env, (async () => { throw new Error("network"); }) as typeof fetch), "failed");
});
await test("polling wakes again only for a job waiting a while, and not more often than every 20 seconds", () => {
  const now = 1_000_000_000;
  assert.equal(shouldWakeAgain("p1", null, now), false);
  assert.equal(shouldWakeAgain("p1", new Date(now - 5_000), now), false, "just queued: the queuing route woke it");
  assert.equal(shouldWakeAgain("p1", new Date(now - WAIT_BEFORE_WAKE_MS - 1), now), true);
  assert.equal(shouldWakeAgain("p1", new Date(now - WAIT_BEFORE_WAKE_MS - 1), now + 1000), false);
  assert.equal(shouldWakeAgain("p1", new Date(now - WAIT_BEFORE_WAKE_MS - 1), now + WAKE_AGAIN_MS + 1), true);
});
await test("the worker sleeps only when WORKER_IDLE_STOP_MIN is set", () => {
  assert.equal(idleStopMs({} as NodeJS.ProcessEnv), 0);
  assert.equal(idleStopMs({ WORKER_IDLE_STOP_MIN: "15" } as NodeJS.ProcessEnv), 15 * 60_000);
  assert.equal(idleStopMs({ WORKER_IDLE_STOP_MIN: "nonsense" } as NodeJS.ProcessEnv), 0);
});

if (failed) { console.log(`${failed} failed`); process.exit(1); }
console.log("all passed");
