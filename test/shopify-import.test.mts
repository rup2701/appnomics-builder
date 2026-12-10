import assert from "node:assert/strict";
import { currencyFor, fixupsFor, htmlToText, localeFor, moneyToMinor, readShopifyStore, shopifyToStoreBrief } from "../src/lib/builder/shopify-import";
import { currencyOf } from "../src/lib/builder/import-to-brief";
import { planImages } from "../src/lib/builder/work-images";

let failed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  try { await fn(); console.log("PASS", name); } catch (e) { failed++; console.log("FAIL", name, e); }
}

const resolve = async () => ["93.184.216.34"];
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
const page = () => new Response("<html></html>", { status: 200, headers: { "content-type": "text/html" } });

const garland = (n: number, extra: Record<string, unknown> = {}) => ({
  title: `Rose Garland ${n}`, handle: `rose-garland-${n}`, vendor: "Fresh Flowers Co", product_type: "Garlands", tags: ["wedding", "rose"],
  body_html: `<p>Fresh rose garland.</p><p>Made to order &amp; delivered chilled.</p><script>alert(1)</script>`,
  options: [{ name: "Length", values: ["1m", "2m"] }],
  variants: [{ title: "1m", option1: "1m", price: "50.00", compare_at_price: null, available: true, sku: "RG1" }, { title: "2m", option1: "2m", price: "90.00", compare_at_price: "100.00", available: false, sku: null }],
  images: [{ src: `https://cdn.shopify.com/s/files/g${n}.jpg`, alt: null }],
  ...extra,
});

