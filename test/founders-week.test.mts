import assert from "node:assert/strict";
import {
  builtThisWeek,
  datedEntries,
  mergedNotDeployed,
  parkingLotAdditions,
  parsePipelineSeed,
  pipelineDue,
  ticketsOfWeek,
  topPriorities,
  weekWindow,
  type LinearIssue,
  type MergedPr,
} from "../src/lib/founders/week";

let failed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  try { await fn(); console.log(`PASS ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}\n  ${e instanceof Error ? e.message : e}`); }
}

const w = { start: "2026-12-05", end: "2026-12-11" };
const issue = (o: Partial<LinearIssue> & { identifier: string }): LinearIssue => ({
  title: o.identifier, url: `https://linear.app/x/${o.identifier}`, priority: 3, status: "Todo", statusType: "unstarted",
  createdAt: "2026-11-01T10:00:00Z", updatedAt: "2026-11-01T10:00:00Z", ...o,
});

await test("the week ends on the Friday on or before today, Saturday to Friday", () => {
  assert.deepEqual(weekWindow(new Date(2026, 11, 11, 17)), w);
  assert.deepEqual(weekWindow(new Date(2026, 11, 13, 9)), w, "a Sunday still reports the week that ended Friday");
  assert.deepEqual(weekWindow(new Date(2026, 11, 4)), { start: "2026-11-28", end: "2026-12-04" });
});

await test("priorities are open Urgent and High tickets, Urgent first, then the nearest due date", () => {
  const list = topPriorities([
    issue({ identifier: "A", priority: 2, dueDate: "2026-12-20" }),
    issue({ identifier: "B", priority: 1 }),
    issue({ identifier: "C", priority: 2, dueDate: "2026-12-11" }),
    issue({ identifier: "D", priority: 1, statusType: "completed" }),
    issue({ identifier: "E", priority: 3 }),
  ]);
  assert.deepEqual(list.map((t) => t.id), ["B", "C", "A"]);
  assert.equal(list[0].priority, "Urgent");
});

await test("tickets: opened, closed and moved, with no ticket in two lists", () => {
  const t = ticketsOfWeek([
    issue({ identifier: "N", createdAt: "2026-12-07T09:00:00Z", updatedAt: "2026-12-07T09:00:00Z" }),
    issue({ identifier: "NC", createdAt: "2026-12-07T09:00:00Z", statusType: "completed", completedAt: "2026-12-10T09:00:00Z", updatedAt: "2026-12-10T09:00:00Z" }),
    issue({ identifier: "M", updatedAt: "2026-12-09T09:00:00Z", status: "In Progress", statusType: "started" }),
    issue({ identifier: "OLD" }),
    issue({ identifier: "X", updatedAt: "2026-12-09T09:00:00Z", statusType: "canceled" }),
  ], w);
  assert.deepEqual(t.opened.map((x) => x.id), ["N"]);
  assert.deepEqual(t.closed.map((x) => x.id), ["NC"]);
  assert.deepEqual(t.moved.map((x) => x.id), ["M"]);
});

const pr = (o: Partial<MergedPr> & { number: number }): MergedPr => ({ repo: "appnomics-builder", title: `PR ${o.number}`, url: "", mergedAt: "2026-12-10T12:00:00Z", ...o });

await test("built is the merges inside the week, newest first", () => {
  const b = builtThisWeek([pr({ number: 1, mergedAt: "2026-12-06T10:00:00Z" }), pr({ number: 2 }), pr({ number: 3, mergedAt: "2026-12-01T10:00:00Z" })], w);
  assert.deepEqual(b.map((p) => p.number), [2, 1]);
});

await test("merged, not deployed: runner and worker merges after the last Fly release; web merges never", () => {
  const fly = [{ version: 90, at: "2026-12-09T12:00:00Z", description: "" }];
  const nd = mergedNotDeployed([
    pr({ number: 1, repo: "appnomics-runner", mergedAt: "2026-12-11T10:00:00Z", title: "Kit" }),
    pr({ number: 2, repo: "appnomics-runner", mergedAt: "2026-12-08T10:00:00Z" }),
    pr({ number: 3, files: ["worker/snap.mjs"], mergedAt: "2026-12-10T10:00:00Z", title: "Phone previews" }),
    pr({ number: 4, files: ["src/app/page.tsx"], mergedAt: "2026-12-10T10:00:00Z" }),
  ], fly);
  assert.deepEqual(nd, ["appnomics-runner #1 Kit", "appnomics-builder #3 Phone previews"]);
});

await test("vault entries dated in the week, including a range by its last day", () => {
  const md = ["# Decisions", "- 11 Dec: Figma Make is dropped.", "  - 11 Dec: a sub-point is not an entry", "- 7 to 9 Dec: Joyride.", "- 3 Dec: too early.", "- 10 December: Long month name."].join("\n");
  assert.deepEqual(datedEntries(md, w), ["11 Dec: Figma Make is dropped.", "9 Dec: Joyride.", "10 Dec: Long month name."]);
});

await test("parking lot: only new top-level items, once each", () => {
  const diff = ["+- **Pro Builder: a product area (RP, Dec 8).** Joyride is the reference.", "+  - **Pricing.** nested", "-- **Old item.** gone", "+- **Pro Builder: a product area (RP, Dec 8).** again"].join("\n");
  assert.deepEqual(parkingLotAdditions(diff), ["Pro Builder: a product area (RP, Dec 8)"]);
});

await test("pipeline: next steps due by the end of next week, soonest first, not for won or lost", () => {
  const due = pipelineDue([
    { name: "A", nextStep: "Call", nextDate: "2026-12-17", stage: "Talking" },
    { name: "B", nextStep: "Send price", nextDate: "2026-12-12", stage: "Proposal" },
    { name: "C", nextStep: "Later", nextDate: "2027-01-10", stage: "Talking" },
    { name: "D", nextStep: "Thank", nextDate: "2026-12-12", stage: "Won" },
    { name: "E", nextStep: "", nextDate: "2026-12-12", stage: "Talking" },
  ], w);
  assert.deepEqual(due.map((d) => d.name), ["B", "A"]);
});

await test("pipeline seed: names kept, empty rows dropped, unknown stages become Approached", () => {
  const seed = parsePipelineSeed(JSON.stringify([{ name: " A ", stage: "Talking" }, { name: "" }, { org: "no name" }, { name: "B", stage: "Maybe" }]));
  assert.deepEqual(seed.map((r) => [r.name, r.stage]), [["A", "Talking"], ["B", "Approached"]]);
  assert.throws(() => parsePipelineSeed("{}"));
});

if (failed) process.exit(1);
