const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const server = fs.readFileSync(path.join(root, "server.js"), "utf8");
const page = fs.readFileSync(path.join(root, "desktop/license.html"), "utf8");

test("the server and the setup page use the same legal version", () => {
  const s = server.match(/const LEGAL_VERSION = "([^"]+)"/);
  const p = page.match(/const LEGAL_VERSION = '([^']+)'/);
  assert.ok(s && p, "LEGAL_VERSION missing");
  assert.equal(p[1], s[1]);
});

test("the accept route needs a session, checks the version and saves it", () => {
  const i = server.indexOf('app.post("/api/legal/accept"');
  assert.ok(i > 0);
  const body = server.slice(i, i + 500);
  assert.match(body, /requireAuthJson/);
  assert.match(body, /!== LEGAL_VERSION/);
  assert.match(body, /config\.legalAccepted = \{ version: LEGAL_VERSION/);
  assert.match(body, /saveConfig\(\)/);
});

test("the setup legal step links to the four documents that exist", () => {
  for (const doc of ["license", "terms", "privacy", "safety"]) {
    assert.ok(page.includes(`/desktop/legal/${doc}.html?from=setup`), doc);
    assert.ok(fs.existsSync(path.join(root, "desktop/legal", `${doc}.html`)), doc);
  }
});

test("the Next link is blocked until the box is ticked", () => {
  assert.match(page, /aria-disabled="true"/);
  assert.match(page, /if \(!accept\.checked\)/);
  assert.match(page, /fetch\('\/api\/legal\/accept'/);
});
