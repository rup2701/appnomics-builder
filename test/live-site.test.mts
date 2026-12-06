import assert from "node:assert/strict";
import { framePath } from "../src/components/builder/LiveSiteView";

// The live frame only opens pages of the site itself: a path typed in the address bar, never another site.
const base = "https://general-creative-services.appnomics.live";
assert.equal(framePath(base, "/"), `${base}/`);
assert.equal(framePath(base, ""), `${base}/`);
assert.equal(framePath(`${base}/`, "/gallery"), `${base}/gallery`);
assert.equal(framePath(base, "/services#closing"), `${base}/services#closing`);
assert.equal(framePath(base, "//evil.example/x"), `${base}/`, "a protocol-relative address is not a page of the site");
assert.equal(framePath(base, "javascript:alert(1)"), `${base}/`);
assert.equal(framePath(base, "https://evil.example"), `${base}/`);
console.log("PASS the live frame opens only pages of the site");
console.log("all passed");
