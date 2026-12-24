import assert from "node:assert/strict";
import { configFromBrief, missingRequired, needsFor, nextQuestion, readAnswer, recapItems, summarizeBrief, waysOf, type StoreBrief } from "../src/lib/builder/brief";
import { applyInstruction } from "../src/lib/builder/interpret";
import { makeModelInterviewer } from "../src/lib/agents/model-interviewer";
import { initialState } from "../src/lib/workspace/state";

/** How orders reach customers in the store interview: shipped, pickup, local delivery, or any mix. */
let failed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  try { await fn(); console.log("PASS", name); } catch (e) { failed++; console.log("FAIL", name, e); }
}
const flowers = (over: Partial<StoreBrief> = {}): StoreBrief => ({ idea: "I want to bring my flower shop online", what: "flowers", presetId: "general", settled: ["what", "name", "location"], ...over });
const read = (text: string) => { const r = readAnswer(flowers(), "fulfilment", text); return "retry" in r ? "retry" : waysOf(r.brief); };

await test("each way is read on its own, and any mix together", () => {
  assert.deepEqual(read("Shipped"), ["ship"]);
  assert.deepEqual(read("Pickup in store"), ["pickup"]);
  assert.deepEqual(read("Local delivery"), ["deliver"]);
  assert.deepEqual(read("All three"), ["ship", "pickup", "deliver"]);
  assert.deepEqual(read("pickup and delivery"), ["pickup", "deliver"]);
  assert.deepEqual(read("we ship, and we deliver in town"), ["ship", "deliver"]);
  assert.deepEqual(read("delivered by mail"), ["ship"], "by mail is shipping");
  assert.deepEqual(read("both"), ["ship", "pickup"]);
  assert.equal(read("by drone"), "retry");
});

await test("older projects keep what they stored", () => {
  assert.deepEqual(waysOf({ fulfilment: "both" }), ["ship", "pickup"]);
  assert.deepEqual(waysOf({ fulfilment: "ship" }), ["ship"]);
  assert.deepEqual(waysOf({}), []);
});

await test("only pickup asks how many locations", () => {
  assert.equal(missingRequired(flowers({ fulfilment: ["deliver"] })), null);
  assert.equal(missingRequired(flowers({ fulfilment: ["pickup", "deliver"] })), "sites");
  assert.notEqual(nextQuestion(flowers({ fulfilment: "deliver", settled: ["what", "name", "location", "fulfilment"] }))?.id, "sites");
});

await test("local delivery is said to be not available yet, and a florist is asked to think about the day", () => {
  const b = flowers({ fulfilment: ["pickup", "deliver"], pickupSites: 1 });
  assert.ok(needsFor(b).some((c) => c.id === "delivery" && c.status === "planned"));
  const s = summarizeBrief(b);
  assert.ok(s.notYet.some((n) => n.label === "Local delivery at checkout"));
  assert.ok(s.need.some((n) => /Where you deliver/.test(n)));
  assert.ok(s.flags.some((f) => /best fresh/.test(f)));
  assert.ok(!s.build.some((x) => /Shipping/.test(x)));
  assert.equal(recapItems(b).find((r) => r.label === "Orders")!.value, "Pickup in store or local delivery (1 pickup location)");
  assert.ok(!summarizeBrief(flowers({ what: "mugs", idea: "mugs", fulfilment: "ship" })).flags.some((f) => /best fresh/.test(f)));
});

await test("the store page says how orders arrive", () => {
  const says = (f: StoreBrief["fulfilment"]) => configFromBrief(flowers({ fulfilment: f })).config.trust[2].title;
  assert.equal(says(["deliver"]), "Local delivery");
  assert.equal(says(["pickup", "deliver"]), "Pickup or local delivery");
  assert.equal(says("pickup"), "Local pickup");
  assert.equal(says("ship"), "Simple shipping");
  const changed = applyInstruction(configFromBrief(flowers({ fulfilment: "pickup" })).config, "add local delivery").config;
  assert.equal(changed.trust[2].title, "Pickup or local delivery");
});

await test("the model can record a mix, and dropping pickup drops its locations", async () => {
  const turns = [{ fulfilment: ["pickup", "deliver"], pickup_sites: 2 }, { fulfilment: ["deliver"] }];
  const ai = makeModelInterviewer(async () => ({ input: { intent: "answer", reply: "Got it.", patch: turns.shift() }, usage: { inputTokens: 1, outputTokens: 1, costUsd: 0 } }), "fake");
  let s = { ...initialState(), phase: "intake" as const, qid: "fulfilment" as const, brief: flowers() };
  s = (await ai.turn(s, "pickup at two shops, and we deliver")).state as typeof s;
  assert.deepEqual(waysOf(s.brief), ["pickup", "deliver"]);
  assert.equal(s.brief.pickupSites, 2);
  s = (await ai.turn(s, "actually only delivery")).state as typeof s;
  assert.deepEqual(waysOf(s.brief), ["deliver"]);
  assert.equal(s.brief.pickupSites, undefined);
});

console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
