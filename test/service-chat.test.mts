import assert from "node:assert/strict";
import { makeServiceChat, SERVICE_FALLBACK, SERVICE_SAVED, SERVICE_SAVED_BUILD } from "../src/lib/agents/service-chat";
import type { Chat } from "../src/lib/agents/site-interviewer";
import { checkServiceAnswers, isServiceBrief, makeServiceBrief, serviceBuildOn, serviceReview } from "../src/lib/builder/service-brief";
import { isDetail, isFullReview, parseReview } from "../src/lib/builder/review-card";
import { choosePack } from "../src/lib/builder/site-brief";
import { initialState } from "../src/lib/workspace/state";
import type { WorkspaceState } from "../src/lib/workspace/types";

/** The service business interview (service-chat.ts) with a scripted model: what code does around the conversation. */
let failed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  try { await fn(); console.log("PASS", name); } catch (e) { failed++; console.log("FAIL", name, e); }
}

const SAID = "nadia's kitchen. weekly meals, $60 per family. orders to nadia@example.com. My grandmother's recipes";
const order = {
  called: { one: "order", many: "orders" }, heading: "Order for Sunday", button: "Order for Sunday",
  fields: [{ key: "allergies", label: "Any allergies?", type: "textarea", required: true }, { key: "email", label: "Email", type: "email", required: true }],
  owner_needs: [{ need: "allergies", asked_by: "allergies" }, { need: "how to reply", asked_by: "email" }],
  submit_label: "Send order", confirm_note: "I will reply to confirm.", success_message: "Thanks, your order is in.", steps: ["new", "confirmed", "ready", "picked up"],
};
const waitlist = { ...order, waitlist: true, called: { one: "family waiting", many: "families waiting" }, heading: "When the week is full", button: "Join the list", steps: ["waiting", "invited"] };
const answers = (over: Record<string, unknown> = {}) => ({
  name: "Nadia's Kitchen", voice: "I", owner_name: "Nadia", one_liner: "Home-cooked meals for the week.", audience: { who: "Busy families nearby", moment: "It is late and nobody has cooked" },
  headline: "Dinner is made.", subheadline: "Pick it up on Sunday.", services_heading: "What I cook",
  services: [{ name: "Weekly meals", text: "Four dinners.", limits: ["12 families a week"], price: "$60 per family" }],
  area: { heading: "Pickup", shown_as: "East Dallas", where_it_happens: "Nadia's home" }, about: { heading: "Hi, I'm Nadia", text: "My grandmother's recipes." },
  ways: [order, waitlist], notify_email: "nadia@example.com", care: ["Always ask about allergies.", "Never show the home address."],
  look: { mode: "light", tone: ["warm"], accent_note: "Pomegranate red", font_feel: "A soft serif" }, drafted: ["The headline"], assumptions: ["A light look"], still_to_add: [], ...over,
});
const problems = (over: Record<string, unknown>, said = SAID) => { const r = checkServiceAnswers(answers(over), said); return r.ok ? "" : r.problems.join("\n"); };

const start = (): WorkspaceState => ({ ...initialState(), msgs: [], nextId: 1, phase: "intake", sitePack: "service" });
const last = (s: WorkspaceState) => (s.msgs.at(-1) as { text: string }).text;
type Call = { name: string; input: unknown };
const script = (...turns: (Call[] | string | Error)[]) => {
  const calls: Parameters<Chat>[0][] = [];
  let i = 0;
  const chat: Chat = async (req) => {
    calls.push(JSON.parse(JSON.stringify(req)));
    const t = turns[Math.min(i++, turns.length - 1)];
    if (t instanceof Error) throw t;
    const toolUses = typeof t === "string" ? [] : t.map((c, k) => ({ id: `t${i}_${k}`, name: c.name, input: c.input }));
    return { text: typeof t === "string" ? t : "", toolUses, content: toolUses.map((u) => ({ type: "tool_use", ...u })), usage: { inputTokens: 10, outputTokens: 5, costUsd: 0.01 } };
  };
  return { chat, calls };
};
const reply = (question: string): Call => ({ name: "reply", input: { question } });
const show = (over: Record<string, unknown> = {}): Call => ({ name: "show_review", input: answers(over) });
const save: Call = { name: "save_brief", input: {} };

await test("a typed idea opens this pack only where it is on, and a named card or the word waitlist keeps the waitlist pack", () => {
  const on = { showcase: true, local: true, company: true, service: true };
  assert.equal(choosePack(undefined, "jackie's walks", on), "service");
  assert.equal(choosePack(undefined, "jackie's walks", { ...on, service: false }), "waitlist");
  assert.equal(choosePack("waitlist", "jackie's walks", on), "waitlist");
  assert.equal(choosePack(undefined, "A waitlist website for my app", on), "waitlist");
  assert.equal(choosePack("company", "x", on), "company");
  assert.equal(choosePack("company", "x", { ...on, company: false }), "waitlist");
});

