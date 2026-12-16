import assert from "node:assert/strict";
import { addFailure, deployFailureKind, failureKey, freeChange, needsUsNote, notLiveChanges, stuckChanges } from "../src/lib/builder/publish-failures";
import { planChange } from "../src/lib/agents/change-planner";
import { stuckRows } from "../src/lib/founders/present";
import { notifyBuildEnd } from "../src/lib/notify";
import { initialState } from "../src/lib/workspace/state";
import type { PublishFailure, WorkspaceState } from "../src/lib/workspace/types";

let failed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  try { await fn(); console.log(`PASS ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}\n  ${e instanceof Error ? e.message : e}`); }
}
const pic = "- /services: an image (/art/a.webp) is not one of the owner's images in the content\nThe company check failed, so nothing was deployed. Fix the pages (npm run change) and deploy again.";
const f = (detail: string, at = "2026-12-05T16:53:00Z"): PublishFailure => ({ at, kind: deployFailureKind(detail), key: failureKey(detail) });
const withMsgs = (...m: object[]): WorkspaceState => ({ ...initialState(), msgs: m.map((x, i) => ({ id: i + 1, kind: "site_change", instruction: "Add the logo", status: "review", ...x })) } as unknown as WorkspaceState);

await test("a check that stops the deploy is told apart from a system problem", () => {
  assert.equal(deployFailureKind(pic), "check");
  assert.equal(deployFailureKind("Vercel answered 503"), "system");
});
await test("the same check twice in a row needs us; a different one, or a system problem, can be tried again", () => {
  const one = addFailure(undefined, f(pic));
  assert.equal(one.needsUs, false);
  assert.equal(addFailure(one.publishFailures, f(pic.replace("\n", "\n  "))).needsUs, true);
  assert.equal(addFailure(one.publishFailures, f(pic.replace("a.webp", "b.webp"))).needsUs, false);
  const sys = addFailure(undefined, f("Vercel answered 503"));
  assert.equal(addFailure(sys.publishFailures, f("Vercel answered 503")).needsUs, false);
});
await test("only promises an email when there is an address", () => {
  assert.match(needsUsNote(true), /email you/);
  assert.doesNotMatch(needsUsNote(false), /email/);
});
await test("Scout hears about every change that is not live, with no technical words", () => {
  const twice = [f(pic), f(pic)];
  const lines = notLiveChanges(withMsgs({ title: "Add the logo", publishFailures: twice, needsUs: true }, { title: "Old", status: "done" }, { title: "Space", status: "failed", error: "It did not pass." }, { title: "New", status: "proposed" }));
  assert.equal(lines.length, 3);
  assert.match(lines[0], /^Add the logo: NOT LIVE: .*tried twice; one of our checks stopped it/);
  assert.doesNotMatch(lines.join(" "), /webp|deploy/);
});
await test("the planner is given the failed changes and no longer says nothing was made", async () => {
  let system = "";
  const complete = (async (r: { system: string }) => { system = r.system; return { input: { answer: "Your logo did not publish." }, usage: { inputTokens: 1, outputTokens: 1, costUsd: 0 } }; }) as never;
  await planChange(complete, "are changes not going thru?", { siteName: "X", sections: [], notLive: notLiveChanges(withMsgs({ title: "Add the logo", publishFailures: [f(pic)] })) });
  assert.match(system, /Add the logo: NOT LIVE/);
  assert.doesNotMatch(system, /No changes have been made through this chat yet/);
  await planChange(complete, "hello?", { siteName: "X", sections: [] });
  assert.match(system, /No changes have been made through this chat yet/);
});
await test("the founders page lists stuck changes, ours to fix first, and freeing one lets the owner approve again", () => {
  const s = withMsgs({ title: "A", publishFailures: [f(pic)] }, { title: "B", publishFailures: [f(pic), { ...f(pic), emailed: true }], needsUs: true }, { title: "C" });
  const rows = stuckRows([{ id: "p", title: "Site", state: s, email: null }]);
  assert.deepEqual(rows.map((r) => [r.change, r.tries, r.needsUs, r.emailed]), [["B", 2, true, true], ["A", 1, false, false]]);
  assert.deepEqual(stuckChanges(freeChange(s, 2)).map((m) => m.title), ["A"]);
  assert.equal(freeChange(s, 3).msgs[2], s.msgs[2], "a change that is not stuck is left alone");
});
await test("the sender reports whether an email went, and an owner who is the admin gets the detail", async () => {
  const m = { kind: "changeStopped" as const, siteName: "X", projectUrl: "https://b.example/p", cause: "system" as const, adminDetail: "job j1: detail", needsUs: true };
  const sent: { subject: string; text: string }[] = [];
  const ok = (async (_u: string, i: { body: string }) => { sent.push(JSON.parse(i.body)); return new Response("{}"); }) as unknown as typeof fetch;
  const no = (async () => new Response("no", { status: 403 })) as unknown as typeof fetch;
  const env = { RESEND_API_KEY: "k", ADMIN_NOTIFY_EMAIL: "a@x.dev" };
  assert.equal(await notifyBuildEnd(env, "A@x.dev", m, ok), true);
  assert.equal(sent.length, 1);
  assert.match(sent[0].text, /job j1/);
  assert.doesNotMatch(sent[0].text, /try again/i);
  assert.equal(await notifyBuildEnd(env, "b@x.dev", m, no), false);
  assert.equal(await notifyBuildEnd({}, "b@x.dev", m, ok), false);
});
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
