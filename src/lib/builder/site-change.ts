import type { Msg, WorkspaceState } from "@/lib/workspace/types";

export type ChangeMsg = Extract<Msg, { kind: "site_change" }>;

/** How many changes a site may have in beta (SITE_CHANGE_LIMIT; 0 means no cap). Failed and cancelled ones do not count. */
export function changeLimit(env: NodeJS.ProcessEnv = process.env): number {
  const n = Number(env.SITE_CHANGE_LIMIT ?? 5);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 5;
}

/** Clean what the owner typed. It is passed to the runner as one argument, never through a shell, but a leading dash would read as a flag. */
export function cleanInstruction(raw: string, max = 2000): string {
  // Line breaks stay, so a numbered list or a few paragraphs keep their shape. Spaces and tabs collapse.
  return (
    raw
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
      .replace(/\r\n?/g, "\n")
      .replace(/[ \t]+/g, " ")
      .split("\n")
      .map((l) => l.trim())
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
      .replace(/^-+\s*/, "")
      .slice(0, max)
  );
}

/** Requests longer than this also reach the agent word for word, because a rewrite loses detail. */
export const LONG_REQUEST = 300;

export const MIN_INSTRUCTION = 5;

/** A site can take changes once it is live, the folder is on the worker, and nothing else is running. */
export function siteIsLive(s: WorkspaceState): boolean {
  const b = s.site?.build;
  return Boolean(b?.url && b.finishedAt && b.runDir && !b.failedStage && s.phase !== "build" && s.phase !== "verify");
}

export function changeMsgs(s: WorkspaceState): ChangeMsg[] {
  return s.msgs.filter((m): m is ChangeMsg => m.kind === "site_change");
}

/** The worker is busy with this change. */
export const isOpen = (m: ChangeMsg) => m.status === "queued" || m.status === "working" || m.status === "publishing";

/** The change is being made or revised, so the code is changing and the owner has to wait. A change that is publishing (checks and deploy) does not hold the owner back. */
export const isMaking = (m: ChangeMsg) => m.status === "queued" || m.status === "working";

/**
 * The worker changes change messages (status, phase, summary) while a request is being handled. When the request saves, a change message it did
 * not touch (same as when the request started) takes the worker's latest version, so an old status is never put back. The rest comes from `wanted`.
 */
export function mergeWorkerUpdates(wanted: WorkspaceState, started: WorkspaceState, current: WorkspaceState | undefined): WorkspaceState {
  if (!current) return wanted;
  const startedAs = new Map(started.msgs.map((m) => [m.id, JSON.stringify(m)]));
  const latest = new Map(current.msgs.map((m) => [m.id, m]));
  return { ...wanted, msgs: wanted.msgs.map((m) => (m.kind === "site_change" && startedAs.get(m.id) === JSON.stringify(m) && latest.has(m.id) ? latest.get(m.id)! : m)) };
}

/** The change is made and waiting for the owner: approve, cancel, or type what to change in the chat. */
export const needsAnswer = (m: ChangeMsg) => m.status === "review";

/**
 * A message shaped like a question ("why is this section bigger?", "what font is the heading"), told apart by code. While a
 * preview waits, a question goes to Scout to answer and the preview keeps waiting; anything else adjusts the change.
 * "Can you make it bigger?" is a question in shape: Scout answers, and offers to add it to the change.
 */
export function isQuestion(text: string): boolean {
  const t = text.trim().toLowerCase();
  if (/\?\s*$/.test(t) || /^(why|what|how|which|where|when|who)\b/.test(t)) return true;
  // "Do not change the footer" is an instruction; "does the footer have a line" is a question: the word after tells them apart.
  return /^(is|are|does|do|did|can|could|would|will|should)\s+(you|we|i|it|they|this|that|these|those|the|our|my|there|its|his|her|their)\b/.test(t);
}

export const MAX_REVISIONS = 5;

/** The plan, requested revisions and agent reports remain separate: a request is not proof it was implemented. */
export function changeHistory(m: ChangeMsg): string {
  const plan = m.title ? `${m.title}: ${(m.changes ?? []).join("; ")}` : m.instruction;
  const revisions = (m.adjustments ?? []).map((text, i) => `Revision ${i + 1} requested: ${text}`);
  const executions = (m.executions ?? []).map((e) => [
    ...(e.request && !m.adjustments?.[e.revision - 1] ? [`Revision ${e.revision} requested: ${e.request}`] : []),
    `Agent report for ${e.stage === "repair" ? "publish repair" : e.revision ? `revision ${e.revision}` : "original change"}: ${e.report || "No report was recorded."}`,
  ].join("\n"));
  return [
    `Original plan: ${plan}`,
    ...(m.title ? [`Original instruction: ${m.instruction}`] : []),
    ...revisions,
    ...executions,
    ...((m.earlierSummary ?? (!m.executions?.length ? m.summary : undefined)) ? [`Earlier card summary (may describe a request rather than the result): ${m.earlierSummary ?? m.summary}`] : []),
  ].join("\n");
}

/** What has already been made live through the chat, newest last, for Scout to compare a new request with. Undone and removed changes are not in it. */
export function appliedChanges(s: WorkspaceState, max = 10): string[] {
  return changeMsgs(s)
    .filter((m) => m.status === "done")
    .slice(-max)
    .map(changeHistory);
}

/** Recent follow-up conversation after the latest change card, without including the earlier interview. */
export function changeConversation(s: WorkspaceState, max = 6): string[] {
  const lastChange = s.msgs.findLastIndex((m) => m.kind === "site_change");
  if (lastChange < 0) return [];
  return s.msgs.slice(lastChange + 1)
    .filter((m) => m.kind === "user" || m.kind === "bot")
    .slice(-max)
    .map((m) => `${m.kind === "user" ? "Owner" : "Scout"}: ${"text" in m ? m.text : ""}`);
}

export function changesUsed(s: WorkspaceState): number {
  return changeMsgs(s).filter((m) => m.status === "queued" || m.status === "working" || m.status === "review" || m.status === "publishing" || m.status === "done").length;
}
