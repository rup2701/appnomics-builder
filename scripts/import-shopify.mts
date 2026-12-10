// Makes a store brief from a Shopify store's public catalog, by hand (before the Builder flow has a button for it).
// No model is used. Prints counts and the fix-up report, never the store's long text. Saves nothing to the database.
//
//   npx tsx scripts/import-shopify.mts --url https://example.com.au --owner-confirmed "<who confirmed>" --out ../appnomics-runner/briefs/store-<name>.json
//   --private-test "<who>" instead of --owner-confirmed for a store whose owner has not been asked (the brief is marked private).
// Then build it with the store pack, and copy the pictures in with scripts/import-work-images.mts <app folder> <brief file>.
import { writeFile } from "node:fs/promises";
import { readShopifyStore, shopifyToStoreBrief } from "../src/lib/builder/shopify-import";
import type { Consent } from "../src/lib/builder/import-to-brief";

const arg = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i > -1 ? process.argv[i + 1] : undefined; };
const url = arg("url");
const out = arg("out");
const owner = arg("owner-confirmed");
const test = arg("private-test");
if (!url || !out || (!owner && !test)) {
  console.error("Usage: scripts/import-shopify.mts --url <https://...> --out <file.json> (--owner-confirmed <who> | --private-test <who>)");
  process.exit(1);
}
if (!/\/briefs\/store-[\w.-]+\.json$/.test(out)) throw new Error("Save store briefs as briefs/store-<name>.json in the runner, which git ignores.");
const consent: Consent = owner ? { ownerConfirmed: true, confirmedBy: owner } : { privateTest: true, by: test! };

const started = Date.now();
const cat = await readShopifyStore(url);
const { brief, notFound, fixups } = shopifyToStoreBrief(cat, consent);
await writeFile(out, JSON.stringify(brief, null, 2) + "\n");
const products = cat.products;
console.log(JSON.stringify({
  saved: out,
  store: cat.shop.name,
  currency: (brief.locale as { currency: string }).currency,
  country: (brief.locale as { country_name: string | null }).country_name,
  counts: {
    products: products.length,
    variants: products.reduce((n, p) => n + p.variants.length, 0),
    withPhoto: products.filter((p) => p.images.length).length,
    collections: cat.collections.length,
    categories: (brief.categories as string[]).length,
  },
  fixups: fixups.map((f) => `${f.what}: ${f.items.length} (${f.items.slice(0, 5).join("; ")}${f.items.length > 5 ? "; …" : ""})`),
  notFound,
  warnings: cat.warnings,
  seconds: Math.round((Date.now() - started) / 100) / 10,
}, null, 2));
