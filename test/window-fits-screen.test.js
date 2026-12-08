const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const html = fs.readFileSync(path.join(__dirname, "..", "desktop", "com.hyadeos.desktop.html"), "utf8");

test("windows never come out bigger than the screen (default 1048x600 on a 1024-pixel screen)", () => {
  // Rule in the desktop's own CSS; checked in a real browser at 1024x768 and 800x600 when it was added.
  assert.match(html, /\.popup:not\(\.maximized\)\s*\{\s*max-width:\s*calc\(100vw - 16px\);\s*max-height:\s*calc\(100vh - 68px\);\s*\}/);
  // The 68px must stay in step with the reserved top gap (12) + taskbar height (48) + 8.
  const top = Number(/const RESERVED_TOP = (\d+);/.exec(html)[1]);
  const bar = Number(/const TASKBAR_H = (\d+);/.exec(html)[1]);
  assert.equal(top + bar + 8, 68);
});
