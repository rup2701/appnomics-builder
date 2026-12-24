import { SERVICE_INTERVIEW_MD } from "@/lib/builder/site-pack.generated";
import { checkServiceAnswers, makeServiceBrief, serviceBuildOn, serviceReview, wasShown } from "@/lib/builder/service-brief";
import { pushMsg } from "@/lib/workspace/state";
import type { WorkspaceState } from "@/lib/workspace/types";
import type { Interviewer } from "./interviewer";
import type { Tool } from "./model-interviewer";
import { attemptShape, MISSED_REPLY, REPLY, replyMessage, toMessages, type Chat } from "./site-interviewer";

/**
 * The service business interview: the model holds the conversation from the pack's guide (vertical-packs/service-business/interview.md).
 * Code does the rest, as in the company chat: it checks the answers at the review, makes the brief, writes the summary the owner approves,
 * saves only a review that was just shown, and files each request the build cannot do once.
 */

export const SERVICE_OPENER =
  "Welcome! I'd love to help you get your business off the ground, or growing if it's already running.\n\nWhat do you do for people, or what would you like to do? Include the name if you have one.";
const SAVED = "Your brief is saved, and you can read it next to this chat. If anything looks off, tell me and I'll change it.";
export const SERVICE_SAVED = `${SAVED}\n\nBuilding this kind of site is still being finished, so there is no build button yet. Your brief will be ready when it is.`;
export const SERVICE_SAVED_BUILD = `${SAVED}\n\nWhen it looks right, press **Build my site**. You get the website and your owner area together.`;
export const SERVICE_FALLBACK = "Sorry, something went wrong on my side. Please send that again.";

const S = (description: string) => ({ type: "string", description });
const L = (description: string) => ({ type: "array", items: { type: "string" }, description });
const obj = (properties: Record<string, unknown>, required: string[]) => ({ type: "object", properties, required });

const PASS_ON: Tool = {
  name: "pass_on_request",
  description: "Pass something the owner asked for, that the build cannot do yet, to the Appnomics team. Then tell the owner plainly, and carry on.",
  input_schema: { type: "object", properties: { missing: S("What is missing, in a few plain words."), words: S("The owner's own words for it.") }, required: ["missing", "words"] },
};

const FIELD = obj(
  {
    key: S("A short name in lower case, for example preferred_day."),
    label: S("The question as the customer reads it."),
    type: { type: "string", enum: ["text", "textarea", "select", "date", "number", "email", "tel"] },
    required: { type: "boolean" },
    options: L("For select: the choices."),
    options_from: { type: "string", enum: ["services"], description: "For select: use the services as the choices." },
  },
  ["key", "label", "type", "required"],
);

const SHOW_REVIEW: Tool = {
  name: "show_review",
  description: "Show the owner the review of everything gathered. Code checks the answers and shows its own summary; if something is wrong you get the problems back. Always send the complete answers, also after a change.",
  input_schema: {
    type: "object",
    properties: {
      name: S("The business name, spelled the owner's way."),
      name_is_working_title: { type: "boolean" },
      voice: { type: "string", enum: ["I", "we"], description: "How the site speaks: I for one person, we for a team. Every line a customer reads uses it." },
      owner_name: S("The owner's first name, when you know it."),
      one_liner: S("What they do, in one sentence."),
      audience: obj({ who: S("The customer."), moment: S("What is going on in their day when they look.") }, ["who", "moment"]),
      headline: S("The headline on the page."),
      subheadline: S("The line under it."),
      services_heading: S("The heading above the services."),
      services: { type: "array", description: "One to six.", items: obj({ name: S("Its name."), text: S("One or two sentences about the service itself. Leave out the price, asking for a price, and the limits: the site shows those beside it."), limits: L("Only limits the owner gave, a few words each. What is not settled goes in still_to_add, never here."), price: S("Exactly as the owner gave it, with its unit. Leave out when not given.") }, ["name", "text"]) },
      area: obj({ heading: S("The heading of this part."), shown_as: S("The area as shown on the site."), where_it_happens: S("Where the work happens, for the build. Not shown."), address: S("Only when the owner asked for the address to be shown.") }, ["heading", "shown_as", "where_it_happens"]),
      hours: S("Days, hours or rhythm as shown. Leave out when not given."),
      about: obj({ heading: S("The heading."), text: S("Why they do this, and what they told you about themselves, close to their own words, as they agreed.") }, ["heading", "text"]),
      ways: {
        type: "array",
        description: "What customers send, main one first, at most two. Empty when customers only call, text, email or use a link.",
        items: obj(
          {
            waitlist: { type: "boolean", description: "True only for the waitlist the owner chose." },
            called: obj({ one: S("The owner's word for one, for example order."), many: S("The same for several, for example orders.") }, ["one", "many"]),
            heading: S("The heading above the form."),
            button: S("The button that leads to it."),
            fields: { type: "array", items: FIELD, description: "The fewest questions that do the job, with a required email or phone." },
            owner_needs: { type: "array", description: "Everything the owner needs to know to say yes: each choice, each limit, and whatever depends on this customer. Each one names the question that asks it.", items: obj({ need: S("What they need to know."), asked_by: S("The key of the question that asks it.") }, ["need", "asked_by"]) },
            submit_label: S("The button that sends it."),
            confirm_note: S("What is not settled yet, in the site's voice, for example: I will reply to confirm."),
            success_message: S("What the customer reads after sending, in the site's voice."),
            steps: L("Two to five steps the owner takes it through, in their words, from new to finished."),
          },
          ["called", "heading", "button", "fields", "owner_needs", "submit_label", "confirm_note", "success_message", "steps"],
        ),
      },
      direct: { ...obj({ does: { type: "string", enum: ["call", "text", "email", "link"] }, label: S("The button text."), value: S("The phone number, email or https link the owner gave.") }, ["does", "label", "value"]), description: "Only when the owner wants to be called, texted, emailed or booked on a page they already use." },
      notify_email: S("The email that hears about each new one."),
      show_email: { type: "boolean", description: "True only when the owner wants it shown on the site." },
      phone_shown: S("A phone number the owner wants shown."),
      links: L("Social or other links the owner gave, starting with https://."),
      claims: L("Experience, training, insurance or licenses the owner stated."),
      care: L("Two to five Handle with care rules."),
      look: obj(
        { mode: { type: "string", enum: ["light", "dark"] }, tone: L("A few words."), should_not_look_like: L("What it should not look like."), accent: S("A hex color, only when settled."), accent_note: S("The accent color in words, and why."), font_feel: S("How the type feels."), owner_choices: L("What the owner chose themselves.") },
        ["mode", "tone", "accent_note", "font_feel"],
      ),
      photos_wanted: L("Photos the owner could add."),
      special_requests: L("What the owner asked for that the build can do."),
      drafted: L("Every line you wrote for them, named in a few words, without repeating the line."),
      assumptions: L("Every default you chose, and why, one short line each, speaking to the owner as you."),
      still_to_add: L("What is missing, a few words each, speaking to the owner as you."),
    },
    required: ["name", "voice", "one_liner", "audience", "headline", "subheadline", "services_heading", "services", "area", "about", "ways", "care", "look", "drafted", "assumptions", "still_to_add"],
  },
};

