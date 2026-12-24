import { z } from "zod";

/**
 * The service business brief: same shape as the runner's vertical-packs/service-business/brief.example.json. Scout gives the answers at the
 * review (show_review); code checks them here, adds the parts that are the same for everyone, and writes the summary the owner approves.
 * How customers get in touch (`ways`) comes from the business: an order, a visit, a quote. Its word, questions and steps shape the owner area.
 */

const line = (max: number) => z.string().trim().min(1).max(max);
const lines = (max: number, n: number) => z.array(line(max)).max(n);

const Field = z.object({
  key: z.string().trim().regex(/^[a-z][a-z0-9_]*$/, "use lower case letters, numbers and _").max(40),
  label: line(80),
  type: z.enum(["text", "textarea", "select", "date", "number", "email", "tel"]),
  required: z.boolean(),
  options: lines(60, 12).optional(),
  options_from: z.literal("services").optional(),
});

const Way = z.object({
  waitlist: z.boolean().default(false),
  called: z.object({ one: line(40), many: line(40) }),
  heading: line(80),
  button: line(40),
  fields: z.array(Field).min(1).max(10),
  /** What the owner needs to know to answer, and the question that asks it: the check that a form does its job. */
  owner_needs: z.array(z.object({ need: line(120), asked_by: line(40) })).min(1).max(10),
  submit_label: line(40),
  confirm_note: line(240),
  success_message: line(240),
  steps: lines(30, 5).min(2),
});

const DIRECT = ["call", "text", "email", "link"] as const;

