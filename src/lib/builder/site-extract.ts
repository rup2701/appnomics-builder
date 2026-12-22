import * as cheerio from "cheerio";
import { ImportError, safeFetchHtml, type FetchDeps } from "./safe-fetch";
import { siteBrand, type SiteBrand } from "./site-brand";
import { readShapes, type PageShape } from "./site-shapes";
import { readContactForm, type SiteForm } from "./site-form";
import { renderSite } from "./render-site";

/**
 * Turns pages of an existing website into plain facts. Nothing here calls a model.
 * Unlike a general text scraper, it keeps header and footer text and short lines, because a local business keeps its address,
 * phone and hours there, and menu lines ("Pad Thai 14") are short.
 */

/** images: the pictures on this page, so a page's own pictures (an About page's portrait) can go with its words. */
/** shapes: the card rows and accordions on this page, each with the section heading above it (site-shapes.ts), a hint for the build. */
export type PageText = { url: string; title: string; text: string; images?: SiteImage[]; shapes?: PageShape[] };
/** page: the path of the page it was on; near: the heading above it there, so a build can put it back where it was. */
export type SiteImage = { src: string; alt: string; page?: string; near?: string };

/**
 * A resizing service's address (Next.js /_next/image?url=..., Vercel /_vercel/image?url=...) as the original file's address,
 * so the picture is fetched at full size and named by its own file.
 */
export function originalImage(src: string): string {
  try {
    const u = new URL(src);
    if (!/^\/_(next|vercel)\/image\/?$/.test(u.pathname)) return src;
    const inner = u.searchParams.get("url");
    if (!inner) return src;
    const orig = new URL(inner, u.origin);
    return orig.protocol === "https:" || orig.protocol === "http:" ? orig.toString() : src;
  } catch {
    return src;
  }
}
export type SiteAction = { label: string; url: string };
export type SiteSnapshot = {
  rootUrl: string;
  title: string;
  description: string;
  pages: PageText[];
  phones: string[];
  emails: string[];
  socials: { network: string; url: string }[];
  /** The buttons and links the home page offers (Order online, Reserve, View menu) with where they go. */
  actions: SiteAction[];
  /** schema.org data the site publishes about itself (business name, address, hours). */
  structured: unknown[];
  images: SiteImage[];
  /** Links the home page offers, and which of them were read, so a missing page can be explained. */
  linksSeen: { href: string; text: string; read: boolean; why?: string }[];
  /** True when a page has an email box to sign up (a newsletter), seen before forms are stripped for reading. */
  signup: boolean;
  /** The site's contact form (site-form.ts), from the contact page when it has one, so the new site can offer the same form. */
  contactForm?: SiteForm | null;
  /** The site's own fonts and colors, read from the home page's CSS (site-brand.ts), or null when the site states none. */
  brand?: SiteBrand | null;
};

