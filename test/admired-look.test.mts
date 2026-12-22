import assert from "node:assert/strict";
import { admiredFrom, readAdmiredLook } from "../src/lib/builder/admired-look";
import { ADMIRED_WHY, chooseDirection } from "../src/lib/builder/company-direction";
import { parseAnswer, question } from "../src/lib/agents/company-interviewer";
import { checkReview, makeCompanyChat } from "../src/lib/agents/company-chat";
import type { Chat } from "../src/lib/agents/site-interviewer";
import type { CompanyRead } from "../src/lib/builder/read-website";
import { mostUsedFont, stylesheetsOf, type SiteBrand } from "../src/lib/builder/site-brand";
import { initialState } from "../src/lib/workspace/state";
import type { CompanyAnswers, WorkspaceState } from "../src/lib/workspace/types";

/**
 * Sites the owner admires are a silent cue (RP, 22 Dec 2026): code reads their fonts, maps them to our library and suggests a
 * look of our own. Scout never names those sites back as a design or describes them, and nothing of theirs is copied.
 */
let failed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  try { await fn(); console.log("PASS", name); } catch (e) { failed++; console.log("FAIL", name, e); }
}

const brand = (heading: SiteBrand["heading"]["font"] | null, body: SiteBrand["heading"]["font"] | null, found = "Their Font"): SiteBrand => ({
  heading: heading ? { found, font: heading } : null, body: body ? { found: `${found} Text`, font: body } : null, labels: null,
  accent: "#635bff", accentFrom: "named", background: "#ffffff", dark: false,
});

await test("a serif site points to Editorial, a sans site to Precise, with our library fonts only", () => {
  assert.deepEqual(admiredFrom([brand("Fraunces", "Inter")]), { direction: "Editorial", fonts: { display: "Fraunces", headings: "Fraunces", body: "Inter" } });
  const sans = admiredFrom([brand("Manrope", "Manrope")])!;
  assert.equal(sans.direction, "Precise");
  assert.deepEqual(sans.fonts, { display: "Manrope", headings: "Manrope" }, "one font for both is said once");
  assert.ok(!JSON.stringify(sans).includes("Their Font"), "the other site's own font names are never kept");
  assert.ok(!JSON.stringify(sans).includes("#635bff"), "their color is never taken");
});

await test("most of the sites decide; the first one breaks a tie; sites with no fonts read are left out", () => {
  assert.equal(admiredFrom([brand("Inter", null), brand("Newsreader", null), brand("Fraunces", null)])!.direction, "Editorial");
  assert.equal(admiredFrom([brand("Satoshi", null), brand("Fraunces", null)])!.direction, "Precise");
  assert.equal(admiredFrom([null, brand(null, null)]), null);
  assert.equal(admiredFrom([null, brand(null, "Newsreader")])!.direction, "Editorial", "a body font alone still points the way");
});

await test("the owner's own look words beat the admired sites; the admired sites beat tone and what the company does", () => {
  assert.equal(chooseDirection({ visual: "classic serif", admired: "Precise", tone: "bold" }).direction, "Editorial");
  const c = chooseDirection({ visual: "we like stripe.com", admired: "Precise", tone: "warm and calm", vertical: "bookkeeping" });
  assert.deepEqual(c, { direction: "Precise", why: ADMIRED_WHY });
  assert.equal(chooseDirection({ tone: "warm and calm", vertical: "software" }).direction, "Editorial", "without a cue nothing changes");
});

const facts = { name: "Halden", kind: "printing", email: "a@b.co", pages: [], pictures: { count: 0, names: [] } };
const admired: CompanyAnswers["admired"] = { direction: "Precise", fonts: { display: "Satoshi", headings: "Satoshi", body: "Inter" } };

await test("a look answer with only admired sites suggests their direction and our fonts, and Scout never names them as a design", () => {
  const r = parseAnswer("visual", "we love ideo.com and stripe.com", facts, { tone: "warm", admired });
  assert.ok(r.ok);
  const a = { tone: "warm", admired, ...(r as { set: CompanyAnswers }).set };
  assert.equal(a.direction, "Precise");
  assert.equal(a.directionWhy, ADMIRED_WHY);
  assert.deepEqual(a.fonts, admired!.fonts);
  assert.deepEqual(a.inspiration, ["https://ideo.com", "https://stripe.com"]);
  const said = question("visualConfirm", facts, a);
  assert.match(said, /to suit the sites you admire/);
  assert.match(said, /Satoshi headlines with Inter text/);
  assert.doesNotMatch(said, /ideo|stripe/i);
});