export const ServiceAnswers = z.object({
  name: line(60),
  name_is_working_title: z.boolean().default(false),
  /** One person says I, a team says we. owner_name is only used to catch lines that talk about the owner. */
  voice: z.enum(["I", "we"]),
  owner_name: line(60).nullish(),
  one_liner: line(160),
  audience: z.object({ who: line(240), moment: line(240) }),
  headline: line(120),
  subheadline: line(240),
  services: z.array(z.object({ name: line(60), text: line(300), limits: lines(80, 5).default([]), price: line(60).nullish() })).min(1).max(6),
  services_heading: line(60),
  area: z.object({ heading: line(60), shown_as: line(120), where_it_happens: line(240), address: line(200).nullish() }),
  hours: line(160).nullish(),
  about: z.object({ heading: line(80), text: line(600) }),
  ways: z.array(Way).max(2).default([]),
  direct: z.object({ does: z.enum(DIRECT), label: line(40), value: line(300) }).nullish(),
  notify_email: z.string().trim().max(120).nullish(),
  show_email: z.boolean().default(false),
  phone_shown: line(40).nullish(),
  links: lines(300, 8).default([]),
  claims: lines(160, 10).default([]),
  care: lines(240, 5).min(2),
  look: z.object({
    mode: z.enum(["light", "dark"]),
    tone: lines(30, 5).min(1),
    should_not_look_like: lines(60, 4).default([]),
    accent: z.string().regex(/^#[0-9a-f]{6}$/i, "must be a hex color like #2f7d4f").nullish(),
    accent_note: line(200),
    font_feel: line(200),
    owner_choices: lines(160, 8).default([]),
  }),
  photos_wanted: lines(80, 6).default([]),
  special_requests: lines(300, 8).default([]),
  drafted: lines(200, 12).default([]),
  assumptions: lines(240, 12).default([]),
  still_to_add: lines(160, 12).default([]),
});
export type ServiceAnswersT = z.infer<typeof ServiceAnswers>;
export type ServiceBriefT = Record<string, unknown>;

const EMAIL = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;
const slug = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "item";
const digits = (t: string) => t.replace(/\D/g, "");
/** Words that promise what the owner has not confirmed. "Not a booking" is fine. */
const PROMISES = /\b(you(?:'|’)?re|you are|is|are) (now )?(booked|confirmed)\b|\bbooking confirmed\b/i;

/** Everything said in the chat, by either side: a price, phone number, email or address must have been in it. */
export type Said = string;

const words = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/** The owner saw this about text in the chat, whatever the quotes and line breaks around it. */
export const wasShown = (text: string, chat: string) => words(chat).includes(words(text));

const GOES_STALE = /\b(?:not (?:been )?(?:set|decided|added)(?: up)? yet|no prices? yet|prices? (?:is|are) coming)\b/i;

/** What a schema cannot see: facts that were never said, a form nobody hears about, a customer who cannot be answered. */
export function checkServiceAnswers(input: unknown, said: Said): { ok: true; answers: ServiceAnswersT } | { ok: false; problems: string[] } {
  const r = ServiceAnswers.safeParse(input);
  if (!r.success) return { ok: false, problems: r.error.issues.slice(0, 8).map((i) => `${i.path.join(".") || "answers"}: ${i.message}`) };
  const a = r.data;
  const problems: string[] = [];
  const text = said.toLowerCase();
  const numbers = new Set((said.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((n) => n.replace(/,/g, "")));

  for (const s of a.services) for (const n of s.price?.match(/\d[\d,]*(?:\.\d+)?/g) ?? [])
    if (!numbers.has(n.replace(/,/g, ""))) problems.push(`services: the price "${s.price}" for ${s.name} was never said in the chat. Leave it out, or ask the owner.`);
  for (const p of [a.phone_shown, a.direct && ["call", "text"].includes(a.direct.does) ? a.direct.value : null])
    if (p && (digits(p).length < 7 || !digits(said).includes(digits(p)))) problems.push(`phone: "${p}" was not given in the chat. Ask the owner for it.`);
  if (a.area.address && !text.includes(a.area.address.toLowerCase())) problems.push("area.address: the owner did not give this address. Leave it out.");

  if (!a.ways.length && !a.direct) problems.push("ways: settle how customers get in touch: what they send, or a call, a text, an email or a link.");
  if (a.ways.length && !a.notify_email) problems.push("notify_email: ask for the email that should hear about each new one.");
  for (const e of [a.notify_email, a.direct?.does === "email" ? a.direct.value : null])
    if (e && !EMAIL.test(e)) problems.push(`"${e}" is not an email address.`);
    else if (e && !text.includes(e.toLowerCase())) problems.push(`The email "${e}" was not given in the chat. Ask the owner for it.`);
  if (a.direct?.does === "link" && !/^https:\/\/\S+$/i.test(a.direct.value)) problems.push("direct.value: the link must start with https://.");
  for (const l of a.links) if (!/^https:\/\/\S+$/i.test(l)) problems.push(`links: "${l}" must start with https://.`);
  if (a.show_email && !a.notify_email) problems.push("show_email: there is no email to show.");

  // The site speaks as the owner: "I will confirm", never "Jackie will confirm" on Jackie's own site.
  const first = a.owner_name?.split(/\s+/)[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (first) {
    const about = new RegExp(`(?<!\\b(?:I'm|I’m|I am|is|with|call|text|ask) )\\b${first} (?:will|can|confirms?|repl(?:y|ies)|answers?|has|does|is|offers?|takes?|walks?|cooks?|writes?|needs?)\\b`, "i");
    const read = [a.subheadline, a.hours ?? "", a.area.shown_as, ...a.services.flatMap((s) => [s.text, ...s.limits]), ...a.ways.flatMap((w) => [w.confirm_note, w.success_message, ...w.fields.map((f) => f.label)])];
    for (const t of read) if (about.test(t)) problems.push(`voice: customers read "${t}" on the owner's own site. Say it as "${a.voice}".`);
  }

  for (const w of a.ways) {
    const keys = new Set(w.fields.map((f) => f.key));
    for (const n of w.owner_needs) if (!keys.has(n.asked_by)) problems.push(`ways: the owner needs to know "${n.need}", and no question for "${w.called.one}" asks it.`);
    if (!w.fields.some((f) => f.required && (f.type === "email" || f.type === "tel"))) problems.push(`ways: "${w.called.one}" needs a required email or phone, so the owner can answer.`);
    if (new Set(w.fields.map((f) => f.key)).size !== w.fields.length) problems.push(`ways: "${w.called.one}" has two questions with the same key.`);
    for (const f of w.fields) if (f.type === "select" && !f.options_from && !f.options?.length) problems.push(`ways: the question "${f.label}" needs its options.`);
    if (GOES_STALE.test(`${w.confirm_note} ${w.success_message}`)) problems.push(`ways: "${w.called.one}" tells the customer that something is not set yet. That is wrong as soon as the owner adds it. Say what they will confirm, for example the dates and the price.`);
    if (PROMISES.test(`${w.confirm_note} ${w.success_message}`)) problems.push(`ways: "${w.called.one}" promises something the owner has not confirmed. Say that they will confirm.`);
  }
  if (a.ways.filter((w) => w.waitlist).length > 1) problems.push("ways: one waitlist is enough.");
  return problems.length ? { ok: false, problems } : { ok: true, answers: a };
}

const NOT_YET = ["Payments", "A live calendar", "Customer accounts", "Repeat bookings", "Text messages", "Collecting reviews"];

/** Gaps the owner is always told about, on top of the ones Scout listed. */
function gaps(a: ServiceAnswersT): string[] {
  const has = (re: RegExp) => a.still_to_add.some((s) => re.test(s));
  return [
    ...a.still_to_add,
    ...(has(/price/i) ? [] : a.services.filter((s) => !s.price).map((s) => `A price for ${s.name}, if you want to show one`)),
    ...(!a.hours && !has(/hours|days/i) ? ["Days and hours"] : []),
    ...(!has(/photo|picture/i) ? ["Photos"] : []),
    ...(!a.phone_shown && a.direct?.does !== "call" && a.direct?.does !== "text" && !has(/phone/i) ? ["A phone number, if it should be shown"] : []),
  ];
}

const directLink = (d: NonNullable<ServiceAnswersT["direct"]>) =>
  d.does === "link" ? d.value : d.does === "email" ? `mailto:${d.value}` : `${d.does === "call" ? "tel" : "sms"}:${d.value.replace(/[^\d+]/g, "")}`;

/** The brief the runner builds from, made by code from the checked answers. */
export function makeServiceBrief(a: ServiceAnswersT): ServiceBriefT {
  const used = new Set(["hero", "services", "area", "about", "contact", "footer"]);
  const unique = (base: string) => { let id = base, n = 2; while (used.has(id)) id = `${base}-${n++}`; used.add(id); return id; };
  const ways = a.ways.map((w) => ({ ...w, id: unique(w.waitlist ? "waitlist" : slug(w.called.one)) }));
  const main = ways.find((w) => !w.waitlist) ?? ways[0];
  const button = a.direct && (!main || main.waitlist) ? { label: a.direct.label, link: directLink(a.direct) } : { label: main.button, target: main.id };
  const ids = new Set<string>();
  const serviceId = (name: string) => { let id = slug(name), n = 2; while (ids.has(id)) id = `${slug(name)}-${n++}`; ids.add(id); return id; };
  return {
    schema_version: "1.0",
    site: { name: a.name, name_is_working_title: a.name_is_working_title, kind: "service-business", voice: a.voice, one_liner: a.one_liner },
    audience: a.audience,
    services: a.services.map((s) => ({ id: serviceId(s.name), name: s.name, text: s.text, limits: s.limits, price: s.price ?? null })),
    area: { shown_as: a.area.shown_as, where_it_happens: a.area.where_it_happens, address: a.area.address ?? null },
    hours: a.hours ? { shown_as: a.hours } : null,
    about: a.about,
    contact: { notify_email: a.notify_email ?? null, show_email: a.show_email, phone: a.phone_shown ?? null, links: a.links, direct: a.direct ? { ...a.direct, link: directLink(a.direct) } : null },
    nav: [{ label: "Services", target: "services" }, { label: "About", target: "about" }, { ...button, style: "button" }],
    blocks: [
      { type: "hero", headline: a.headline, subheadline: a.subheadline, cta: button },
      { type: "services", heading: a.services_heading },
      { type: "area", heading: a.area.heading },
      { type: "about" },
      ...ways.map((w) => ({ type: w.id, heading: w.heading })),
      ...(a.direct ? [{ type: "contact", heading: "Get in touch" }] : []),
      { type: "footer" },
    ],
    intake: ways.map((w) => ({
      id: w.id, kind: w.waitlist ? "waitlist" : "request", called: w.called, fields: w.fields, submit_label: w.submit_label,
      confirm_note: w.confirm_note, success_message: w.success_message, privacy_note: `Your details are only used by ${a.name} to answer you.`, steps: w.steps,
    })),
    claims: a.claims,
    care: a.care,
    look: { ...a.look, accent: a.look.accent ?? null },
    imagery: {
      source: "owner_uploads", wanted: a.photos_wanted,
      rules: ["No stock or generated photos of people, their work or places.", "Until photos are added, the page is designed to look finished without them."],
    },
    owner: {
      sign_in: "One owner, from environment configuration. The email and password hash are supplied when the site is deployed.",
      areas: [...ways.map((w) => `${w.called.many}: ${w.steps.join(", ")}`), "page content", "services and prices", "photos", "settings"],
    },
    special_requests: a.special_requests,
    drafted: a.drafted,
    assumptions: a.assumptions,
    still_to_add: gaps(a),
    not_in_this_version: NOT_YET,
  };
}

const arr = <T = Record<string, any>>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
export const SERVICE_REVIEW_END = "Does this look right? Tell me what to change, or say yes and I'll save it.";

/** The summary the owner approves, from the brief itself, so what they read is what is saved. Drawn as a card (review-card.ts). */
export function serviceReview(b: ServiceBriefT, passedOn: string[] = []): string {
  const c = serviceCard(b);
  const list = (label: string, items: string[]) => (items.length ? `**${label}:**\n${items.map((i) => `- ${i}`).join("\n")}` : "");
  return [
    `Here's the brief for ${c.name}${c.workingName ? " (a working name for now)" : ""}.`,
    `**Headline:** ${c.headline}`,
    `**Subheadline:** ${c.subheadline}`,
    list("Services", c.services),
    `**Where:** ${c.area}`,
    c.hours ? `**Days and hours:** ${c.hours}` : "",
    `**About you:** ${c.about}`,
    c.claims.length ? list("Also said about you", c.claims) : "",
    list("What I'll build", c.building),
    ...c.ways.map((w) => list(`Each ${w.one}`.slice(0, 40), [`Questions: ${w.fields.join(", ")}`, `Steps for you: ${w.steps.join(", ")}`, `They are told: ${w.told}`])),
    c.direct ? `**Main button:** ${c.direct}` : "",
    c.notify ? `**New ones are emailed to:** ${c.notify}${c.showEmail ? " (also shown on the site)" : " (not shown on the site)"}` : "",
    `**Look:** ${c.look}`,
    list("Handle with care", c.care),
    list("Your special requests", c.special),
    passedOn.length ? list("Passed to the Appnomics team", passedOn) : "",
    list("Still to add", c.stillToAdd),
    list("What I wrote for you", c.drafted),
    list("What I chose for you", c.assumptions),
    SERVICE_REVIEW_END,
  ].filter(Boolean).join("\n\n");
}

/** Short readable pieces for the review and the brief panel. Missing parts come back empty, never throw. */
export function serviceCard(b: ServiceBriefT) {
  const o = (v: unknown) => (v ?? {}) as Record<string, any>;
  const site = o(b.site), area = o(b.area), contact = o(b.contact), look = o(b.look), about = o(b.about);
  const hero = arr(b.blocks).find((x) => x.type === "hero") ?? {};
  const intake = arr(b.intake);
  const waitlist = intake.find((w) => w.kind === "waitlist");
  const handled = intake.map((w) => String(w.called?.many ?? "")).filter(Boolean);
  return {
    name: String(site.name ?? ""),
    workingName: site.name_is_working_title === true,
    oneLiner: String(site.one_liner ?? ""),
    audience: String(o(b.audience).who ?? ""),
    headline: String(hero.headline ?? ""),
    subheadline: String(hero.subheadline ?? ""),
    button: String(hero.cta?.label ?? ""),
    services: arr(b.services).map((s) => `${s.name}: ${[s.text, arr<string>(s.limits).join(", "), s.price ?? "Ask for a price"].filter(Boolean).map((t: string) => t.replace(/[.\s]+$/, "")).join(". ")}.`),
    area: [area.shown_as, area.address].filter(Boolean).join(". "),
    hours: String(o(b.hours).shown_as ?? ""),
    about: [about.heading, about.text].filter(Boolean).join(". "),
    claims: arr<string>(b.claims).map(String),
    building: [
      "A website",
      handled.length ? `A private owner area for your ${handled.join(" and ")}, and your words, services and photos` : "A private owner area for your words, services and photos",
      ...(waitlist ? ["A waitlist on the same site"] : []),
    ],
    ways: intake.map((w) => ({ one: String(w.called?.one ?? ""), fields: arr(w.fields).map((f) => `${f.label}${f.required || /\boptional\b/i.test(f.label) ? "" : " (optional)"}`), steps: arr<string>(w.steps), told: String(w.confirm_note ?? "") })),
    direct: contact.direct ? `${contact.direct.label} (${contact.direct.value})` : "",
    notify: String(contact.notify_email ?? ""),
    showEmail: contact.show_email === true,
    look: [[look.mode === "dark" ? "Dark" : "Light", ...arr<string>(look.tone)].join(", "), look.accent_note, look.font_feel].filter(Boolean).map((t: string) => t.replace(/[.\s]+$/, "")).join(". "),
    care: arr<string>(b.care).map(String),
    special: arr<string>(b.special_requests).map(String),
    drafted: arr<string>(b.drafted).map(String),
    assumptions: arr<string>(b.assumptions).map(String),
    stillToAdd: arr<string>(b.still_to_add).map(String),
  };
}

export const isServiceBrief = (b: Record<string, unknown> | null | undefined): boolean => (b?.site as { kind?: unknown } | undefined)?.kind === "service-business";

/**
 * Whether these sites can be built yet. It is its own switch, apart from the interview (ENABLE_SERVICE_PACK), because the worker
 * learns the pack only from fly deploy: turn it on after that.
 */
export const serviceBuildOn = (env: Record<string, string | undefined> = process.env): boolean => env.ENABLE_SERVICE_BUILD === "1";