/** Pages read from one site, the home page included. The company brief holds up to 20 (import-to-company-brief.ts). */
export const MAX_PAGES = 15;
/** All the text kept from one read, for the brief. */
export const MAX_TEXT_CHARS = 120_000;
/** The part of that text the reading model sees (site-import.ts), so a bigger read does not cost more. */
export const MODEL_TEXT_CHARS = 40_000;
/** Pages fetched at the same time. Each fetch waits at most 10 seconds and the whole read 60, so 15 pages fit. */
export const FETCH_AT_ONCE = 3;
/** One paragraph is kept whole up to this size: an artist statement or a story is often one long paragraph (about 500 characters on a typical About page). */
export const MAX_LINE_CHARS = 3000;
/** Lines up to this size are kept as before; longer ones must have no text blocks inside them. */
const SHORT_LINE_CHARS = 400;
const TEXT_BLOCKS = "p,li,div,h1,h2,h3,h4,h5,td,th,address";
/** Pictures kept from one page (a gallery page has dozens), and from the whole site. A company's gallery is its work: GCS had 28 on one page. */
const MAX_IMAGES = 60;
const MAX_SITE_PICTURES = 120;
const SOCIAL: [string, RegExp][] = [
  ["instagram", /(^|\.)instagram\.com$/],
  ["facebook", /(^|\.)facebook\.com$/],
  ["x", /(^|\.)(x|twitter)\.com$/],
  ["linkedin", /(^|\.)linkedin\.com$/],
  ["youtube", /(^|\.)youtube\.com$/],
  ["tiktok", /(^|\.)tiktok\.com$/],
  ["yelp", /(^|\.)yelp\.com$/],
];
const SUBPAGE = /menu|about|story|contact|hours|location|visit|find-us|services|order|reserv|book|catering|events?|experience|gallery|special|shop|store|paintings?|originals?|prints?|collections?|portfolio|work|commission|artworks?|exhibitions?|press|projects?|pricing|packages?|areas?|testimonials?|faqs?|shipping|returns|delivery|what-we-do|what we do|team|partners?|careers?/i;
/** Words on a button or link that say what a visitor can do here. Their addresses become the new site's buttons. */
const ACTION = /order|reserv|book|menu|catering|call us|get directions|appointment|buy|purchase|commission|enquir|inquir|subscribe/i;
const BUSINESS_TYPES = /(LocalBusiness|Restaurant|CafeOrCoffeeShop|Bakery|BarOrPub|FoodEstablishment|Store|HealthAndBeautyBusiness|Organization|ProfessionalService)/;

type SiteLink = { href: string; text: string; offering?: boolean; navigation?: boolean };
type Page = { signup: boolean; form: SiteForm | null; page: PageText; actions: SiteAction[]; links: SiteLink[]; phones: string[]; emails: string[]; socials: { network: string; url: string }[]; structured: unknown[]; images: SiteImage[]; description: string };