function fakeStore(opts: { products?: unknown[]; meta?: unknown; notShopify?: boolean } = {}) {
  const products = opts.products ?? [garland(1), garland(2), { ...garland(3), title: "Rose  garland 1", handle: "rose-garland-1-copy", images: [], body_html: "" }];
  const calls: string[] = [];
  const fetchImpl = (async (u: string) => {
    calls.push(u);
    const url = new URL(u);
    if (opts.notShopify) return page();
    if (url.pathname === "/products.json") return json({ products: url.searchParams.get("page") === "1" ? products : [] });
    if (url.pathname === "/meta.json") return json(opts.meta ?? { name: "Fresh Flowers", description: "Fresh garlands", currency: "AUD", country: "AU", city: "Campbellfield" });
    if (url.pathname === "/collections.json") return json({ collections: [{ title: "Simple Garlands-Rose", handle: "sg-rose" }, { title: "Simple Garlands - Rose", handle: "sg-rose-2" }, { title: "Door", handle: "door" }, { title: "All", handle: "all" }] });
    if (url.pathname === "/collections/sg-rose/products.json") return json({ products: [{ handle: "rose-garland-1" }, { handle: "rose-garland-2" }, { handle: "not-in-store" }] });
    if (url.pathname === "/collections/sg-rose-2/products.json") return json({ products: [{ handle: "rose-garland-2" }] });
    if (url.pathname === "/collections/door/products.json") return json({ products: [] });
    return new Response("no", { status: 404 });
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}

await test("prices become whole minor units", () => {
  assert.equal(moneyToMinor("50.00"), 5000);
  assert.equal(moneyToMinor("12.5"), 1250);
  assert.equal(moneyToMinor("1,200.00"), null);
  assert.equal(moneyToMinor(null), null);
});

await test("descriptions keep their words and paragraphs, never their scripts", () => {
  assert.equal(htmlToText("<p>One &amp; two.</p><p>Three<br>four</p><script>x()</script>"), "One & two.\nThree\nfour");
  assert.equal(htmlToText("  "), null);
});

await test("the currency comes from the store, then from its address", () => {
  assert.equal(currencyFor("AUD", "example.com"), "AUD");
  assert.equal(currencyFor(null, "jasmines.com.au"), "AUD");
  assert.equal(currencyFor(null, "shop.co.nz"), "NZD");
  assert.equal(currencyFor(null, "example.com"), "USD");
});

await test("an Australian artist site's $ prices are Australian dollars", () => {
  assert.equal(currencyOf([{ title: "a", price: "$400" }] as never, "USD", "artist.com.au"), "AUD");
  assert.equal(currencyOf([{ title: "a", price: "$400" }] as never, "USD", "artist.com"), "USD");
  assert.equal(currencyOf([{ title: "a", price: "£400" }] as never, "USD", "artist.com.au"), "GBP");
});

await test("Australia has its own rules: GST, day/month/year", () => {
  const au = localeFor("AUD", "AU") as Record<string, string>;
  assert.equal(au.country_name, "Australia");
  assert.match(au.tax, /GST/);
  assert.match(au.date_format, /day\/month\/year/);
  assert.equal((localeFor("USD", null) as Record<string, string>).country_name, "United States");
});

await test("a store is read: products, variants, collections and who is in them", async () => {
  const { fetchImpl } = fakeStore();
  const cat = await readShopifyStore("freshflowers.com.au", { fetchImpl, resolve });
  assert.equal(cat.products.length, 3);
  assert.equal(cat.shop.currency, "AUD");
  const p = cat.products[0];
  assert.equal(p.description, "Fresh rose garland.\nMade to order & delivered chilled.");
  assert.deepEqual(p.variants.map((v) => [v.price_minor, v.available]), [[5000, true], [9000, false]]);
  assert.equal(p.variants[1].compare_at_minor, 10000);
  assert.ok(!cat.collections.some((c) => c.handle === "all"), "the built-in All collection is not a real one");
  assert.deepEqual(cat.collections.find((c) => c.handle === "sg-rose")?.products, ["rose-garland-1", "rose-garland-2"], "only products that were read");
});

await test("a store that is not Shopify, or hides its catalog, is said plainly", async () => {
  const { fetchImpl } = fakeStore({ notShopify: true });
  await assert.rejects(readShopifyStore("example.com", { fetchImpl, resolve }), /does not look like a Shopify store/);
});

await test("a private address is refused before anything is fetched", async () => {
  const { fetchImpl, calls } = fakeStore();
  await assert.rejects(readShopifyStore("http://intranet.example", { fetchImpl, resolve: async () => ["10.0.0.5"] }), /not a public website/);
  assert.equal(calls.length, 0);
});

await test("the fix-up report lists what to tidy and changes nothing", async () => {
  const { fetchImpl } = fakeStore();
  const cat = await readShopifyStore("freshflowers.com.au", { fetchImpl, resolve });
  const f = fixupsFor(cat);
  const what = f.map((x) => x.what);
  assert.ok(what.includes("Products with the same name"));
  assert.ok(f.find((x) => x.what === "Collections that look like the same one")!.items[0].includes("Simple Garlands-Rose / Simple Garlands - Rose"));
  assert.deepEqual(f.find((x) => x.what === "Collections with no products")!.items, ["Door"]);
  assert.deepEqual(f.find((x) => x.what === "Products without a photo")!.items, ["Rose  garland 1"]);
  assert.equal(cat.products.length, 3, "the duplicate is kept; the owner decides");
});

await test("nothing is built without the owner agreeing or a private test", async () => {
  const { fetchImpl } = fakeStore();
  const cat = await readShopifyStore("freshflowers.com.au", { fetchImpl, resolve });
  assert.throws(() => shopifyToStoreBrief(cat, { ownerConfirmed: false } as never), /confirmed/);
  const { brief } = shopifyToStoreBrief(cat, { privateTest: true, by: "rp" });
  assert.equal(brief.private_test, true);
  assert.match(String(brief.purpose), /must not be published/);
});

await test("the brief holds the real products exactly, in Australian dollars, with pictures to copy", async () => {
  const { fetchImpl } = fakeStore();
  const cat = await readShopifyStore("freshflowers.com.au", { fetchImpl, resolve });
  const { brief, notFound } = shopifyToStoreBrief(cat, { ownerConfirmed: true, confirmedBy: "owner by email" });
  assert.equal(brief.private_test, undefined);
  const catalog = brief.catalog as { mode: string; products: any[] };
  assert.equal(catalog.mode, "provided");
  assert.equal(catalog.products[0].title, "Rose Garland 1");
  assert.equal(catalog.products[0].price_minor, 5000);
  assert.equal(catalog.products[0].price_from, true);
  assert.deepEqual(catalog.products[1].collections, ["Simple Garlands-Rose", "Simple Garlands - Rose"]);
  assert.equal((brief.orders as { currency: string }).currency, "AUD");
  assert.deepEqual((brief.orders as { countries: string[] }).countries, ["Australia"]);
  assert.deepEqual(brief.categories, ["Garlands"]);
  assert.ok(!("brands" in brief), "one vendor is not a brands page");
  assert.ok(!JSON.stringify(brief).match(/sample product|lorem/i));
  assert.ok(notFound.includes("returns, shipping and privacy wording"));
  // The picture step reads products the same way it reads an artist's works.
  assert.deepEqual(planImages({ brief }).map((p) => p.title), ["Rose Garland 1", "Rose Garland 2"]);
});

if (failed) { console.log(`${failed} failed`); process.exit(1); }
console.log("all passed");