await test("the owner area and the main button come from the business", () => {
  const c = checkServiceAnswers(answers(), SAID);
  assert.ok(c.ok);
  const b = makeServiceBrief(c.answers) as any;
  assert.equal(b.owner.areas[0], "orders: new, confirmed, ready, picked up");
  assert.equal(b.owner.areas[1], "families waiting: waiting, invited");
  assert.deepEqual(b.blocks.map((x: { type: string }) => x.type), ["hero", "services", "area", "about", "order", "waitlist", "footer"]);
  assert.equal(b.blocks[0].cta.target, "order");
  assert.ok(b.still_to_add.includes("Photos") && b.still_to_add.includes("Days and hours") && !b.still_to_add.includes("Prices"));
});

await test("an owner who prefers calls gets a call button and no form", () => {
  const c = checkServiceAnswers(answers({ ways: [], notify_email: undefined, direct: { does: "call", label: "Call Nadia", value: "214 555 0142" } }), `${SAID} call me on (214) 555-0142`);
  assert.ok(c.ok, JSON.stringify(c));
  const b = makeServiceBrief(c.answers) as any;
  assert.equal(b.blocks[0].cta.link, "tel:2145550142");
  assert.deepEqual(b.intake, []);
});

await test("facts that were never said, unanswerable forms and early promises are sent back", () => {
  assert.equal(problems({}), "");
  assert.match(problems({ services: [{ name: "Meals", text: "Four.", price: "$75 per family" }] }), /never said/);
  assert.match(problems({ notify_email: "other@example.com" }), /not given in the chat/);
  assert.match(problems({ notify_email: undefined }), /notify_email/);
  assert.match(problems({ phone_shown: "214 555 0142" }), /not given in the chat/);
  assert.match(problems({ area: { heading: "x", shown_as: "y", where_it_happens: "z", address: "12 Oak St" } }), /address/);
  assert.match(problems({ ways: [] }), /settle how customers/);
  assert.match(problems({ ways: [{ ...order, fields: [order.fields[0]] }] }), /required email or phone/);
  assert.match(problems({ ways: [{ ...order, success_message: "You're booked!" }] }), /has not confirmed/);
  assert.match(problems({ ways: [{ ...order, owner_needs: [{ need: "pickup or delivery", asked_by: "pickup" }] }] }), /needs to know "pickup or delivery"/);
  assert.match(problems({ ways: [{ ...order, confirm_note: "Nadia will reply to confirm." }] }), /Say it as "I"/);
  assert.equal(problems({ services: [{ name: "Meals", text: "Hi, I'm Nadia and I cook." }] }), "");
});

await test("the review is drawn as a full card and says what will be built", () => {
  const c = checkServiceAnswers(answers(), SAID);
  assert.ok(c.ok);
  const r = parseReview(serviceReview(makeServiceBrief(c.answers), ["taking payment"]));
  assert.ok(r && isFullReview(r));
  assert.match(r.after, /Does this look right/);
  assert.deepEqual(r.sections.filter(isDetail).map((s) => s.label), ["What I wrote for you", "What I chose for you"]);
  assert.ok(r.sections.some((s) => s.label === "Subheadline"));
  assert.match(r.sections.find((s) => s.label === "What I'll build")!.items.join(), /orders and families waiting.*waitlist/);
  assert.deepEqual(r.sections.find((s) => /Appnomics team/.test(s.label))!.items, ["taking payment"]);
});

await test("a brief is saved only after the review that was just shown", async () => {
  const { chat } = script([reply("Welcome! What do you cook?")], [save], [reply("Let me show you first.")], [show()], [save]);
  const ai = makeServiceChat(chat, "m");
  let s = (await ai.turn(start(), "nadia's kitchen")).state;
  s = (await ai.turn(s, SAID)).state;
  assert.equal(s.site, undefined, "nothing saved without a review");
  s = (await ai.turn(s, "ok")).state;
  assert.match(last(s), /Here's the brief for Nadia's Kitchen/);
  s = (await ai.turn(s, "yes")).state;
  assert.equal(last(s), SERVICE_SAVED);
  assert.equal((s.site!.brief as any).site.kind, "service-business");
  assert.equal(s.phase, "summary");
});

