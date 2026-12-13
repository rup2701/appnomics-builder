import assert from "node:assert/strict";
import { PROPOSALS, proposalRows } from "../src/lib/founders/proposals";

let failed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  try { await fn(); console.log(`PASS ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}\n  ${e instanceof Error ? e.message : e}`); }
}

await test("proposals are newest first, with their address and the answers that came from them", () => {
  const rows = proposalRows(
    [{ page: "a", who: "A", what: "", sent: "2026-12-01" }, { page: "b", who: "B", what: "", sent: "2026-12-10" }],
    [{ page: "a", createdAt: new Date("2026-12-02") }, { page: "a", createdAt: new Date("2026-12-05") }, { page: "zz", createdAt: new Date("2026-12-06") }],
  );
  assert.deepEqual(rows.map((r) => [r.page, r.answers]), [["b", 0], ["a", 2]]);
  assert.equal(rows[1].url, "https://www.appnomics.dev/for/a");
  assert.equal(rows[1].lastAnswer?.toISOString().slice(0, 10), "2026-12-05");
  assert.equal(rows[0].lastAnswer, null);
});

await test("every listed page has a valid page name and a date", () => {
  for (const p of PROPOSALS) {
    assert.match(p.page, /^[a-z0-9][a-z0-9-]{1,39}$/);
    assert.match(p.sent, /^\d{4}-\d{2}-\d{2}$/);
  }
  assert.equal(new Set(PROPOSALS.map((p) => p.page)).size, PROPOSALS.length);
});

if (failed) process.exit(1);
