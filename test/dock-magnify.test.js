const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = file => fs.readFileSync(path.join(root, file), "utf8");

test("the server accepts dockMagnify only as a boolean style setting", () => {
  assert.match(read("server.js"), /dockMagnify: v => typeof v === "boolean" \? v : undefined/);
});

test("the dock magnifies by default and the setting can turn it off", () => {
  const desktop = read("desktop/com.hyadeos.desktop.html");
  assert.match(desktop, /body:not\(\.dock-no-magnify\) \.dock-icon:hover \{ transform: scale\(1\.15\)/);
  assert.match(desktop, /toggle\('dock-no-magnify', st\.dockMagnify === false\)/);
  const settings = read("desktop/apps/settings/assets/wallpaper.html");
  assert.match(settings, /id="dockMagnify"/);
  assert.match(settings, /style\.dockMagnify !== false/);
  assert.match(settings, /saveStyle\(\{ dockMagnify: e\.target\.checked \}\)/);
});
