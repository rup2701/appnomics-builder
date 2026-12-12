import assert from "node:assert/strict";
import { dueState, groupBuilt, sortPipeline, splitDated, stageCounts } from "../src/lib/founders/present";

let failed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  try { await fn(); console.log(`PASS ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}\n  ${e instanceof Error ? e.message : e}`); }
}

const pr = (repo: string, number: number, mergedAt: string) => ({ repo, number, title: `#${number}`, url: "", mergedAt });

await test("merged work is grouped by repo, busiest first, newest first inside", () => {
  const g = groupBuilt([pr("appnomics-runner", 1, "2026-12-01"), pr("appnomics-builder", 2, "2026-12-02"), pr("appnomics-builder", 3, "2026-12-05"), pr("other", 4, "2026-12-03")]);
  assert.deepEqual(g.map((x) => [x.name, x.prs.map((p) => p.number)]), [["Builder", [3, 2]], ["other", [4]], ["Runner", [1]]]);
});

await test("the pipeline sorts in the order a deal moves, with On hold and Lost last", () => {
  const rows = [
    { name: "a", stage: "On hold", nextDate: null },
    { name: "b", stage: "Talking", nextDate: "2026-12-20" },
    { name: "c", stage: "Approached", nextDate: null },
    { name: "d", stage: "Talking", nextDate: "2026-12-12" },
    { name: "e", stage: "Lost", nextDate: null },
    { name: "f", stage: "Won", nextDate: null },
  ];
  assert.deepEqual(sortPipeline(rows).map((r) => r.name), ["c", "d", "b", "f", "a", "e"]);
});

await test("next steps are overdue, due soon, or not flagged", () => {
  const today = "2026-12-12";
  assert.equal(dueState({ stage: "Talking", nextDate: "2026-12-11" }, today), "overdue");
  assert.equal(dueState({ stage: "Talking", nextDate: "2026-12-12" }, today), "soon");
  assert.equal(dueState({ stage: "Talking", nextDate: "2026-12-19" }, today), "soon");
  assert.equal(dueState({ stage: "Talking", nextDate: "2026-12-20" }, today), null);
  assert.equal(dueState({ stage: "Won", nextDate: "2026-12-01" }, today), null);
  assert.equal(dueState({ stage: "Talking", nextDate: null }, today), null);
});

await test("stage counts follow stage order and skip empty stages", () => {
  assert.deepEqual(stageCounts([{ stage: "Talking" }, { stage: "Approached" }, { stage: "Approached" }]), [{ stage: "Approached", n: 2 }, { stage: "Talking", n: 1 }]);
});

await test("a dated note splits into its date and its words", () => {
  assert.deepEqual(splitDated("11 Dec: Figma Make is dropped"), { date: "11 Dec", text: "Figma Make is dropped" });
  assert.deepEqual(splitDated("No date here"), { date: null, text: "No date here" });
  assert.deepEqual(splitDated("9 Dec: See [[Droids and GigStudio]] and [[Business apps blueprint|the blueprint]]."), { date: "9 Dec", text: "See Droids and GigStudio and the blueprint." });
});

if (failed) { console.log(`${failed} failed`); process.exit(1); }
