import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

test("the browser user has no network route or access to the service environment", { skip: process.platform !== "linux" }, () => {
  const script = `
    const fs = require("node:fs");
    const lines = fs.readFileSync("/proc/net/route", "utf8").trim().split("\\n");
    if (lines.length !== 1) process.exit(1);
    try { fs.readFileSync("/proc/1/environ"); process.exit(2); }
    catch (e) { if (e.code !== "EACCES" && e.code !== "EPERM") process.exit(3); }
  `;
  const child = spawnSync("setpriv", [
    "--reuid=renderer", "--regid=renderer", "--init-groups",
    "unshare", "--user", "--map-root-user", "--net", "--pid", "--fork", "--kill-child", process.execPath, "-e", script,
  ], { env: { PATH: "/usr/bin:/bin", HOME: "/home/renderer" }, encoding: "utf8" });
  assert.equal(child.status, 0, child.stderr);
});