const abs = (href: string | undefined, base: string): string | null => {
  if (!href) return null;
  try {
    const u = new URL(href, base);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
};

/**
 * An element's text, with a space where the page shows a break that the markup does not spell out: a <br>, or two sibling
 * elements that each hold a whole piece of text (a hero line in two spans, a stat card's "20+" and "Products Shipped").
 * cheerio's .text() glues those together ("Sketchto Launch"). No space is added inside a word (text right next to an element,
 * as in "Ap<b>pnomics</b>"), next to a single character ("$" and "20"), or before punctuation.
 */
export function textOf($: cheerio.CheerioAPI, el: Parameters<cheerio.CheerioAPI>[0]): string {
  const walk = (node: any): string => {
    if (node.type === "text") return node.data ?? "";
    if (node.type !== "tag" && node.type !== "script" && node.type !== "style") return "";
    if (node.name === "br") return " ";
    const kids: any[] = node.children ?? [];
    // Only element children (whitespace-only text between them does not count): each is its own piece of text.
    const piecesOnly = kids.every((k) => k.type !== "text" || !(k.data ?? "").trim());
    let out = "";
    let prevEl = false;
    for (const k of kids) {
      const t = walk(k);
      if (!t) continue;
      const isEl = k.type === "tag";
      const a = out.replace(/\s+$/, ""), b = t.replace(/^\s+/, "");
      const glue = piecesOnly && isEl && prevEl && a && b && a === out && b === t
        && a.trim().length > 1 && b.trim().length > 1 && !/^[.,;:!?)\]%]/.test(b) && !/[(\[$£€#@/]$/.test(a);
      out += (glue ? " " : "") + t;
      prevEl = isEl;
    }
    return out;
  };
  return walk(($(el) as any)[0] ?? el);
}

export function extractPage(html: string, pageUrl: string): Page {
  const $ = cheerio.load(html);
  const structured: unknown[] = [];
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const data = JSON.parse($(el).text());
      for (const item of Array.isArray(data) ? data : data?.["@graph"] ? data["@graph"] : [data]) {
        const t = JSON.stringify(item?.["@type"] ?? "");
        if (item && BUSINESS_TYPES.test(t)) structured.push(item);
      }
    } catch {
      /* ignore malformed data */
    }
  });
  const description = ($('meta[name="description"]').attr("content") || $('meta[property="og:description"]').attr("content") || "").trim().slice(0, 400);
  const ogImage = abs($('meta[property="og:image"]').attr("content"), pageUrl);

  const phones = new Set<string>();
  const emails = new Set<string>();
  const socials: { network: string; url: string }[] = [];
  const links: SiteLink[] = [];
  $("a[href]").each((_, el) => {
    const href = ($(el).attr("href") ?? "").trim();
    const label = $(el).text().replace(/\s+/g, " ").trim().slice(0, 80);
    if (/^tel:/i.test(href)) return void phones.add(decodeURIComponent(href.slice(4)).trim());
    if (/^mailto:/i.test(href)) return void emails.add(decodeURIComponent(href.slice(7).split("?")[0]).trim());
    const full = abs(href, pageUrl);
    if (!full) return;
    const host = new URL(full).hostname.toLowerCase();
    const net = SOCIAL.find(([, re]) => re.test(host));
    if (net && !socials.some((s) => s.url === full)) socials.push({ network: net[0], url: full });
    let offering = false;
    const navigation = $(el).closest("nav,[role='navigation']").length > 0;
    if (navigation) {
      $(el).parentsUntil("nav,[role='navigation']").each((_, parent) => {
        const heading = $(parent).children("a,button").first();
        if (heading[0] !== el && /^(?:our\s+)?(?:products?|services?|solutions)$/i.test(heading.text().trim())) offering = true;
      });
    }
    links.push({ href: full, text: label, ...(offering ? { offering: true } : {}), ...(navigation ? { navigation: true } : {}) });
  });

  const images: SiteImage[] = [];
  const pagePath = (() => { try { return new URL(pageUrl).pathname; } catch { return "/"; } })();
  const addImage = (raw: string | null, alt: string, near?: string) => {
    if (!raw || images.length >= MAX_IMAGES) return;
    // Some hosts write the same address two ways (%7E and ~), so compare one spelling.
    let src = originalImage(raw).replace(/%7E/gi, "~");
    // Wix serves the original file at the plain media address, without the /v1/... resize part (which is often a thumbnail).
    const wix = /^(https:\/\/static\.wixstatic\.com\/media\/[^/]+)\/v1\//.exec(src);
    if (wix) src = wix[1];
    if (images.some((i) => i.src === src)) return;
    if (/\.svg(\?|$)|^data:|sprite|logo|icon|pixel|tracking/i.test(src) || /logo|icon/i.test(alt)) return;
    // Resizing hosts put the size in the address (w_45,h_45): a thumbnail is not a picture to build a page around.
    const size = /[/,_]w_(\d+),h_(\d+)/.exec(src);
    if (size && Number(size[1]) < 300) return;
    if (wix && /w_(\d+),h_(\d+)/.test(raw) && Number(/w_(\d+)/.exec(raw)?.[1]) < 100) return; // an icon-sized thumbnail, not a photo
    // A camera or editor file name is not a description, so it becomes empty (the owner or the agent writes a real one).
    let text = alt.replace(/\.(jpe?g|png|webp|gif|avif)\b/gi, "").replace(/\s+/g, " ").trim();
    if (/^(img|dsc|dscn|pxl|image|photo|screenshot|copy of)?[\s_-]*\d[\w -]*(edited|copy)?$/i.test(text) || /^\d{4,}[\w_-]*$/.test(text) || /_edited|^img_?\d/i.test(text) || /\w+_\w*\d{3,}/.test(text)) text = "";
    images.push({ src, alt: text.slice(0, 140), page: pagePath, ...(near ? { near } : {}) });
  };
  addImage(ogImage, "");
  // Headings and pictures in page order, so each picture knows the heading above it.
  let heading = "";
  $("h1,h2,h3,h4,img").each((_, el) => {
    if (el.tagName !== "img") { heading = $(el).text().replace(/\s+/g, " ").trim().slice(0, 120); return; }
    const w = Number($(el).attr("width") ?? 0);
    if (w && w < 120) return;
    // Lazy-loading builders (GoDaddy, others) put a blank 1x1 picture in src and the real one in data-srclazy or data-src.
    const src = $(el).attr("src");
    const lazy = $(el).attr("data-srclazy") ?? $(el).attr("data-src");
    addImage(abs(lazy && (!src || /^data:/i.test(src)) ? lazy : (src ?? lazy), pageUrl), $(el).attr("alt") ?? "", heading || undefined);
  });

  // Stock buttons (Add to Cart, Out of Stock, Sold) say whether a work can be bought, so their words are kept as plain text before buttons are removed.
  $("button, [role='button']").each((_, el) => {
    const t = $(el).text().replace(/\s+/g, " ").trim();
    if (/^(add to (cart|bag|basket)|out of stock|sold( out)?|buy now|enquire|inquire)$/i.test(t)) $(el).replaceWith($("<p>").text(t));
  });
  // The shapes (card rows, accordions) are read before icons, buttons and menus are stripped below.
  const shapes = readShapes($, (el) => textOf($, el));
  const form = readContactForm($, pagePath);
  const signup = $('input[type="email"]').length > 0 || /subscribe|newsletter|mailing list/i.test($("form").text());
  $("script, style, noscript, iframe, svg, nav, form, select, button").remove();
  const seen = new Set<string>();
  const lines: string[] = [];
  $("h1,h2,h3,h4,h5,p,li,td,th,address,span,div,a,dt,dd").each((_, el) => {
    // Only leaf-ish text: skip containers whose children carry the same text.
    if ($(el).children("p,li,div,h1,h2,h3,h4,h5,td,th,address").length) return;
    const t = textOf($, el).replace(/\s+/g, " ").trim();
    // A repeated line is dropped (menus and footers repeat), except prices and stock words: many works share the same price.
    if (t.length < 2 || t.length > MAX_LINE_CHARS || (seen.has(t) && !KEEP_REPEATS.test(t))) return;
    // A long line is kept only when it is one paragraph: a wrapper that holds text blocks further down (a section in a span or a link) is the whole page again.
    if (t.length > SHORT_LINE_CHARS && $(el).find(TEXT_BLOCKS).length) return;
    seen.add(t);
    // Headings are marked so each block of text can be matched to what it is (Commissions, FAQ, Exhibitions). A section heading
    // (h1, h2) gets "## " and a heading inside a section (h3, h4: a card, a plan, a step) gets "### ", so a reader can keep the
    // cards with their section. Sites misuse levels often, so the mark is a hint: splitSections treats both the same.
    lines.push(/^h[12]$/i.test(el.tagName) ? `## ${t}` : /^h[34]$/i.test(el.tagName) ? `### ${t}` : t);
  });
  const title = ($("title").text() || $("h1").first().text()).replace(/\s+/g, " ").trim().slice(0, 160);
  const actions: SiteAction[] = [];
  for (const l of links) {
    const label = l.text.replace(/\s+/g, " ").trim();
    if (label.length < 3 || label.length > 40 || !ACTION.test(label)) continue;
    if (actions.some((a) => a.url === l.href || a.label.toLowerCase() === label.toLowerCase())) continue;
    actions.push({ label, url: l.href });
  }
  return { signup, form, page: { url: pageUrl, title, text: lines.join("\n"), ...(shapes.length ? { shapes } : {}) }, actions: actions.slice(0, 8), links, phones: [...phones], emails: [...emails], socials, structured, images, description };
}

