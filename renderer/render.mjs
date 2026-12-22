import { chromium } from "playwright-core";
import { fetchPublic, resolvePublic } from "./public-fetch.mjs";

const MAX_REQUESTS = 40;
const MAX_TOTAL_BYTES = 10_000_000;
const MAX_HTML_BYTES = 1_500_000;

export async function render(raw) {
  const signal = AbortSignal.timeout(20_000);
  const { url } = await resolvePublic(raw, undefined, signal);
  url.hash = "";
  const origin = url.origin;
  const browser = await chromium.launch({
    executablePath: "/app/chromium-isolated",
    headless: true,
    timeout: 10_000,
    env: { PATH: "/usr/bin:/bin", HOME: "/home/renderer", LANG: "C.UTF-8" },
  });
  const stop = () => {
    void browser.close().catch(() => console.error("Could not close the timed-out browser."));
  };
  signal.addEventListener("abort", stop, { once: true });
  try {
    signal.throwIfAborted();
    const context = await browser.newContext({ serviceWorkers: "block", acceptDownloads: false });
    const page = await context.newPage();
    let requests = 0;
    let total = 0;
    await context.route("**/*", async (route) => {
      const req = route.request();
      if (++requests > MAX_REQUESTS || req.method() !== "GET" ||
          !["document", "script", "xhr", "fetch"].includes(req.resourceType())) {
        await route.abort();
        return;
      }
      try {
        const res = await fetchPublic(req.url(), origin, signal);
        total += res.body.length;
        if (total > MAX_TOTAL_BYTES) throw new Error("Website resources are too large");
        await route.fulfill(res);
      } catch {
        await route.abort();
      }
    });
    await page.goto(url.toString(), { waitUntil: "domcontentloaded", timeout: 15_000 });
    await page.waitForLoadState("networkidle", { timeout: 3_000 }).catch(() => {});
    await page.waitForTimeout(500);
    const html = await page.content();
    if (Buffer.byteLength(html) > MAX_HTML_BYTES) throw new Error("Rendered page is too large");
    if (new URL(page.url()).origin !== origin) throw new Error("Website redirected to another origin");
    return { url: page.url(), html };
  } finally {
    signal.removeEventListener("abort", stop);
    await browser.close();
  }
}
