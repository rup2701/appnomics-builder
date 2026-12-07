/** The idea a person arrived with is kept through sign-in and sign-up. */
import assert from "node:assert/strict";
import { afterSignIn, arrivalParams, withArrival } from "../src/lib/auth-links";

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

test("nothing to carry goes home and leaves the pages bare", () => {
  assert.equal(arrivalParams({}), "");
  assert.equal(afterSignIn({}), "/");
  assert.equal(withArrival("/signup", {}), "/signup");
});

test("an idea for a company site is carried to the new project and between the two pages", () => {
  const a = { idea: " A site for my studio ", kind: "site", pack: "company" };
  assert.equal(afterSignIn(a), "/new?idea=A+site+for+my+studio&kind=site&pack=company");
  assert.equal(withArrival("/signup", a), "/signup?idea=A+site+for+my+studio&kind=site&pack=company");
  assert.equal(withArrival("/signin", a, "AccessDenied"), "/signin?idea=A+site+for+my+studio&kind=site&pack=company&error=AccessDenied");
});

test("a pack without a site, or an unknown pack, is dropped", () => {
  assert.equal(arrivalParams({ kind: "store", pack: "company" }), "");
  assert.equal(arrivalParams({ kind: "site", pack: "nope" }), "kind=site");
});

console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
