import * as cheerio from "cheerio";
import { ImportError, assertPublicUrl, safeFetchJson, type FetchDeps } from "./safe-fetch";
import type { Consent } from "./import-to-brief";

/**
 * Import from Shopify: reads a Shopify store's public catalog (the JSON every Shopify store publishes at /products.json,
 * /collections.json and /meta.json) and turns it into a store brief for the store pack. No model is used: the catalog is
 * already structured, so code copies it exactly. Nothing is invented; what the store did not give stays empty and is listed.
 * A fix-up report lists what the owner may want to tidy (duplicates, missing photos or descriptions), never changed silently.
 */

export const MAX_PRODUCTS = 1000;
export const PAGE_SIZE = 250;
export const MAX_COLLECTIONS = 80;
const PARALLEL = 6;

export type ShopifyVariant = { title: string; options: string[]; price_minor: number | null; compare_at_minor: number | null; available: boolean; sku: string | null };
export type ShopifyProduct = {
  title: string;
  handle: string;
  vendor: string | null;
  type: string | null;
  tags: string[];
  description: string | null;
  options: { name: string; values: string[] }[];
  variants: ShopifyVariant[];
  images: { src: string; alt: string | null }[];
};
export type ShopifyCollection = { title: string; handle: string; description: string | null; products: string[] | null };
export type ShopifyShop = { name: string | null; description: string | null; currency: string | null; country: string | null; city: string | null };
export type ShopifyCatalog = { sourceUrl: string; host: string; shop: ShopifyShop; products: ShopifyProduct[]; collections: ShopifyCollection[]; warnings: string[] };

/** "50.00" becomes 5000. Anything that is not a price becomes null. */
export function moneyToMinor(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return Math.round(v * 100);
  if (typeof v !== "string" || !/^\s*\d+(\.\d{1,2})?\s*$/.test(v)) return null;
  const [whole, frac = "0"] = v.trim().split(".");
  return Number(whole) * 100 + Number(frac.padEnd(2, "0"));
}

/** A product description from Shopify is HTML. This keeps its words and paragraph breaks, and nothing else. */
export function htmlToText(html: unknown): string | null {
  if (typeof html !== "string" || !html.trim()) return null;
  const marked = html.replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li|h[1-6]|tr)>/gi, "\n").replace(/<li[^>]*>/gi, "• ");
  const $ = cheerio.load(marked);
  $("script, style").remove();
  const text = $.root().text()
    .split("\n").map((l) => l.replace(/[ \t ]+/g, " ").trim()).join("\n")
    .replace(/\n{3,}/g, "\n\n").trim();
  return text || null;
}

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

function readProduct(p: Record<string, any>): ShopifyProduct | null {
  const title = str(p?.title);
  const handle = str(p?.handle);
  if (!title || !handle) return null;
  const options = (Array.isArray(p.options) ? p.options : [])
    .map((o: any) => ({ name: str(o?.name) ?? "", values: (Array.isArray(o?.values) ? o.values : []).filter((x: unknown) => typeof x === "string") as string[] }))
    // Shopify gives a product with no choices one option "Title" with the value "Default Title"; that is not a real choice.
    .filter((o: { name: string; values: string[] }) => o.name && !(o.name === "Title" && o.values.length === 1 && o.values[0] === "Default Title"));
  const variants: ShopifyVariant[] = (Array.isArray(p.variants) ? p.variants : []).map((v: any) => ({
    title: str(v?.title) === "Default Title" ? title : str(v?.title) ?? title,
    options: [v?.option1, v?.option2, v?.option3].filter((x) => typeof x === "string" && x !== "Default Title"),
    price_minor: moneyToMinor(v?.price),
    compare_at_minor: moneyToMinor(v?.compare_at_price),
    available: v?.available !== false,
    sku: str(v?.sku),
  }));
  const tags = Array.isArray(p.tags) ? p.tags.filter((t: unknown) => typeof t === "string" && t.trim()) : typeof p.tags === "string" ? p.tags.split(",").map((t: string) => t.trim()).filter(Boolean) : [];
  const images = (Array.isArray(p.images) ? p.images : []).filter((i: any) => str(i?.src)).map((i: any) => ({ src: String(i.src), alt: str(i.alt) }));
  return { title, handle, vendor: str(p.vendor), type: str(p.product_type), tags, description: htmlToText(p.body_html), options, variants, images };
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i]); }
  }));
  return out;
}