const KEEP_REPEATS = /[£$€]\s?\d|^price\b|^(add to (cart|bag|basket)|out of stock|sold( out)?)$/i;

export type Section = { id: number; url: string; heading: string; text: string };
export const MAX_SECTIONS = 40;
export const MAX_SECTION_CHARS = 8000;

/**
 * Splits a page's text at its marked headings into sections, keeping each section's words exactly as the page has them.
 * A page with no headings becomes one section named after the page. Very short sections (a lone button label) are skipped.
 */
export function splitSections(page: PageText): Omit<Section, "id">[] {
  const out: Omit<Section, "id">[] = [];
  let heading = "";
  let body: string[] = [];
  const flush = () => {
    // Page furniture is dropped, and a line that only repeats part of a longer line in the same section (a Wix habit) is dropped.
    const kept = body.map((l) => l.replace(/\u200b/g, "").trim()).filter((l) => l && !/^(top of page|bottom of page)$/i.test(l));
    const text = kept.filter((l, n) => !kept.some((o, m) => m !== n && (o.length > l.length || (o.length === l.length && m < n)) && o.includes(l))).join("\n").trim();
    if (text.length >= 40) out.push({ url: page.url, heading: heading || page.title, text: text.slice(0, MAX_SECTION_CHARS) });
    body = [];
  };
  for (const line of page.text.split("\n")) {
    // Both heading marks start a section here, exactly as when every heading was "## ".
    const h = /^#{2,3} /.exec(line);
    if (h) { flush(); heading = line.slice(h[0].length).trim(); } else body.push(line);
  }
  flush();
  return out;
}

