import { directionForFont, type DirectionName } from "./company-direction";
import { safeFetchCss, safeFetchHtml, type FetchDeps } from "./safe-fetch";
import { mostUsedFont, readBrand, stylesheetsOf, type SiteBrand } from "./site-brand";

/**
 * Sites an owner admires, read as a silent cue (RP, 22 Dec 2026). Code reads each site's fonts from its styles and maps them to
 * our library; the cue steers the direction and fonts Scout suggests. Scout never names the sites or describes their design, and
 * nothing of theirs is copied: no words, pictures, logo, layout or color.
 */
export type AdmiredLook = {
  direction: DirectionName;
  /** Library fonts only, never the other site's own. */
  fonts: { display?: string; headings?: string; body?: string };
};

/** The cue from the brands read: the direction most of them point to (the first one breaks a tie), with that site's library fonts. */
export function admiredFrom(brands: (SiteBrand | null)[]): AdmiredLook | null {
  const read = brands.flatMap((b) => {
    const head = b?.heading?.font ?? b?.body?.font;
    return head ? [{ direction: directionForFont(head), heading: b!.heading?.font ?? null, body: b!.body?.font ?? null }] : [];
  });
  if (!read.length) return null;
  const count = (d: DirectionName) => read.filter((r) => r.direction === d).length;
  const winner = read.reduce((best, r) => (count(r.direction) > count(best.direction) ? r : best), read[0]);
  const fonts: AdmiredLook["fonts"] = {};
  if (winner.heading) { fonts.display = winner.heading; fonts.headings = winner.heading; }
  if (winner.body && winner.body !== winner.heading) fonts.body = winner.body;
  return { direction: winner.direction, fonts };
}

/**
 * An admired site's fonts, read more widely than an owner's own site: stylesheets on any address (big sites keep theirs on a CDN),
 * and the most used font when no page or heading rule names one. Only fonts are used from it, never colors.
 */
export async function admiredBrand(html: string, pageUrl: string, deps: FetchDeps = {}): Promise<SiteBrand | null> {
  const { links, inline } = stylesheetsOf(html, pageUrl, { anyHost: true });
  const sheets = await Promise.all(links.map((l) => safeFetchCss(l, deps).catch(() => "")));
  const css = [inline, ...sheets].join("\n");
  const brand = readBrand(css);
  if (brand.heading || brand.body) return brand;
  const common = mostUsedFont(css);
  return common ? { ...brand, heading: common } : null;
}

export type ReadAdmired = (urls: string[]) => Promise<AdmiredLook | null>;

/** Reads the home page of up to three admired sites at once, within 15 seconds. Never throws: a site that cannot be read is left out. */
export const readAdmiredLook: ReadAdmired = async (urls) => {
  const deps: FetchDeps = { signal: AbortSignal.timeout(15_000) };
  const brands = await Promise.all(urls.slice(0, 3).map(async (url) => {
    try {
      const page = await safeFetchHtml(url, deps);
      return await admiredBrand(page.html, page.url, deps);
    } catch {
      return null;
    }
  }));
  return admiredFrom(brands);
};