await test("the saved message names the build button only where these sites can be built", async () => {
  assert.equal(serviceBuildOn({}), false);
  assert.equal(serviceBuildOn({ ENABLE_SERVICE_PACK: "1" }), false, "the interview switch does not turn building on");
  assert.equal(serviceBuildOn({ ENABLE_SERVICE_BUILD: "1" }), true);
  const before = process.env.ENABLE_SERVICE_BUILD;
  process.env.ENABLE_SERVICE_BUILD = "1";
  try {
    const { chat } = script([show()], [save]);
    const i = makeServiceChat(chat, "m");
    let s = (await i.turn(start(), SAID)).state;
    s = (await i.turn(s, "yes")).state;
    assert.equal(last(s), SERVICE_SAVED_BUILD);
    assert.match(last(s), /Build my site/);
    assert.ok(isServiceBrief(s.site!.brief));
  } finally {
    if (before === undefined) delete process.env.ENABLE_SERVICE_BUILD; else process.env.ENABLE_SERVICE_BUILD = before;
  }
});

await test("a question between the review and the yes means the review is shown again", async () => {
  const { chat, calls } = script([show()], [reply("Yes, you can change it later.")], [save], [show()]);
  const ai = makeServiceChat(chat, "m");
  let s = (await ai.turn(start(), SAID)).state;
  s = (await ai.turn(s, "can I change it later?")).state;
  s = (await ai.turn(s, "great, save it")).state;
  assert.equal(s.site, undefined);
  assert.match(last(s), /Does this look right/);
  assert.equal(calls.length, 4);
});

await test("a yes with a change shows the new review and saves nothing yet", async () => {
  const { chat } = script([show()], [save, show({ headline: "Sunday dinners." })]);
  const ai = makeServiceChat(chat, "m");
  let s = (await ai.turn(start(), SAID)).state;
  s = (await ai.turn(s, "yes, but call it Sunday dinners")).state;
  assert.equal(s.site, undefined);
  assert.match(last(s), /Sunday dinners\./);
});

await test("a yes with something the build cannot do saves the brief and says both", async () => {
  const pass: Call = { name: "pass_on_request", input: { missing: "Taking payment", words: "can they pay online" } };
  const { chat } = script([show()], [pass, save]);
  const ai = makeServiceChat(chat, "m");
  const r = await ai.turn((await ai.turn(start(), SAID)).state, "yes, and can they pay online?");
  assert.ok(r.state.site?.brief);
  assert.equal(r.requests?.length, 1);
  assert.match(last(r.state), /passed it to the Appnomics team: Taking payment\.[^]*Your brief is saved/);
});

await test("a refused review goes back to the model, and a reply beside it is not shown", async () => {
  const { chat, calls } = script([reply("Here it is"), show({ notify_email: undefined })], [reply("Which email should hear about orders?")]);
  const s = (await makeServiceChat(chat, "m").turn(start(), SAID)).state;
  assert.equal(last(s), "Which email should hear about orders?");
  assert.match(JSON.stringify(calls[1].messages.at(-1)), /notify_email/);
});

await test("the owner reads the about text before the first review, and not again after it", async () => {
  const over = { about: { heading: "Hi, I'm Nadia", text: "I cook what my grandmother cooked." } };
  const { chat, calls } = script([show(over)], [reply("Here's what I'd put about you: \u201cI cook what my grandmother cooked.\u201d\nIs that why you're doing this?")], [show(over)], [show({ about: { ...over.about, text: "I cook for neighbors." } })]);
  const ai = makeServiceChat(chat, "m");
  let s = (await ai.turn(start(), SAID)).state;
  assert.match(last(s), /Is that why you're doing this/);
  assert.match(JSON.stringify(calls[1].messages.at(-1)), /has not seen the about text/);
  s = (await ai.turn(s, "yes")).state;
  assert.match(last(s), /Does this look right/);
  s = (await ai.turn(s, "say it more simply")).state;
  assert.match(last(s), /I cook for neighbors/);
});

await test("a line that goes wrong once a price is added is sent back", () => {
  assert.match(problems({ ways: [{ ...order, confirm_note: "Prices are not set yet, so I will confirm the price." }] }), /as soon as the owner adds it/);
  assert.equal(problems({ ways: [{ ...order, confirm_note: "I will confirm the dates and the price with you." }] }), "");
});

await test("a request is passed on once, and a model failure says so kindly", async () => {
  const pass: Call = { name: "pass_on_request", input: { missing: "Taking payment", words: "can they pay online" } };
  const { chat, calls } = script([pass, reply("Not yet, so I passed it on.")], [pass, reply("Still with the team.")]);
  const ai = makeServiceChat(chat, "m");
  const a = await ai.turn(start(), "can they pay online");
  const b = await ai.turn(a.state, "and paying?");
  assert.equal(a.requests?.length, 1);
  assert.equal(b.requests, undefined);
  assert.match(calls[1].system, /Already passed to the team.*Taking payment/);
  const quiet = console.error; console.error = () => {};
  const c = await makeServiceChat(script(new Error("down")).chat, "m").turn(start(), "hello");
  console.error = quiet;
  assert.equal(last(c.state), SERVICE_FALLBACK);
});

console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