/** Reads the store's public catalog. Throws ImportError, in plain words, when the address is not a Shopify store that shares it. */
export async function readShopifyStore(raw: string, deps: FetchDeps = {}): Promise<ShopifyCatalog> {
  const start = await assertPublicUrl(/^https?:\/\//i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`, deps.resolve);
  const origin = start.origin;
  const warnings: string[] = [];

  const products: ShopifyProduct[] = [];
  for (let page = 1; products.length < MAX_PRODUCTS; page++) {
    const data = (await safeFetchJson(`${origin}/products.json?limit=${PAGE_SIZE}&page=${page}`, deps)) as { products?: unknown[] } | null;
    if (!data || !Array.isArray(data.products)) {
      if (page === 1) throw new ImportError("That does not look like a Shopify store, or the store keeps its product list private. You can add the products another way.");
      break;
    }
    for (const p of data.products) { const r = readProduct(p as Record<string, any>); if (r) products.push(r); }
    if (data.products.length < PAGE_SIZE) break;
  }
  if (products.length >= MAX_PRODUCTS) { products.length = MAX_PRODUCTS; warnings.push(`The store has more than ${MAX_PRODUCTS} products; the first ${MAX_PRODUCTS} were read.`); }
  if (!products.length) throw new ImportError("That Shopify store has no products to show yet.");

  const meta = (await safeFetchJson(`${origin}/meta.json`, deps).catch(() => null)) as Record<string, unknown> | null;
  const shop: ShopifyShop = { name: str(meta?.name), description: str(meta?.description), currency: str(meta?.currency)?.toUpperCase() ?? null, country: str(meta?.country)?.toUpperCase() ?? null, city: str(meta?.city) };

  const collections: ShopifyCollection[] = [];
  for (let page = 1; page <= 2; page++) {
    const data = (await safeFetchJson(`${origin}/collections.json?limit=${PAGE_SIZE}&page=${page}`, deps).catch(() => null)) as { collections?: any[] } | null;
    if (!data || !Array.isArray(data.collections)) break;
    for (const c of data.collections) {
      const title = str(c?.title), handle = str(c?.handle);
      if (title && handle && handle !== "all" && handle !== "frontpage") collections.push({ title, handle, description: htmlToText(c.body_html ?? c.description), products: null });
    }
    if (data.collections.length < PAGE_SIZE) break;
  }
  // Which products are in each collection: one read per collection, a few at a time.
  const known = new Set(products.map((p) => p.handle));
  const toRead = collections.slice(0, MAX_COLLECTIONS);
  if (collections.length > MAX_COLLECTIONS) warnings.push(`The store has ${collections.length} collections; the products of the first ${MAX_COLLECTIONS} were read.`);
  await mapLimit(toRead, PARALLEL, async (c) => {
    const data = (await safeFetchJson(`${origin}/collections/${encodeURIComponent(c.handle)}/products.json?limit=${PAGE_SIZE}`, deps).catch(() => null)) as { products?: any[] } | null;
    if (data && Array.isArray(data.products)) c.products = data.products.map((p) => str(p?.handle)).filter((h): h is string => !!h && known.has(h));
  });
  return { sourceUrl: origin + "/", host: start.hostname, shop, products, collections, warnings };
}

const BY_DOMAIN: [RegExp, string][] = [[/\.com\.au$|\.au$/, "AUD"], [/\.co\.nz$|\.nz$/, "NZD"], [/\.co\.uk$|\.uk$/, "GBP"], [/\.ca$/, "CAD"], [/\.in$/, "INR"]];
const COUNTRY_OF: Record<string, string> = { AUD: "AU", NZD: "NZ", GBP: "GB", CAD: "CA", INR: "IN", USD: "US" };
const COUNTRY_NAME: Record<string, string> = { AU: "Australia", NZ: "New Zealand", GB: "United Kingdom", CA: "Canada", IN: "India", US: "United States" };

/** The store's currency: what the store says first, then its web address (".com.au" is Australian dollars), then US dollars. */
export function currencyFor(stated: string | null | undefined, host: string): string {
  if (stated && /^[A-Z]{3}$/.test(stated)) return stated;
  for (const [re, code] of BY_DOMAIN) if (re.test(host.toLowerCase())) return code;
  return "USD";
}

/** Where the store sells from, with the local rules a build must follow. Only Australia has its own rules written so far. */
export function localeFor(currency: string, country: string | null): Record<string, unknown> {
  const code = country && COUNTRY_NAME[country] ? country : COUNTRY_OF[currency] ?? null;
  const base = { country: code, country_name: code ? COUNTRY_NAME[code] : null, currency };
  if (code === "AU") {
    return {
      ...base,
      date_format: "day/month/year (10/12/2026 is 10 December)",
      tax: "Australian prices include GST (10%). Show prices as given; say 'incl. GST' at checkout. Whether this store is registered for GST is the owner's to confirm.",
      phone_format: "Australian numbers as written by the store, linked with tel:",
    };
  }
  return { ...base, date_format: "month/day/year" };
}

export type Fixup = { what: string; items: string[]; suggestion: string };
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** What the owner may want to tidy. Nothing here is changed by the import; the owner decides. */
export function fixupsFor(cat: ShopifyCatalog): Fixup[] {
  const out: Fixup[] = [];
  const groups = (keys: { key: string; label: string }[]) => {
    const m = new Map<string, string[]>();
    for (const k of keys) m.set(k.key, [...(m.get(k.key) ?? []), k.label]);
    return [...m.values()].filter((v) => v.length > 1);
  };
  const dupProducts = groups(cat.products.map((p) => ({ key: norm(p.title), label: p.title })));
  if (dupProducts.length) out.push({ what: "Products with the same name", items: dupProducts.map((g) => `${g[0]} (${g.length} times)`), suggestion: "Merge them, or give each a name that says how they differ." });
  const dupCollections = groups(cat.collections.map((c) => ({ key: norm(c.title), label: c.title })));
  if (dupCollections.length) out.push({ what: "Collections that look like the same one", items: dupCollections.map((g) => g.join(" / ")), suggestion: "Keep one and move the products into it." });
  const empty = cat.collections.filter((c) => c.products && c.products.length === 0).map((c) => c.title);
  if (empty.length) out.push({ what: "Collections with no products", items: empty, suggestion: "Hide them until they have products." });
  const noPhoto = cat.products.filter((p) => !p.images.length).map((p) => p.title);
  if (noPhoto.length) out.push({ what: "Products without a photo", items: noPhoto, suggestion: "Add a photo; until then they show a plain placeholder." });
  const noText = cat.products.filter((p) => !p.description).map((p) => p.title);
  if (noText.length) out.push({ what: "Products without a description", items: noText, suggestion: "A sentence or two helps shoppers decide." });
  const noPrice = cat.products.filter((p) => !p.variants.some((v) => (v.price_minor ?? 0) > 0)).map((p) => p.title);
  if (noPrice.length) out.push({ what: "Products with no price", items: noPrice, suggestion: "Set a price, or they cannot be bought." });
  return out;
}

type Brief = Record<string, unknown>;

/** Turns the catalog into a store brief. Refuses unless the owner agreed, or it is a private test that is never published. */
export function shopifyToStoreBrief(cat: ShopifyCatalog, consent: Consent): { brief: Brief; notFound: string[]; fixups: Fixup[] } {
  const isTest = !!consent && "privateTest" in consent && consent.privateTest === true && !!consent.by;
  const isOwner = !!consent && "ownerConfirmed" in consent && consent.ownerConfirmed === true && !!consent.confirmedBy;
  if (!isTest && !isOwner) throw new Error("The owner has not confirmed that this store and its pictures can be used.");
  const who = isTest ? (consent as { by: string }).by : (consent as { confirmedBy: string }).confirmedBy;

  const notFound: string[] = [];
  const name = cat.shop.name ?? null;
  if (!name) notFound.push("store name");
  if (!cat.shop.description) notFound.push("a line about what the store sells");
  const currency = currencyFor(cat.shop.currency, cat.host);
  const locale = localeFor(currency, cat.shop.country);

  const inCollections = new Map<string, string[]>();
  for (const c of cat.collections) for (const h of c.products ?? []) inCollections.set(h, [...(inCollections.get(h) ?? []), c.title]);

  const products = cat.products.map((p, i) => {
    const prices = p.variants.map((v) => v.price_minor).filter((n): n is number => n !== null);
    return {
      title: p.title,
      handle: p.handle,
      brand: p.vendor,
      category: p.type,
      tags: p.tags,
      collections: inCollections.get(p.handle) ?? [],
      description: p.description,
      options: p.options,
      variants: p.variants,
      price_minor: prices.length ? Math.min(...prices) : null,
      ...(prices.length && new Set(prices).size > 1 ? { price_from: true } : {}),
      available: p.variants.some((v) => v.available),
      // Pictures are copied in by the picture step (scripts/import-work-images.mts), from these addresses on the owner's store.
      image: null,
      image_source: p.images[0]?.src ?? null,
      more_images: p.images.slice(1, 8).map((im) => ({ image_source: im.src, alt: im.alt })),
      show_on_home: i < 8,
    };
  });

  const count = (vals: (string | null)[]) => {
    const m = new Map<string, number>();
    for (const v of vals) if (v) m.set(v, (m.get(v) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  };
  const categories = count(cat.products.map((p) => p.type));
  const brands = count(cat.products.map((p) => p.vendor)).filter((v) => !name || norm(v) !== norm(name));
  const bySize = [...cat.collections].filter((c) => (c.products?.length ?? 0) > 0).sort((a, b) => (b.products?.length ?? 0) - (a.products?.length ?? 0));
  const homeCollections = new Set(bySize.slice(0, 3).map((c) => c.handle));
  const fixups = fixupsFor(cat);

  const brief: Brief = {
    schema_version: "1.0",
    purpose: isTest
      ? `Private test: a store brief built from a public Shopify store (${cat.sourceUrl}) to show its owner what a rebuild could look like. The owner has not been asked yet, so this must not be published or shown to anyone else. Products, words and pictures belong to the owner. Anything the store did not give is empty and listed under not_found.`
      : `Store brief built from the owner's Shopify store (${cat.sourceUrl}), used with the owner's confirmation. Products, words and pictures are the owner's own. Anything the store did not give is empty and listed under not_found.`,
    source: { platform: "shopify", url: cat.sourceUrl, products_read: products.length, collections_read: cat.collections.length },
    store: { name, sells: cat.shop.description, town: cat.shop.city, online_only: null, brand_words: [] },
    locale,
    categories,
    ...(brands.length > 1 ? { brands } : {}),
    collections: {
      note: "The owner's own collections from their store, with the products in each (by handle). A product can be in several. The three largest are shown on the home page; the owner can change this.",
      items: cat.collections.map((c) => ({ name: c.title, handle: c.handle, description: c.description, products: c.products ?? [], show_on_home: homeCollections.has(c.handle) })),
    },
    catalog: {
      mode: "provided",
      note: "These are the owner's real products, copied from their store. They are not samples and must not be labeled as samples. Names, descriptions, prices and options are used exactly as given. A product with no price is shown without a buy button until the owner sets one.",
      seed: "Load the products, variants and collections into the database with a seed script that reads this brief file. Never retype them into code.",
      products,
    },
    imagery: {
      source: "imported_from_owner_store",
      rules: ["Pictures are the owner's own, from their store, copied with their confirmation (or kept private for a test).", "No stock or generated photos are fetched or invented.", "A product without a picture shows the neutral placeholder."],
    },
    look: { note: "Not chosen yet. Choose a clean look that suits these products and record it; the owner can change it." },
    orders: {
      fulfilment: "ship",
      currency,
      countries: (locale as { country_name?: string | null }).country_name ? [(locale as { country_name: string }).country_name] : [],
      shipping: { mode: "demo_flat_rate", label: "Always labeled as an estimate until the owner sets real rates" },
      tax: (locale as { tax?: string }).tax ?? "estimated, labeled as an estimate",
      max_quantity_per_line: 10,
    },
    policies: { note: "The store's own returns, shipping and privacy wording is not read yet. Sample wording, clearly labeled, until the owner gives theirs." },
    owner: { sign_in: "One owner, from environment configuration.", areas: ["products with options and stock", "collections", "home page", "announcement bar"] },
    storage: { database: "Postgres (Neon when deployed)", photos: "A storage adapter: local disk for development, Vercel Blob when deployed" },
    stack: "See the Builder's knowledge/stack.json. Those decisions are fixed.",
    not_in_this_version: ["Real payments", "Shopper accounts", "Sending email", "Pickup points", "Real shipping rates"],
    fixups,
    assumptions: [
      isTest ? `Private test by ${who}: built from the public store to show the owner. Not published or shown to anyone else until the owner agrees.` : `Imported on the owner's confirmation (${who}).`,
      "Orders are set to shipping, because the import cannot tell whether the store also offers pickup or delivers nearby. Ask the owner.",
      "Shipping amounts are the pack's labeled estimates until the owner sets their own.",
      "The first eight products are shown on the home page. The owner can change this.",
      ...cat.warnings,
    ],
  };
  notFound.push("returns, shipping and privacy wording", "contact details");
  brief.not_found = notFound;
  if (isTest) brief.private_test = true;
  return { brief, notFound, fixups };
}
