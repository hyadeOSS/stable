"use strict";
// The updater refuses any symbolic link in the release ZIP ("Update entry is not a regular file"),
// so a link committed by mistake (npm makes them in node_modules/.bin on Linux and macOS) stops
// every update. Nothing tracked by git may be one.
const test = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const path = require("node:path");

test("no symbolic link is tracked in the repository", t => {
  const root = path.join(__dirname, "..");
  const r = spawnSync("git", ["ls-files", "-s"], { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (r.error || r.status !== 0) return t.skip("not a git checkout");
  const links = r.stdout.split("\n").filter(line => line.startsWith("120000 ")).map(line => line.split("\t")[1]);
  assert.deepEqual(links, [], `symbolic links break the updater: ${links.join(", ")}`);
});
