// Safari and Firefox need their own spelling of a few properties: none may be forgotten.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..", "desktop");
const pages = [...fs.readdirSync(root).filter(f => /^(browser-home|welcome|password.*)\.html$/.test(f)).map(f => path.join(root, f)),
  ...fs.readdirSync(path.join(root, "apps"), { recursive: true }).filter(f => /\.(html|css)$/.test(f)).map(f => path.join(root, "apps", f))];

test("blur works in Safari and sliders are styled in Firefox", () => {
  for (const file of pages) {
    const css = fs.readFileSync(file, "utf8");
    const name = path.relative(root, file);
    const count = pattern => (css.match(pattern) || []).length;
    assert.ok(count(/-webkit-backdrop-filter:/g) >= count(/(?<![-\w(])backdrop-filter:/g), `${name}: -webkit-backdrop-filter is missing`);
    if (css.includes("::-webkit-slider-thumb")) assert.ok(css.includes("::-moz-range-thumb"), `${name}: ::-moz-range-thumb is missing`);
  }
});
