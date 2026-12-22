import { ImportError, MAX_BYTES } from "./safe-fetch";

type RenderedPage = { url: string; html: string };

/** Render only through the separately isolated renderer, never inside the Builder process. */
export async function renderSite(url: string, signal?: AbortSignal): Promise<RenderedPage | null> {
  const endpoint = process.env.SITE_RENDER_URL;
  const secret = process.env.SITE_RENDER_SECRET;
  if (!endpoint && !secret) return null;
  if (!endpoint || !secret) throw new ImportError("The website renderer is not configured correctly.");

  let target: URL;
  try { target = new URL(endpoint); } catch { throw new ImportError("The website renderer is not configured correctly."); }
  const local = target.hostname === "localhost" || target.hostname === "127.0.0.1" || target.hostname === "[::1]";
  if (target.username || target.password || (target.protocol !== "https:" && !(local && target.protocol === "http:"))) {
    throw new ImportError("The website renderer is not configured correctly.");
  }

  let response: Response;
  try {
    response = await fetch(target, {
      method: "POST",
      redirect: "error",
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(25_000)]) : AbortSignal.timeout(25_000),
      headers: { "content-type": "application/json", authorization: `Bearer ${secret}` },
      body: JSON.stringify({ url }),
    });
  } catch {
    throw new ImportError("I could not reach the website renderer. Please try again.");
  }
  if (!response.ok || !response.body) throw new ImportError("I could not render that website. Please try again.");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_BYTES * 2) {
      await reader.cancel();
      throw new ImportError("The rendered website is too large to read.");
    }
    chunks.push(value);
  }
  let value: unknown;
  try { value = JSON.parse(new TextDecoder().decode(Buffer.concat(chunks))); } catch { throw new ImportError("The website renderer gave an invalid response."); }
  if (!value || typeof value !== "object" || !("url" in value) || !("html" in value) ||
      typeof value.url !== "string" || typeof value.html !== "string" ||
      Buffer.byteLength(value.html) > MAX_BYTES) {
    throw new ImportError("The website renderer gave an invalid response.");
  }
  let original: URL;
  let rendered: URL;
  try {
    original = new URL(url);
    rendered = new URL(value.url);
  } catch {
    throw new ImportError("The website renderer gave an invalid address.");
  }
  if (rendered.origin !== original.origin || rendered.username || rendered.password) {
    throw new ImportError("The website renderer gave an invalid address.");
  }
  return { url: rendered.toString(), html: value.html };
}
