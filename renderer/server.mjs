import http from "node:http";
import { timingSafeEqual } from "node:crypto";
import { render } from "./render.mjs";

const secret = process.env.SITE_RENDER_SECRET;
if (!secret || Buffer.byteLength(secret) < 32) throw new Error("SITE_RENDER_SECRET must be set to at least 32 bytes");
let busy = false;

const server = http.createServer(async (req, res) => {
  const reply = (status, body) => {
    res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify(body));
  };
  if (req.method !== "POST" || req.url !== "/render") return reply(404, { error: "Not found" });
  const given = Buffer.from(req.headers.authorization ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return reply(401, { error: "Unauthorized" });
  if (busy) return reply(503, { error: "Renderer is busy" });
  busy = true;
  try {
    let size = 0;
    const chunks = [];
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 2048) return reply(413, { error: "Request is too large" });
      chunks.push(chunk);
    }
    let body;
    try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { return reply(400, { error: "Invalid request" }); }
    if (typeof body?.url !== "string" || body.url.length > 500) return reply(400, { error: "Invalid website address" });
    return reply(200, await render(body.url));
  } catch (error) {
    console.error("Site rendering failed:", error instanceof Error ? error.name : "unknown error");
    if (!res.headersSent) return reply(422, { error: "Could not render the website" });
  } finally {
    busy = false;
  }
});

server.requestTimeout = 10_000;
server.headersTimeout = 10_000;
server.listen(8080, "0.0.0.0");