const SAVE_BRIEF: Tool = {
  name: "save_brief",
  description: "Save the brief from the review that was just shown. Call only after the owner approved that review.",
  input_schema: { type: "object", properties: {} },
};
const TOOLS = [REPLY, PASS_ON, SHOW_REVIEW, SAVE_BRIEF];

const SYSTEM = `You are Scout, the interview agent of Appnomics. You talk with a business owner in plain, friendly words, and at the end their brief is saved for the build. The build never sees this conversation, only the brief.

Follow this interview guide (its topics, rules, special requests and review):

<interview_guide>
${SERVICE_INTERVIEW_MD}
</interview_guide>

Tools:
- reply: every message to the owner goes through it, never plain text. understood: only when you interpreted their last message or chose something for them, one or two short lines they can correct; leave it out otherwise, and never start it with "Got it". question: your welcome and the one thing you ask next, or the draft you are showing. parts: only for a question or a plan with several parts, one short line each.
- pass_on_request: for each request the build cannot do, once. In the same turn, tell the owner plainly in reply. When the owner approves the review and asks for such a thing in the same message, nothing in the brief changes: call pass_on_request and save_brief together, and code tells the owner both.
- show_review: when you have enough. Code shows the owner its own summary, so do not write the review yourself.
- save_brief: only after the owner approved the review that was just shown.`;

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const lastBot = (s: WorkspaceState) => [...s.msgs].reverse().find((m) => m.kind === "bot");