/** Which same-site pages are worth reading: menu or works (and prints), then contact and hours, then the story. */
export function pickSubpages(links: SiteLink[], rootUrl: string, limit = MAX_PAGES - 1): string[] {
  return planSubpages(links, rootUrl, limit).chosen;
}

/** Why a link of the home page was not read, in a few plain words, for the link list of the result. */
export type SkipReason = string;
const key = (href: string) => href.split("#")[0].replace(/\/$/, "");

/** The pages to read, in order, and why each other same-site link was left out. */
export function planSubpages(links: SiteLink[], rootUrl: string, limit = MAX_PAGES - 1): { chosen: string[]; skipped: Map<string, SkipReason> } {
  const root = new URL(rootUrl);
  const out: string[] = [];
  const skipped = new Map<string, SkipReason>();
  for (const l of links) {
    let u: URL;
    try {
      u = new URL(l.href);
    } catch {
      continue;
    }
    if (u.hostname.replace(/^www\./, "") !== root.hostname.replace(/^www\./, "")) continue;
    u.hash = "";
    const k = u.toString();
    if (k === root.toString() || out.includes(k)) continue;
    if (/\.(pdf|jpe?g|png|webp|gif|zip)$/i.test(u.pathname)) { skipped.set(key(k), "a file, not a page"); continue; }
    // Squarespace names a menu folder "Folder: Prints". The folder opens its first page, and every page in it is linked on its own.
    if (/^folder:/i.test(l.text.trim())) { skipped.set(key(k), "a menu folder: it opens its first page, and its pages are linked on their own"); continue; }
    const utility = /(?:^|[\s/_-])(privacy|terms|cookies?|login|log-in|logout|log-out|sign-in|sign-out|account|cart|checkout|unsubscribe|delete|remove|cancel|sitemap|blog|news)(?:$|[\s/_-])/i.test(`${u.pathname} ${l.text}`);
    if (SUBPAGE.test(u.pathname) || SUBPAGE.test(l.text) || (!utility && (l.offering || (l.navigation && !u.search)))) { out.push(k); skipped.delete(key(k)); }
    else skipped.set(key(k), "not a page name the reader looks for");
  }
  // A page of one item (/work/low-tide) is skipped when the list it belongs to (/work) is read: the list already shows every item.
  const parentOf = (k: string) => { const u = new URL(k); const parts = u.pathname.split("/").filter(Boolean); return parts.length > 1 ? `${u.origin}/${parts.slice(0, -1).join("/")}` : null; };
  for (let i = out.length - 1; i >= 0; i--) {
    const parent = parentOf(out[i]);
    if (parent && out.some((o) => o.replace(/\/$/, "") === parent)) { skipped.set(key(out[i]), "one item of a list page that is read"); out.splice(i, 1); }
  }
  // The menu or the works first (prints too: a site that sells prints lists them on their own page), then contact and hours, then the story, then the rest.
  const rank = (k: string) => {
    const t = `${new URL(k).pathname} ${links.find((l) => l.href.split("#")[0] === k)?.text ?? ""}`;
    return /menu|shop|store|paintings?|originals?|prints?|collections?|portfolio|artworks?|work|projects?/i.test(t) ? 0 : /hours|location|contact|visit|find-us|commission/i.test(t) ? 1 : /about|story/i.test(t) ? 2 : /catering|services|event|experience|pricing|packages?|areas?|exhibition|faq|shipping|returns|delivery|what[\s-]+we[\s-]+do/i.test(t) || links.some((l) => key(l.href) === key(k) && l.offering) ? 3 : 4;
  };
  const ranked = out.map((k, i) => ({ k, i })).sort((a, b) => rank(a.k) - rank(b.k) || a.i - b.i).map((x) => x.k);
  for (const k of ranked.slice(limit)) skipped.set(key(k), `page limit (${MAX_PAGES} pages a read)`);
  return { chosen: ranked.slice(0, limit), skipped };
}

