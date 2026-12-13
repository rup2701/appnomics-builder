/**
 * Pages we sent at appnomics.dev/for/<page> (they live in the landing repo, app/for/<page>). Listed on /founders so the
 * address is one click or copy away. Add a line when a new page goes out. Business names only: people stay in the pipeline.
 */
export const PROPOSAL_ORIGIN = "https://www.appnomics.dev";

export type Proposal = { page: string; who: string; what: string; sent: string };

export const PROPOSALS: Proposal[] = [
  { page: "podiatry", who: "Podiatry practice, Australia", what: "Practice management modules: pick two and two", sent: "2026-12-12" },
  { page: "jasmines", who: "Fresh Jasmines", what: "Plan and quote: two epics, founding customer price", sent: "2026-12-12" },
];

/** Newest first, each with its address and how many answers came from it, and when the last one did. */
export function proposalRows(list: Proposal[], answers: { page: string; createdAt: Date }[]) {
  return [...list]
    .sort((a, b) => b.sent.localeCompare(a.sent) || a.page.localeCompare(b.page))
    .map((p) => {
      const mine = answers.filter((a) => a.page === p.page);
      const last = mine.reduce<Date | null>((m, a) => (!m || a.createdAt > m ? a.createdAt : m), null);
      return { ...p, url: `${PROPOSAL_ORIGIN}/for/${p.page}`, answers: mine.length, lastAnswer: last };
    });
}
