import { test } from "node:test";
import assert from "node:assert/strict";
import { publicAddress, resolvePublic, fetchPublic } from "../public-fetch.mjs";

test("private, mapped and special addresses are never public", () => {
  for (const address of ["127.0.0.1", "10.1.1.1", "169.254.169.254", "100.64.0.1", "192.0.0.1", "198.18.0.1", "::1", "fc00::1", "::ffff:7f00:1", "64:ff9b::a00:1"]) {
    assert.equal(publicAddress(address), false, address);
  }
  assert.equal(publicAddress("8.8.8.8"), true);
});

test("all DNS answers must be public and a public IPv4 is pinned", async () => {
  await assert.rejects(resolvePublic("https://example.com/", async () => [
    { address: "8.8.8.8", family: 4 },
    { address: "127.0.0.1", family: 4 },
  ]));
  const result = await resolvePublic("https://example.com/", async () => [{ address: "8.8.8.8", family: 4 }]);
  assert.equal(result.address, "8.8.8.8");
  await assert.rejects(resolvePublic("http://127.0.0.1/"));
  await assert.rejects(resolvePublic("http://example.com:8080/"));
});

test("cross-site requests are refused before any network request", async () => {
  await assert.rejects(fetchPublic("https://other.invalid/script.js", "https://example.com", AbortSignal.timeout(100)), /Cross-site/);
});

test("DNS lookup respects the render deadline", async () => {
  const timer = setTimeout(() => {}, 1000);
  try {
    await assert.rejects(resolvePublic("https://example.com/", () => new Promise(() => {}), AbortSignal.timeout(20)));
  } finally {
    clearTimeout(timer);
  }
});
