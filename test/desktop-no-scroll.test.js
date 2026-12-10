// The desktop page is overflow:hidden but can still be pushed up by a frame that takes the focus while it
// closes (Ctrl+W on a tab that is still loading); the task bar sits at the bottom of the page and goes up with it.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const html = fs.readFileSync(path.join(__dirname, "..", "desktop", "com.hyadeos.desktop.html"), "utf8");

test("the desktop puts itself back when something scrolls it", () => {
  assert.match(html, /function keepDesktopStill\(\)/);
  assert.match(html, /window\.addEventListener\('scroll', keepDesktopStill\)/);
  assert.match(html, /root\.scrollTo\(0, 0\)/);
});

test("closing a browser tab also puts the page back", () => {
  const close = html.slice(html.indexOf("function closeBrowserTab("), html.indexOf("function closeBrowserTabs("));
  assert.match(close, /requestAnimationFrame\(keepDesktopStill\)/);
});
