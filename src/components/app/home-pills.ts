/**
 * The pills on Home and which starter cards each one lists. A card is written once (templates.tsx) and listed here by id, so the
 * same card can sit under more than one pill. The Appnomics site's hero (appnomics-landing HeroPrompt.tsx) keeps its own copy of
 * this; keep them in step.
 *
 * Scout learns the pill only as kind (site or store) and the template only as its pack: a card click and a typed idea send the
 * same two things. A typed idea with no card clicked uses the pill's default card.
 */
export type Pill = "site" | "store" | "mobile" | "saas";
export type SitePackParam = "waitlist" | "showcase" | "local" | "company" | "service";

export type PillGroup = {
  /** Shown above the cards. The Website and Online store pills have one group with no heading. */
  heading?: string;
  items: { id: string; /** One short line under the card, for this pill only. */ line?: string }[];
};

const WAITLIST_LINE = "A launch page with a dashboard to read your sign-ups.";
const SHOWCASE_LINE = "A launch page with your pricing and a button to your own payment link.";
const COMPANY_LINE = "Add your company's name. Have a site already? We can use it for content.";
const IDEA_LINE = "No website yet? Tell us your idea and get a website with a private page for your customers' requests.";
const CONSULTING_LINE = "For one independent consultant, such as a fractional CTO or CFO.";

export const PILL_GROUPS: Record<Pill, PillGroup[]> = {
  site: [
    {
      items: [
        { id: "website-mvp", line: WAITLIST_LINE },
        { id: "website-saas" },
        { id: "website-company", line: COMPANY_LINE },
        { id: "website-restaurant" },
        { id: "website-consulting", line: CONSULTING_LINE },
        { id: "website-portfolio" },
        { id: "website-idea", line: IDEA_LINE },
      ],
    },
  ],
  store: [{ items: [{ id: "fernhollow" }, { id: "boutique" }, { id: "art" }] }],
  mobile: [
    { heading: "Launch page", items: [{ id: "website-mvp", line: WAITLIST_LINE }, { id: "website-saas", line: SHOWCASE_LINE }] },
    { heading: "Mobile App", items: [{ id: "mobile-app" }] },
  ],
  saas: [
    { heading: "Launch page", items: [{ id: "website-saas", line: SHOWCASE_LINE }, { id: "website-mvp", line: WAITLIST_LINE }] },
    { heading: "Web App", items: [{ id: "saas-app" }] },
  ],
};

/** The card a typed idea uses when no card was clicked. Website and Online store have none: the server picks the pack for a typed website idea (choosePack in site-brief.ts). */
export const DEFAULT_TEMPLATE: Partial<Record<Pill, string>> = { mobile: "website-mvp", saas: "website-saas" };

/** The pack each card opens (sent to /new as pack=...). The waitlist card names its pack, so it is never taken for a typed idea. */
export const TEMPLATE_PACK: Record<string, SitePackParam> = { "website-mvp": "waitlist", "website-saas": "showcase", "website-restaurant": "local", "website-company": "company", "website-idea": "service" };

/** What Home sends to /new for a pill and the clicked card (or none). */
export function handoff(pill: Pill, template: string | null): { kind: "site" | "store"; pack?: SitePackParam } {
  if (pill === "store") return { kind: "store" };
  const id = template ?? DEFAULT_TEMPLATE[pill];
  const pack = id ? TEMPLATE_PACK[id] : undefined;
  return pack ? { kind: "site", pack } : { kind: "site" };
}
