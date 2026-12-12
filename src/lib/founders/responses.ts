import { hashVisitor } from "../reservations";

/**
 * Answers from the pages we send people at appnomics.dev/for/<page> (a proposal with a form). The page is on the landing
 * site, so the form posts across origins and only appnomics.dev may post. Like a site's contact form (contact-messages.ts):
 * a box people never see catches bots, one visitor can send only a few an hour, the answer is saved first in the founders
 * database and emailed second (to ADMIN_NOTIFY_EMAIL, with reply-to the person). The founders page lists them.
 */
export const RESPONSE_ORIGINS = ["https://appnomics.dev", "https://www.appnomics.dev"];
export const PER_VISITOR_PER_HOUR = 5;
export const PER_HOUR_ALL = 60;
export const MAX_ANSWERS = 40;

const clean = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ").replace(/[ \t]+/g, " ").trim();
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PAGE = /^[a-z0-9][a-z0-9-]{1,39}$/;

export type Answer = { label: string; value: string };
export type CheckedResponse = { page: string; name: string; email: string; answers: Answer[] };

/** The answers as the page sent them: a known page name, a name and an email to reply to, and at least one answer. */
export function checkResponse(input: unknown): { ok: true; value: CheckedResponse } | { ok: false; error: string } {
  const o = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const page = typeof o.page === "string" ? o.page.trim() : "";
  if (!PAGE.test(page)) return { ok: false, error: "This form is not set up right. Please reply by email instead." };
  const name = typeof o.name === "string" ? clean(o.name).slice(0, 120) : "";
  if (!name) return { ok: false, error: "Please give your name." };
  const email = typeof o.email === "string" ? clean(o.email).slice(0, 200) : "";
  if (!EMAIL.test(email)) return { ok: false, error: "Please give an email we can reply to." };
  const raw = Array.isArray(o.answers) ? o.answers.slice(0, MAX_ANSWERS) : [];
  const answers: Answer[] = [];
  for (const a of raw) {
    const label = a && typeof a === "object" && typeof (a as Answer).label === "string" ? clean((a as Answer).label).slice(0, 120) : "";
    // Notes keep their line breaks; only stray control characters go.
    const value = a && typeof a === "object" && typeof (a as Answer).value === "string"
      ? (a as Answer).value.split("\n").map(clean).join("\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, 5000)
      : "";
    if (label && value) answers.push({ label, value });
  }
  if (!answers.length) return { ok: false, error: "Please choose or write at least one answer." };
  return { ok: true, value: { page, name, email, answers } };
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** The email to us: every answer as written, escaped; a reply goes straight to the person. */
export function responseEmail(r: CheckedResponse) {
  const lines = r.answers.map((a) => `${a.label}:\n${a.value}`);
  return {
    subject: `Answers from appnomics.dev/for/${r.page}: ${r.name}`,
    reply_to: r.email,
    text: `${r.name} (${r.email}) sent answers from appnomics.dev/for/${r.page}.\n\n${lines.join("\n\n")}\n\nThey are also on the founders page. Reply to this email to answer them.\n`,
    html: `<div style="font-family:system-ui,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#1a1a1a"><h1 style="font-size:20px;margin:0 0 6px">${esc(`Answers from ${r.name}`)}</h1><p style="color:#666;margin:0 0 18px">${esc(`appnomics.dev/for/${r.page} · ${r.email}`)}</p>${r.answers.map((a) => `<p style="line-height:1.5;margin:0 0 12px"><strong>${esc(a.label)}</strong><br>${esc(a.value).replace(/\n/g, "<br>")}</p>`).join("")}<p style="color:#666;margin-top:20px">They are also on the founders page. Reply to this email to answer them.</p></div>`,
  };
}

export type ResponseDeps = {
  /** False when FOUNDERS_DATABASE_URL is not set: nothing can be kept, so the form says to email instead. */
  configured: boolean;
  origins: string[];
  recent: (ipHash: string, since: Date) => Promise<{ visitor: number; all: number }>;
  save: (row: CheckedResponse & { ipHash: string }) => Promise<string>;
  mail: (to: string, msg: ReturnType<typeof responseEmail>) => Promise<boolean>;
  markEmailed: (id: string) => Promise<void>;
  now: () => Date;
  /** Who gets the email (ADMIN_NOTIFY_EMAIL). Without it the answer is still saved. */
  notify?: string;
  salt: string;
};
export type Reply = { status: number; body: { ok?: true; error?: string }; origin?: string };

/** Handles one set of answers. `origin` is the address allowed to read the answer (CORS). */
export async function handleResponse(input: unknown, ctx: { origin: string | null; ip: string }, d: ResponseDeps): Promise<Reply> {
  if (!ctx.origin || !d.origins.includes(ctx.origin)) return { status: 403, body: { error: "This form can only be used from appnomics.dev." } };
  const reply = (status: number, body: Reply["body"]): Reply => ({ status, body, origin: ctx.origin! });
  // A filled hidden box is a bot: it gets the same thank-you and nothing is saved or sent.
  if (typeof (input as { website?: unknown } | null)?.website === "string" && (input as { website: string }).website.trim()) return reply(200, { ok: true });
  if (!d.configured) return reply(503, { error: "This form is not ready yet. Please reply by email instead." });
  const checked = checkResponse(input);
  if (!checked.ok) return reply(422, { error: checked.error });

  const now = d.now();
  const ipHash = hashVisitor(ctx.ip, d.salt);
  const n = await d.recent(ipHash, new Date(now.getTime() - 3_600_000));
  if (n.visitor >= PER_VISITOR_PER_HOUR || n.all >= PER_HOUR_ALL) return reply(429, { error: "Too many sends just now. Please reply by email instead." });

  const id = await d.save({ ...checked.value, ipHash });
  if (d.notify) {
    const sent = await d.mail(d.notify, responseEmail(checked.value)).catch(() => false);
    if (sent) await d.markEmailed(id).catch(() => {});
  }
  return reply(200, { ok: true });
}
