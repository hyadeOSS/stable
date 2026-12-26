// The names of apps and rules come from outside the system: the pages that list them add them as text, never as HTML.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

for (const page of ["apps.html", "manage-rules.html"]) {
  test(`${page} writes names as text`, () => {
    const source = fs.readFileSync(path.join(__dirname, "../desktop/apps/settings/assets", page), "utf8");
    // Only a fixed text between quotes may be written as HTML.
    assert.doesNotMatch(source, /innerHTML\s*\+?=(?!\s*'[^'\n]*';)|outerHTML|insertAdjacentHTML|document\.write/);
    assert.match(source, /textContent/);
  });
}
