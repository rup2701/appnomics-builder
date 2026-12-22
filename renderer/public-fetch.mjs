import { lookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import ipaddr from "ipaddr.js";

const MAX_RESOURCE_BYTES = 3_000_000;

export function publicAddress(address) {
  if (!ipaddr.isValid(address)) return false;
  const parsed = ipaddr.process(address);
  if (parsed.range() !== "unicast") return false;
  if (parsed.kind() === "ipv4") {
    const [a, b] = parsed.octets;
    return !(a === 0 || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)));
  }
  return !parsed.match(ipaddr.parse("64:ff9b::"), 96);
}

export async function resolvePublic(raw, resolve = lookup, signal) {
  let url;
  try { url = new URL(raw); } catch { throw new Error("Invalid website address"); }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password ||
      (url.port && url.port !== "80" && url.port !== "443") ||
      !url.hostname.includes(".") || /(?:\.local|\.internal)$/i.test(url.hostname) ||
      ipaddr.isValid(url.hostname.replace(/^\[|\]$/g, ""))) {
    throw new Error("Only public website addresses are allowed");
  }
  signal?.throwIfAborted();
  const pending = resolve(url.hostname, { all: true });
  const addresses = signal ? await new Promise((accept, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    pending.then(accept, reject).finally(() => signal.removeEventListener("abort", abort));
    if (signal.aborted) abort();
  }) : await pending;
  if (!addresses.length || addresses.some(({ address }) => !publicAddress(address))) {
    throw new Error("Only public website addresses are allowed");
  }
  const ipv4 = addresses.find(({ family }) => family === 4);
  if (!ipv4) throw new Error("The website has no public IPv4 address");
  return { url, address: ipv4.address };
}

export async function fetchPublic(raw, origin, signal) {
  if (new URL(raw).origin !== origin) throw new Error("Cross-site requests are not allowed");
  const { url, address } = await resolvePublic(raw, lookup, signal);
  const request = url.protocol === "https:" ? https.request : http.request;
  return new Promise((resolve, reject) => {
    const req = request(url, {
      method: "GET",
      signal,
      agent: false,
      lookup: (_host, options, callback) => options.all
        ? callback(null, [{ address, family: 4 }])
        : callback(null, address, 4),
      headers: {
        "user-agent": "Mozilla/5.0 (compatible; AppnomicsImport/1.0; +https://appnomics.dev)",
        accept: "*/*",
        "accept-encoding": "identity",
      },
    }, (res) => {
      const chunks = [];
      let size = 0;
      res.on("data", (chunk) => {
        size += chunk.length;
        if (size > MAX_RESOURCE_BYTES) {
          res.destroy(new Error("Website resource is too large"));
        } else {
          chunks.push(chunk);
        }
      });
      res.on("error", reject);
      res.on("end", () => {
        const headers = {};
        for (const name of ["content-type", "location", "access-control-allow-origin"]) {
          if (typeof res.headers[name] === "string") headers[name] = res.headers[name];
        }
        resolve({ status: res.statusCode ?? 502, headers, body: Buffer.concat(chunks) });
      });
    });
    req.on("error", reject);
    req.end();
  });
}
