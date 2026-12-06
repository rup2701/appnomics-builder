/**
 * Minutes with no job after which the worker exits, so Fly stops the machine and it costs nothing while idle (fly.toml restarts
 * it only on a failure). The Builder wakes it when it queues a job (src/lib/wake-worker.ts). 0 or unset: never sleep.
 */
export const idleStopMs = (env: NodeJS.ProcessEnv = process.env): number => Math.max(0, Number(env.WORKER_IDLE_STOP_MIN ?? 0) || 0) * 60_000;
