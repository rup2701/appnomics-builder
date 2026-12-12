import assert from "node:assert/strict";
import { checkResponse, handleResponse, responseEmail, PER_VISITOR_PER_HOUR, type ResponseDeps, type CheckedResponse } from "../src/lib/founders/responses";

let failed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  try { await fn(); console.log(`PASS ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}\n  ${e instanceof Error ? e.message : e}`); }
}

const good = { page: "podiatry", name: "Sam Lee", email: "sam@example.com", answers: [{ label: "Practice software", value: "Booking and reminders" }, { label: "Notes", value: "Line one\n\n\n\nLine two" }] };
const ORIGIN = "https://www.appnomics.dev";

function fake(over: Partial<ResponseDeps> = {}) {
  const saved: (CheckedResponse & { ipHash: string })[] = [];
  const mails: { to: string; subject: string }[] = [];
  const emailed: string[] = [];
  const d: ResponseDeps = {
    configured: true,
    origins: ["https://appnomics.dev", ORIGIN],
    salt: "s",
    notify: "team@example.com",
    now: () => new Date("2026-12-12T10:00:00Z"),
    recent: async () => ({ visitor: 0, all: 0 }),
    save: async (r) => { saved.push(r); return `id${saved.length}`; },
    mail: async (to, m) => { mails.push({ to, subject: m.subject }); return true; },
    markEmailed: async (id) => { emailed.push(id); },
    ...over,
  };
  return { d, saved, mails, emailed };
}

await test("answers are checked: page name, name, email and at least one answer", () => {
  assert.equal(checkResponse({ ...good, page: "../etc" }).ok, false);
  assert.equal(checkResponse({ ...good, name: " " }).ok, false);
  assert.equal(checkResponse({ ...good, email: "nope" }).ok, false);
  assert.equal(checkResponse({ ...good, answers: [{ label: "Notes", value: "  " }] }).ok, false);
  const r = checkResponse(good);
  assert.ok(r.ok);
  if (r.ok) assert.equal(r.value.answers[1].value, "Line one\n\nLine two", "line breaks are kept, long gaps shortened");
});

await test("only appnomics.dev may post", async () => {
  const { d, saved } = fake();
  const r = await handleResponse(good, { origin: "https://evil.example", ip: "1.2.3.4" }, d);
  assert.equal(r.status, 403);
  assert.equal(r.origin, undefined);
  assert.equal(saved.length, 0);
});

await test("a good send is saved, emailed to us with reply-to the person, and marked emailed", async () => {
  const { d, saved, mails, emailed } = fake();
  const r = await handleResponse(good, { origin: ORIGIN, ip: "1.2.3.4" }, d);
  assert.equal(r.status, 200);
  assert.equal(r.origin, ORIGIN);
  assert.equal(saved.length, 1);
  assert.notEqual(saved[0].ipHash, "1.2.3.4", "the address is hashed");
  assert.deepEqual(mails, [{ to: "team@example.com", subject: "Answers from appnomics.dev/for/podiatry: Sam Lee" }]);
  assert.deepEqual(emailed, ["id1"]);
  assert.equal(responseEmail(saved[0]).reply_to, "sam@example.com");
});

await test("the hidden box catches bots: thank-you, nothing saved", async () => {
  const { d, saved, mails } = fake();
  const r = await handleResponse({ ...good, website: "spam.example" }, { origin: ORIGIN, ip: "1.2.3.4" }, d);
  assert.equal(r.status, 200);
  assert.equal(saved.length + mails.length, 0);
});

await test("too many sends in an hour are refused; no database means email instead", async () => {
  const busy = fake({ recent: async () => ({ visitor: PER_VISITOR_PER_HOUR, all: 0 }) });
  assert.equal((await handleResponse(good, { origin: ORIGIN, ip: "1" }, busy.d)).status, 429);
  const off = fake({ configured: false });
  const r = await handleResponse(good, { origin: ORIGIN, ip: "1" }, off.d);
  assert.equal(r.status, 503);
  assert.match(r.body.error ?? "", /email/);
});

await test("the email escapes what people type", () => {
  const m = responseEmail({ page: "podiatry", name: "<b>x</b>", email: "a@b.co", answers: [{ label: "Notes", value: "<script>1</script>" }] });
  assert.ok(!m.html.includes("<script>"));
  assert.ok(m.html.includes("&lt;script&gt;"));
});

if (failed) { console.log(`${failed} failed`); process.exit(1); }
