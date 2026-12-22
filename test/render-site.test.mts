import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { renderSite } from "../src/lib/builder/render-site";

const originalUrl = process.env.SITE_RENDER_URL;
const originalSecret = process.env.SITE_RENDER_SECRET;
const originalFetch = globalThis.fetch;
try {
  delete process.env.SITE_RENDER_URL;
  delete process.env.SITE_RENDER_SECRET;
  assert.equal(await renderSite("https://example.com/"), null);

  process.env.SITE_RENDER_URL = "http://127.0.0.1:8080/render";
  process.env.SITE_RENDER_SECRET = randomBytes(32).toString("base64");
  globalThis.fetch = async () => Response.json({ url: "https://example.com/", html: "<p>Rendered</p>" });
  assert.equal((await renderSite("https://example.com/"))?.html, "<p>Rendered</p>");

  globalThis.fetch = async () => Response.json({ url: "https://other.example/", html: "<p>Wrong site</p>" });
  await assert.rejects(renderSite("https://example.com/"), /invalid address/);
  globalThis.fetch = async () => new Response("unavailable", { status: 503 });
  await assert.rejects(renderSite("https://example.com/"), /could not render/);
  process.env.SITE_RENDER_URL = "http://example.com/render";
  await assert.rejects(renderSite("https://example.com/"), /not configured correctly/);
  console.log("PASS renderer configuration, response validation, and errors");
} finally {
  globalThis.fetch = originalFetch;
  if (originalUrl === undefined) delete process.env.SITE_RENDER_URL;
  else process.env.SITE_RENDER_URL = originalUrl;
  if (originalSecret === undefined) delete process.env.SITE_RENDER_SECRET;
  else process.env.SITE_RENDER_SECRET = originalSecret;
}
