/** What a code gives and when its access ends: pure logic, no database. */
import assert from "node:assert/strict";
import { accessUntilFrom, hasEnded, lengthText, mayCreateProject, offerText } from "../src/lib/access-terms";

let failed = 0;
function test(name: string, fn: () => void) {
  try {
    fn();
    console.log(`PASS ${name}`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${name}\n  ${e instanceof Error ? e.message : e}`);
  }
}

const now = new Date("2026-12-07T12:00:00Z");

test("access runs the code's days from the day someone joins", () => {
  assert.equal(accessUntilFrom(90, now)?.toISOString(), "2027-03-07T12:00:00.000Z");
  assert.equal(accessUntilFrom(null, now), null);
  assert.equal(accessUntilFrom(0, now), null);
});

test("access has ended only once its end has passed", () => {
  assert.equal(hasEnded(null, now), false);
  assert.equal(hasEnded(new Date("2026-12-08T00:00:00Z"), now), false);
  assert.equal(hasEnded(new Date("2026-12-07T12:00:00Z"), now), true);
  assert.equal(hasEnded(new Date("2026-01-01T00:00:00Z"), now), true);
});

test("lengths read the way people say them", () => {
  assert.equal(lengthText(90), "3 months");
  assert.equal(lengthText(30), "1 month");
  assert.equal(lengthText(365), "1 year");
  assert.equal(lengthText(14), "14 days");
  assert.equal(lengthText(1), "1 day");
});

test("the offer line names only what the code sets", () => {
  assert.equal(offerText({ accessDays: 90, projectLimit: 1 }), "3 months free and 1 project");
  assert.equal(offerText({ accessDays: null, projectLimit: 3 }), "3 projects");
  assert.equal(offerText({ accessDays: 30, projectLimit: null }), "1 month free");
  assert.equal(offerText({ accessDays: null, projectLimit: null }), null);
});

test("a project cap of one allows the first project and not a second; no cap allows any", () => {
  assert.equal(mayCreateProject(1, 0), true);
  assert.equal(mayCreateProject(1, 1), false);
  assert.equal(mayCreateProject(null, 40), true);
  assert.equal(mayCreateProject(0, 40), true);
});

console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
