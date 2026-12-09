/** The name the builder's assistant goes by in the chat. Change it here. */
export const AGENT_NAME = "Scout";

/** The Appnomics docs, linked as Help in the sidebar and the project header. Opens in a new tab. */
export const DOCS_URL = "https://docs.appnomics.dev";

/**
 * Where "Request access" on the sign-in and sign-up pages sends people: the Appnomics early-access waitlist, a site built
 * with our own waitlist pack. src=builder marks these signups as coming from the Builder in its owner area.
 */
export const REQUEST_ACCESS_HREF = "https://early.appnomics.dev/?src=builder";

/** "Write to us" for someone whose free access has ended: a customer to talk to, not a waitlist signup. A mailto link. */
export const REQUEST_ACCESS_EMAIL = "rp2701.dev@gmail.com";
export const KEEP_BUILDING_HREF = `mailto:${REQUEST_ACCESS_EMAIL}?subject=${encodeURIComponent("Keep building on Appnomics")}&body=${encodeURIComponent("Hi, my free access has ended and I'd like to keep building.\n\nMy name:\nWhat I'm building:\n")}`;
