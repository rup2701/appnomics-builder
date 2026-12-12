import { PIPELINE_STAGES, type MergedPr } from "./week";

/**
 * How /founders arranges what it shows (src/app/founders/view.tsx). Pure, so it is tested without a database.
 */

export const REPO_NAMES: Record<string, string> = {
  "appnomics-builder": "Builder",
  "appnomics-runner": "Runner",
  "appnomics-landing": "Landing",
  "joyride-mobile": "Joyride",
  "daily12mins-mobile": "Daily12Mins",
};
export const repoName = (r: string) => REPO_NAMES[r] ?? r;

/** Merged pull requests by repo, the busiest repo first, newest first inside each. */
export function groupBuilt(built: MergedPr[]): { repo: string; name: string; prs: MergedPr[] }[] {
  const by = new Map<string, MergedPr[]>();
  for (const p of built) by.set(p.repo, [...(by.get(p.repo) ?? []), p]);
  return [...by.entries()]
    .map(([repo, prs]) => ({ repo, name: repoName(repo), prs: [...prs].sort((a, b) => b.mergedAt.localeCompare(a.mergedAt) || b.number - a.number) }))
    .sort((a, b) => b.prs.length - a.prs.length || a.name.localeCompare(b.name));
}

type Row = { name: string; stage: string; nextDate: string | null };
const stageIndex = (s: string) => {
  const i = (PIPELINE_STAGES as readonly string[]).indexOf(s);
  return i < 0 ? PIPELINE_STAGES.length : i;
};

/** Active stages first in the order a deal moves (Talking before Proposal before Won), On hold and Lost last; then by next date. */
export function sortPipeline<T extends Row>(rows: T[]): T[] {
  const weight = (s: string) => (s === "On hold" ? 100 : s === "Lost" ? 101 : s === "Won" ? 50 : stageIndex(s));
  return [...rows].sort((a, b) => weight(a.stage) - weight(b.stage) || (a.nextDate ?? "9999").localeCompare(b.nextDate ?? "9999") || a.name.localeCompare(b.name));
}

/** A next step is overdue before today, due within a week, otherwise not flagged. Won and Lost rows are never flagged. */
export function dueState(r: { stage: string; nextDate: string | null; nextStep?: string }, today: string): "overdue" | "soon" | null {
  if (!r.nextDate || ["Won", "Lost"].includes(r.stage)) return null;
  if (r.nextDate < today) return "overdue";
  const soon = new Date(`${today}T12:00:00Z`);
  soon.setUTCDate(soon.getUTCDate() + 7);
  return r.nextDate <= soon.toISOString().slice(0, 10) ? "soon" : null;
}

/** Counts per stage in stage order, leaving out stages with nobody. */
export function stageCounts(rows: { stage: string }[]): { stage: string; n: number }[] {
  return PIPELINE_STAGES.map((stage) => ({ stage, n: rows.filter((r) => r.stage === stage).length })).filter((x) => x.n > 0);
}

/** "11 Dec: Figma Make is dropped..." → the date and the words, so the date can be shown apart; vault links lose their brackets. */
export function splitDated(line: string): { date: string | null; text: string } {
  // Vault links ([[Note]] or [[Note|label]]) read as plain words here.
  const plain = (t: string) => t.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, a, b) => b ?? a);
  const m = line.match(/^(\d{1,2} [A-Z][a-z]{2})(?: \d{4})?:\s*(.*)$/s);
  return m ? { date: m[1], text: plain(m[2]) } : { date: null, text: plain(line) };
}
