/**
 * The worker on Fly sleeps when it has had no work for a while (worker/index.ts, WORKER_IDLE_STOP_MIN), so it costs money only
 * while it builds or changes a site. Whoever queues a job wakes it here, through the Fly Machines API: every stopped machine of
 * the worker app is started. Best effort and quick: a failure is only logged, the job stays queued, and the workspace's polling
 * tries again (wakeIfWaiting). Needs FLY_API_TOKEN (a deploy token for the worker app) on Vercel; without it nothing is done,
 * as on a worker that never sleeps.
 */

type Fetch = typeof fetch;
export type WakeResult = "started" | "awake" | "skipped" | "failed";

const API = "https://api.machines.dev/v1";

export async function wakeWorker(env: NodeJS.ProcessEnv = process.env, fetcher: Fetch = fetch): Promise<WakeResult> {
  const token = env.FLY_API_TOKEN;
  if (!token) return "skipped";
  const app = env.FLY_WORKER_APP || "appnomics-worker";
  // `fly tokens create deploy` prints "FlyV1 fm2_...": that whole string is the header value. An older token gets "Bearer ".
  const auth = token.trim();
  const headers = { Authorization: auth.startsWith("FlyV1 ") ? auth : `Bearer ${auth}`, "Content-Type": "application/json" };
  const signal = () => AbortSignal.timeout(4000);
  try {
    const r = await fetcher(`${API}/apps/${encodeURIComponent(app)}/machines`, { headers, signal: signal() });
    if (!r.ok) throw new Error(`listing machines answered ${r.status}`);
    const machines = (await r.json()) as { id: string; state: string }[];
    const asleep = machines.filter((m) => m.state === "stopped" || m.state === "suspended");
    if (!asleep.length) return "awake";
    for (const m of asleep) {
      const s = await fetcher(`${API}/apps/${encodeURIComponent(app)}/machines/${encodeURIComponent(m.id)}/start`, { method: "POST", headers, signal: signal() });
      if (!s.ok) throw new Error(`starting ${m.id} answered ${s.status}`);
    }
    return "started";
  } catch (e) {
    // Never the token: only what failed.
    console.warn(`[wake] could not wake the worker: ${e instanceof Error ? e.message : "unknown error"}`);
    return "failed";
  }
}

/**
 * A job queued a while ago and still waiting means the worker was falling asleep as it was queued (or a wake failed): wake it
 * again. Called from the route the workspace polls every second while work runs, so at most once every WAKE_AGAIN_MS a project.
 */
const lastTry = new Map<string, number>();
export const WAIT_BEFORE_WAKE_MS = 15_000;
export const WAKE_AGAIN_MS = 20_000;
export function shouldWakeAgain(projectId: string, queuedAt: Date | null, now = Date.now()): boolean {
  if (!queuedAt || now - queuedAt.getTime() < WAIT_BEFORE_WAKE_MS) return false;
  const last = lastTry.get(projectId) ?? 0;
  if (now - last < WAKE_AGAIN_MS) return false;
  lastTry.set(projectId, now);
  return true;
}
