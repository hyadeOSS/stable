#!/usr/bin/env node
// Scramjet's scramjet.js uses the regular expression "modifiers" syntax (?i:url), new in 2025.
// The WebKit in the FreeBSD shell (surf) rejects it with "Invalid regular expression: unrecognized
// character after (?", so the whole script fails to run. `(?i:url)` and `[uU][rR][lL]` match the same
// text, so the file is patched when it is copied from npm (see desktop/assets/vendor/scramjet/README.md).
//
//   node tools/patch-scramjet.js [path/to/scramjet.js]     patches in place, safe to run again
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const MODIFIER_GROUP = /\(\?[imsx-]+:/;

function patchScramjet(source) {
  return source.split("(?i:url)").join("[uU][rR][lL]");
}

module.exports = { patchScramjet, MODIFIER_GROUP };

if (require.main === module) {
  const file = process.argv[2] || path.join(__dirname, "..", "desktop", "assets", "vendor", "scramjet", "scramjet.js");
  const before = fs.readFileSync(file, "utf8");
  const after = patchScramjet(before);
  if (MODIFIER_GROUP.test(after)) {
    console.error("scramjet.js still has a regular expression modifier group: patch it by hand.");
    process.exit(1);
  }
  if (after !== before) fs.writeFileSync(file, after);
  console.log(after === before ? "already patched" : "patched");
}
