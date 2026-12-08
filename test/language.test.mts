// Every model call carries the language rule: American English, the owner's own words kept as written (UX_PRINCIPLES, Language).
import assert from "node:assert/strict";
import { LANGUAGE_RULE, withLanguage } from "../src/lib/agents/language.ts";

assert.match(LANGUAGE_RULE, /American English \(color, center, gray, organize/);
assert.match(LANGUAGE_RULE, /owner's own words/);
const once = withLanguage("You are Scout.");
assert.ok(once.endsWith(LANGUAGE_RULE), "added at the end");
assert.equal(withLanguage(once), once, "added only once");
console.log("language rule ok");
