// On the FreeBSD shell the Browser app shows pages through the proxy hub. A link that wants a new window
// (target="_blank", window.open) used to open a real window of the shell with an address nothing could load.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const read = file => fs.readFileSync(path.join(__dirname, "..", "desktop", file), "utf8");

test("the hub hands new-window links to the desktop", () => {
  const hub = read("sj-hub.html");
  assert.match(hub, /function hookNewWindows\(tab\)/);
  assert.match(hub, /closest\("a\[target\]"\)/);
  assert.match(hub, /win\.open = function/);
  assert.match(hub, /emit\(tab, "open-tab"/);
  assert.match(hub, /iframe\.addEventListener\("load", function \(\) \{ hookNewWindows\(tab\);/);
});

test("the desktop opens a new tab for it", () => {
  assert.match(read("com.hyadeos.desktop.html"), /name === 'open-tab'\) openUrlInBrowserTab\(detail\.url\)/);
});