await test("fonts or look words the owner gives win over the admired sites", () => {
  const named = parseAnswer("visual", "Fraunces headlines please, and we like stripe.com", facts, { admired });
  assert.equal((named as { set: CompanyAnswers }).set.fonts?.display, "Fraunces");
  assert.equal((named as { set: CompanyAnswers }).set.direction, "Editorial");
  const words = parseAnswer("visual", "classic and elegant, like stripe.com", facts, { admired });
  assert.equal((words as { set: CompanyAnswers }).set.direction, "Editorial");
  assert.equal((words as { set: CompanyAnswers }).set.fonts, undefined, "the admired fonts only come with the admired direction");
});

await test("the model's review uses the admired cue when the owner gave no other look words", () => {
  const input = {
    what_you_do: "We print and frame photographs for artists", customers: ["artists"],
    buttons: [{ label: "Contact Us", does: "email" }], first_step_words: "Contact Us", tone: "warm and crafted",
    look: { keep_current: false, owner_words: "we like ideo.com" },
  };
  const r = checkReview(input, facts, {}, admired);
  assert.ok(r.ok);
  const a = (r as { answers: CompanyAnswers }).answers;
  assert.equal(a.direction, "Precise");
  assert.deepEqual(a.fonts, admired!.fonts);
  const plain = checkReview(input, facts, {});
  assert.equal((plain as { answers: CompanyAnswers }).answers.direction, "Editorial", "without the read, the tone decides as before");
});

await test("in the model interview, the admired sites are read once per set of links and the review carries the cue", async () => {
  const snap = { rootUrl: "https://halden.example/", pages: [{ url: "https://halden.example/", title: "Halden", text: "## Halden\nWe print photographs." }], emails: ["hello@halden.example"], phones: [], socials: [], images: [], brand: null };
  const read = async (): Promise<CompanyRead> => ({ snap: snap as never, facts: { name: "Halden", kind: "printing" }, costUsd: 0, inputTokens: 0, outputTokens: 0 });
  const usage = { inputTokens: 1, outputTokens: 1, costUsd: 0 };
  const show = { name: "show_review", input: { what_you_do: "We print photographs", customers: ["artists"], buttons: [{ label: "Contact Us", does: "email" }], first_step_words: "Contact Us", tone: "warm", look: { keep_current: false, owner_words: "we like ideo.com" } } };
  const turns = [[{ name: "reply", input: { question: "What does Halden do?" } }], [show], [show]];
  let i = 0;
  const chat: Chat = async () => {
    const t = turns[Math.min(i++, turns.length - 1)];
    const toolUses = t.map((c, k) => ({ id: `t${i}_${k}`, name: c.name, input: c.input }));
    return { text: "", toolUses, content: toolUses.map((u) => ({ type: "tool_use", ...u })), usage };
  };
  const asked: string[][] = [];
  const ai = makeCompanyChat(read, chat, "opus", async (urls) => { asked.push(urls); return admired!; });
  const start: WorkspaceState = { ...initialState(), msgs: [], nextId: 1, phase: "intake", sitePack: "company" };
  const a = await ai.turn(start, "halden.example");
  const b = await ai.turn(a.state, "We print photographs for artists. We like ideo.com.");
  const c = await ai.turn(b.state, "Show it again please");
  assert.deepEqual(asked, [["https://ideo.com"]]);
  assert.equal(c.state.company?.draft?.direction ?? c.state.company?.answers?.direction, "Precise");
});

await test("a font set on a class is found as the most used one, and its generic family says serif or sans", () => {
  assert.deepEqual(mostUsedFont(".a{font-family:Fhoscar,sans-serif!important}.b{font-family:Fhoscar,sans-serif}.c{font-family:Menlo,monospace}"), { found: "Fhoscar", font: "Inter" });
  assert.equal(mostUsedFont(".t{font-family:\"Tiempos Headline\",Georgia,serif}")!.font, "Newsreader", "an unknown serif maps to a library serif");
  assert.equal(mostUsedFont(".x{font-family:var(--f),system-ui,sans-serif}"), null);
});

await test("admired sites may keep stylesheets on a CDN; an owner's own site still reads only its own", () => {
  const html = '<link rel="stylesheet" href="https://cdn.example.net/site.css"><link rel="stylesheet" href="/own.css">';
  assert.deepEqual(stylesheetsOf(html, "https://brand.example.com/").links, ["https://brand.example.com/own.css"]);
  assert.deepEqual(stylesheetsOf(html, "https://brand.example.com/", { anyHost: true }).links, ["https://cdn.example.net/site.css", "https://brand.example.com/own.css"]);
});

await test("reading admired sites never throws: an address that is not public gives no cue", async () => {
  assert.equal(await readAdmiredLook(["https://localhost/", "https://10.0.0.1/"]), null);
});

if (failed) { console.log(`${failed} failed`); process.exit(1); }
