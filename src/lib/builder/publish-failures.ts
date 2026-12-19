import type { PublishFailure, WorkspaceState } from "@/lib/workspace/types";
import { changeHistory, changeMsgs, type ChangeMsg } from "./site-change";

/**
 * When an approved change does not go live. Each failure is kept on the change, so a retry does not wipe it, Scout can answer
 * "are my changes going through?" truthfully, and the same check failing twice stops the owner from approving into the same wall.
 */

const MAX_KEPT = 10;

/** The same output gives the same key (spacing aside). Not a secret, only a short way to compare two failures. */
export function failureKey(detail: string): string {
  let h = 5381;
  for (const c of detail.replace(/\s+/g, " ").trim()) h = ((h * 33) ^ c.codePointAt(0)!) >>> 0;
  return h.toString(36);
}

/** A check that runs as part of the deploy (the company check) says so in its last line; anything else there is a system problem. */
export const deployFailureKind = (detail: string): PublishFailure["kind"] => (/check failed, so nothing was deployed/i.test(detail) ? "check" : "system");

/** The change with one more failure, and whether the same check has now stopped it twice in a row. */
export function addFailure(before: PublishFailure[] | undefined, f: PublishFailure): { publishFailures: PublishFailure[]; needsUs: boolean } {
  const last = before?.at(-1);
  return {
    publishFailures: [...(before ?? []), f].slice(-MAX_KEPT),
    needsUs: f.kind === "check" && last?.kind === "check" && last.key === f.key,
  };
}

/** What the card says when the owner cannot fix it by trying again. */
export const needsUsNote = (canEmail: boolean) =>
  `This one needs us. Your live site is unchanged, and we’ll ${canEmail ? "email you" : "tell you here"} when it’s sorted.`;

/** Changes the owner approved that are still not live, newest first: for the founders page. */
export function stuckChanges(s: WorkspaceState): ChangeMsg[] {
  return changeMsgs(s).filter((m) => m.status === "review" && m.publishFailures?.length).reverse();
}

/** The team fixed what stopped this change: the owner can approve it again. */
export function freeChange(s: WorkspaceState, msgId: number): WorkspaceState {
  return {
    ...s,
    msgs: s.msgs.map((m) =>
      m.id === msgId && m.kind === "site_change" && m.status === "review" && m.needsUs
        ? { ...m, needsUs: undefined, publishFailures: undefined, note: "We fixed what stopped this change. You can approve it again." }
        : m,
    ),
  };
}

const times = (n: number) => (n === 1 ? "once" : n === 2 ? "twice" : `${n} times`);

/** Where each recent change that is not live stands, in plain words for Scout, newest last. Live changes are listed apart (appliedChanges). */
export function notLiveChanges(s: WorkspaceState, max = 8): string[] {
  const where = (m: ChangeMsg): string | null => {
    const n = m.publishFailures?.length ?? 0;
    const by = m.publishFailures?.at(-1)?.kind === "check" ? "one of our checks stopped it" : "something went wrong on our side";
    const tried = n ? `it was approved but did not publish (tried ${times(n)}; ${by})` : "";
    switch (m.status) {
      case "proposed": return "waiting for the owner to press Make this change";
      case "queued":
      case "working": return "being made now";
      case "publishing": return `approved, being checked and published now${n ? `; before this, it did not publish (tried ${times(n)})` : ""}`;
      case "review":
        if (m.needsUs) return `NOT LIVE: ${tried}. Trying again will not help; our team has to fix it and will tell the owner`;
        return n ? `NOT LIVE: ${tried}. The owner can approve it again on its card` : "made, with a preview waiting for the owner to approve";
      case "failed": return `NOT LIVE: it failed. ${m.error ?? ""}`.trim();
      case "removed": return n ? `taken back by the owner after ${tried}` : null;
      default: return null;
    }
  };
  return changeMsgs(s)
    .map((m) => ({ m, w: where(m) }))
    .filter((x): x is { m: ChangeMsg; w: string } => Boolean(x.w))
    .slice(-max)
    .map(({ m, w }) => `${(m.title ?? m.instruction).slice(0, 160)}: ${w}\n${changeHistory(m)}`);
}