export function makeServiceChat(chat: Chat, model: string): Interviewer {
  return {
    model,
    async turn(prev, raw) {
      const text = raw.trim();
      if (!text) return { state: prev };
      const first = !prev.msgs.some((m) => m.kind === "user");
      const s = pushMsg(prev, { kind: "user", text });
      const convo = toMessages(s);
      const said = s.msgs.flatMap((m) => (m.kind === "user" || m.kind === "bot" ? [m.text] : [])).join("\n");
      const draft = prev.service?.draft;
      // The last thing Scout showed was the review: only then can it be saved.
      const reviewed = Boolean(draft && prev.service?.reviewMsg !== undefined && lastBot(prev)?.id === prev.service.reviewMsg);
      const known = prev.site?.brief ?? draft;
      const system = known
        ? `${SYSTEM}\n\n<${prev.site?.brief ? "saved" : "reviewed"}_brief>\n${JSON.stringify(known)}\n</${prev.site?.brief ? "saved" : "reviewed"}_brief>\nWhen the owner asks for a change, call show_review again with the complete answers and that change made. Keep everything else as it is.`
        : SYSTEM;
      let requested = [...(prev.service?.requested ?? [])];
      const passed = requested.length ? `\n\nAlready passed to the team, so do not pass these on again, in any wording: ${requested.join("; ")}.` : "";
      const requests: { missing: string; words: string }[] = [];
      let tokensIn = 0, tokensOut = 0, cost = 0;
      const usage = (m = model) => ({ model: m, inputTokens: tokensIn, outputTokens: tokensOut, costUsd: cost });
      const done = (state: WorkspaceState) => ({ state: { ...state, service: { ...state.service, requested } }, usage: usage(), ...(requests.length ? { requests } : {}) });
      const phase = prev.site?.brief ? ("summary" as const) : ("intake" as const);
      const fails: string[] = [];
      let nudged = false;
      try {
        for (let attempt = 0; attempt < 4; attempt++) {
          const r = await chat({ system: system + passed, messages: convo, tools: TOOLS });
          tokensIn += r.usage.inputTokens; tokensOut += r.usage.outputTokens; cost += r.usage.costUsd;
          const results: { type: "tool_result"; tool_use_id: string; content: string; is_error?: boolean }[] = [];
          let msg: ReturnType<typeof replyMessage> = null;
          let review: Record<string, unknown> | null = null;
          let refused = false, save = false;
          for (const t of r.toolUses) {
            const result = (content: string, is_error = false) => results.push({ type: "tool_result", tool_use_id: t.id, content, ...(is_error ? { is_error } : {}) });
            if (t.name === REPLY.name) {
              msg = replyMessage(t.input, { first, owner: text });
              if (msg) result("Written, and shown once this turn is done."); else result("question is required: the message to show the owner.", true);
            } else if (t.name === PASS_ON.name) {
              const i = (t.input ?? {}) as { missing?: unknown; words?: unknown };
              const missing = str(i.missing, 120), words = str(i.words, 400);
              if (!missing) { result("missing is required.", true); continue; }
              if (!requested.some((x) => x.toLowerCase() === missing.toLowerCase())) { requests.push({ missing, words: words || missing }); requested = [...requested, missing]; }
              result("Passed to the team. Tell the owner plainly in your reply, then carry on.");
            } else if (t.name === SHOW_REVIEW.name) {
              const c = checkServiceAnswers(t.input, said);
              // Before the first review the owner has read the about text and said that it is why they do this.
              if (c.ok && !known && !wasShown(c.answers.about.text, said)) { refused = true; fails.push(`attempt ${attempt + 1}: about text not shown yet`); result('Not shown yet. The owner has not seen the about text. Show it to them word for word with reply, and ask "Is that why you\'re doing this?"', true); }
              else if (c.ok) { review = makeServiceBrief(c.answers); result("The review is shown to the owner."); }
              else { refused = true; fails.push(`attempt ${attempt + 1}: review not right`); result(`Not shown. Fix what you can from the chat, and ask the owner about the rest in plain words:\n${c.problems.join("\n")}`, true); }
            } else if (t.name === SAVE_BRIEF.name) {
              if (reviewed && !review) { save = true; result("Saved."); }
              else { refused = true; result("Not saved: show the review with show_review and wait for the owner to approve it.", true); }
            } else result("There is no such tool.", true);
          }
          // A change made in the same turn wins over a save: the owner sees the new review first.
          if (review) {
            const lead = msg?.understood ? `${msg.understood}\n\n` : "";
            const shown = pushMsg({ ...s, phase, service: { ...prev.service, draft: review, reviewMsg: s.nextId } }, { kind: "bot", text: `${lead}${serviceReview(review, requested)}` });
            return done(shown);
          }
          if (save) return done(pushMsg({ ...s, phase: "summary", site: { ...prev.site, brief: draft! } }, { kind: "bot", text: `${requests.length ? `Not possible yet, so I passed it to the Appnomics team: ${requests.map((x) => x.missing).join("; ")}.\n\n` : ""}${serviceBuildOn() ? SERVICE_SAVED_BUILD : SERVICE_SAVED}` }));
          // A reply sent beside a refused review or save was written before Scout knew: it gets another go instead.
          if (msg && !refused) return done(pushMsg({ ...s, phase }, msg));
          if (r.toolUses.length) {
            fails.push(`attempt ${attempt + 1}: tools with no message (${attemptShape(r)})`);
            convo.push({ role: "assistant", content: r.content }, { role: "user", content: results });
            continue;
          }
          if (r.text && !nudged && attempt < 3) {
            nudged = true;
            fails.push(`attempt ${attempt + 1}: plain text with no reply call (${attemptShape(r)})`);
            convo.push({ role: "assistant", content: r.content }, { role: "user", content: MISSED_REPLY });
            continue;
          }
          if (r.text) return done(pushMsg({ ...s, phase }, replyMessage({ question: r.text })!));
          fails.push(`attempt ${attempt + 1}: empty (${attemptShape(r)})`);
        }
        throw new Error(`No usable answer in four attempts. ${fails.join("; ")}`);
      } catch (err) {
        console.error("service interviewer failed:", err instanceof Error ? err.message : err);
        return { ...done(pushMsg(s, { kind: "bot", text: SERVICE_FALLBACK })), usage: usage("service-fallback") };
      }
    },
  };
}