/** Reads the home page and a few useful pages of the same site. A failing sub-page is skipped; a failing home page is an error. */
type CrawlDeps = FetchDeps & { renderPage?: (url: string, signal?: AbortSignal) => Promise<{ url: string; html: string } | null> };

export async function crawlSite(raw: string, deps: CrawlDeps = {}): Promise<SiteSnapshot> {
  const timeout = AbortSignal.timeout(60_000);
  const scoped = { ...deps, signal: deps.signal ? AbortSignal.any([deps.signal, timeout]) : timeout };
  return crawlFromHome(await safeFetchHtml(raw, scoped), scoped, true);
}

async function crawlFromHome(home: { url: string; html: string }, deps: CrawlDeps, canRender: boolean): Promise<SiteSnapshot> {
  const first = extractPage(home.html, home.url);
  let homeRenderError: unknown;
  if (canRender && !first.page.text.trim()) {
    try {
      const rendered = await (deps.renderPage ?? renderSite)(home.url, deps.signal);
      if (rendered) return crawlFromHome(rendered, deps, false);
    } catch (error) {
      homeRenderError = error;
    }
  }
  // The brand comes from the home page's styles, read alongside the pages; it never stops the read.
  const brandRead = siteBrand(home.html, home.url, deps);
  const pages = [first];
  // Two spare addresses, so a page that is a copy of one already read (Squarespace often links /about and /about-1) does not use up a page.
  const { chosen, skipped } = planSubpages(first.links, home.url, MAX_PAGES + 1);
  if (!first.page.text.trim()) skipped.set(key(home.url), homeRenderError ? "could not be opened or read" : "no readable text");
  const readVia = new Map<string, string>();
  // A few pages are fetched at once, but they are kept in the order they were chosen, so the same pages are read every time.
  const fetchPage = async (next: string): Promise<Page | "empty" | "failed"> => {
    try {
      const r = await safeFetchHtml(next, deps);
      let page = extractPage(r.html, r.url);
      if (!page.page.text.trim()) {
        const rendered = await (deps.renderPage ?? renderSite)(r.url, deps.signal);
        if (rendered) page = extractPage(rendered.html, rendered.url);
      }
      return page.page.text.trim() ? page : "empty";
    } catch {
      return "failed";
    }
  };
  let at = 0;
  while (at < chosen.length) {
    if (pages.length >= MAX_PAGES) break;
    if (deps.signal?.aborted) break;
    // Never fetch more than the pages still wanted, so a page that is not needed is not fetched.
    const batch = chosen.slice(at, at + Math.min(FETCH_AT_ONCE, MAX_PAGES - pages.length));
    at += batch.length;
    const results = await Promise.all(batch.map(fetchPage));
    batch.forEach((next, i) => {
      const page = results[i];
      if (page === "failed") { skipped.set(key(next), deps.signal?.aborted ? "the read took too long" : "could not be opened or read"); return; }
      if (page === "empty") { skipped.set(key(next), "no readable text"); return; }
      if (pages.length >= MAX_PAGES) { skipped.set(key(next), `page limit (${MAX_PAGES} pages a read)`); return; }
      const same = pages.find((p) => p.page.url === page.page.url || (page.page.text.trim() && p.page.text === page.page.text));
      if (same) { skipped.set(key(next), `the same page as ${new URL(same.page.url).pathname}, which is read`); return; }
      pages.push(page);
      readVia.set(key(next), key(page.page.url));
    });
  }
  for (const next of chosen.slice(at)) skipped.set(key(next), pages.length >= MAX_PAGES ? `page limit (${MAX_PAGES} pages a read)` : "the read took too long");
  let room = MAX_TEXT_CHARS;
  const kept: PageText[] = [];
  const truncated = new Set<string>();
  for (const p of pages) {
    if (room <= 0) { skipped.set(key(p.page.url), "the text limit was reached"); continue; }
    const text = p.page.text.slice(0, room);
    room -= text.length;
    if (text.length < p.page.text.length) truncated.add(key(p.page.url));
    if (text.trim()) kept.push({ ...p.page, text, images: p.images });
  }
  if (!kept.length) {
    if (homeRenderError) throw homeRenderError;
    throw new ImportError("I could not find readable text on that website. It may be built in a way I cannot read yet.");
  }
  const uniq = <T,>(xs: T[], key: (x: T) => string) => xs.filter((x, i) => xs.findIndex((y) => key(y) === key(x)) === i);
  const brand = await brandRead;
  return {
    brand,
    rootUrl: home.url,
    title: first.page.title,
    description: first.description,
    pages: kept,
    phones: uniq(pages.flatMap((p) => p.phones), (x) => x.replace(/\D/g, "")),
    emails: uniq(pages.flatMap((p) => p.emails), (x) => x.toLowerCase()),
    socials: uniq(pages.flatMap((p) => p.socials), (x) => x.url),
    // Only the home page's own buttons: other pages repeat the menu bar.
    actions: first.actions,
    structured: pages.flatMap((p) => p.structured).slice(0, 4),
    images: uniq(pages.flatMap((p) => p.images), (x) => x.src).slice(0, MAX_SITE_PICTURES),
    signup: pages.some((p) => p.signup),
    contactForm: pages.map((p) => p.form).filter((f): f is SiteForm => !!f).sort((a, b) => Number(!/contact|get-in-touch|enquir|inquir/i.test(a.page)) - Number(!/contact|get-in-touch|enquir|inquir/i.test(b.page)))[0] ?? null,
    linksSeen: uniq([...(truncated.has(key(home.url)) || !first.page.text.trim() ? [{ href: home.url, text: "Home" }] : []), ...first.links], (x) => x.href).slice(0, 60).map(({ href, text }) => {
      const pageKey = readVia.get(key(href)) ?? key(href);
      const read = kept.some((p) => key(p.url) === pageKey);
      const why = read ? (truncated.has(pageKey) ? "only part of the page fit in the text limit" : undefined) : skipped.get(key(href)) ?? skipped.get(pageKey);
      return why ? { href, text, read, why } : { href, text, read };
    }),
  };
}
