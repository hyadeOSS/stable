const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const source = fs.readFileSync(path.join(root, "desktop", "assets", "network-ui.js"), "utf8");

// The module is a browser script: load it with a window that only translates (English text, {values} filled in).
function load() {
  const window = {
    hyadeOSI18n: { t: (key, fallback, params) => fallback.replace(/\{(\w+)\}/g, (m, k) => (params && k in params ? params[k] : m)) },
  };
  vm.runInNewContext(source, { window, hyadeOSI18n: window.hyadeOSI18n, document: {}, console });
  return window.hyadeOSNetwork;
}

test("the list drops empty names and Windows BSSID leftovers, merges duplicates, joined network first", () => {
  const ui = load();
  const list = ui.cleanNetworks([
    { ssid: "Casa", signal: 40 }, { ssid: "", signal: 99 }, { ssid: "  ", signal: 99 }, { ssid: "ab", signal: 99 },
    { ssid: "Casa", signal: 80 }, { ssid: "Ufficio", signal: 60 }, { ssid: "Hotel", signal: 20, connected: true }, null,
  ]);
  assert.deepEqual([...list.map(n => n.ssid)], ["Hotel", "Casa", "Ufficio"]);
  assert.equal(list[1].signal, 80);
});

test("every failure code has its own words and an unknown one still gets a sentence", () => {
  const ui = load();
  const codes = ["NO_RADIO", "NO_SETUP", "TIMEOUT", "BAD_PASSWORD", "NEEDS_PASSWORD", "INVALID", "CANCELED", "UNSUPPORTED", "TOO_MANY", "OFFLINE"];
  const texts = new Set(codes.map(code => ui.errorText({ code })));
  assert.equal(texts.size, codes.length);
  assert.match(ui.errorText({ code: "WHATEVER" }), /Wi-Fi failed/);
});

test("the status line says what hyadeOS is doing, then what the connection is", () => {
  const ui = load();
  const base = { available: true, radio: true, op: "idle", target: "", phase: "", connected: "", ip: "", internet: "unknown" };
  assert.match(ui.statusLine({ ...base, op: "scanning" }, ""), /Looking for networks/);
  assert.match(ui.statusLine({ ...base, op: "connecting", target: "Casa", phase: "associating" }, " (4 s)"), /Connecting to Casa… \(4 s\)/);
  assert.match(ui.statusLine({ ...base, op: "connecting", target: "Casa", phase: "dhcp" }, ""), /Getting an address/);
  assert.match(ui.statusLine({ ...base, op: "connecting", target: "Casa", phase: "verifying" }, ""), /Checking the connection/);
  assert.match(ui.statusLine({ ...base, available: false }, ""), /not available/);
  assert.match(ui.statusLine({ ...base, radio: false }, ""), /Wi-Fi is off/);
  assert.match(ui.statusLine({ ...base, connected: "Casa", ip: "10.0.0.5", internet: "online" }, ""), /Connected to Casa · 10\.0\.0\.5/);
  assert.match(ui.statusLine({ ...base, connected: "Casa", internet: "offline" }, ""), /Internet does not answer/);
  assert.match(ui.statusLine({ ...base, connected: "Casa", internet: "captive" }, ""), /sign-in page/);
  assert.match(ui.statusLine(base, ""), /Not connected/);
});

test("the interface is built with the DOM only: no innerHTML, no inline handlers, no eval", () => {
  assert.doesNotMatch(source, /innerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function/);
});

test("the Control Panel and Settings use the shared interface and no longer carry their own Wi-Fi code", () => {
  const desktop = fs.readFileSync(path.join(root, "desktop", "com.hyadeos.desktop.html"), "utf8");
  const settings = fs.readFileSync(path.join(root, "desktop", "apps", "settings", "assets", "wifi.html"), "utf8");
  assert.match(desktop, /assets\/network-ui\.js/);
  assert.match(desktop, /hyadeOSNetwork\.mount\(document\.getElementById\("wifiList"\)/);
  assert.doesNotMatch(desktop, /\/api\/system\/networks|\/api\/system\/connect-wifi/);
  assert.match(settings, /hyadeOSNetwork\.mount/);
  assert.doesNotMatch(settings, /innerHTML|\/api\/system\/networks|\/api\/system\/connect-wifi|\$\{net\.ssid\}/);
});

test("the tray icon pulses while hyadeOS works, and not for people who asked for less motion", () => {
  assert.match(source, /@media \(prefers-reduced-motion: reduce\) \{ \.nu-pulse \{ animation: none/);
  const desktop = fs.readFileSync(path.join(root, "desktop", "com.hyadeos.desktop.html"), "utf8");
  assert.match(desktop, /classList\.toggle\("nu-pulse", snap\.op !== "idle"\)/);
});
