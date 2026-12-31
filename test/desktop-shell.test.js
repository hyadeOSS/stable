// The desktop, lock and login pages: the clock, the accent, the words of the kernel, dialogs and the lock.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const read = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const desktop = read("desktop/com.hyadeos.desktop.html");
const lock = read("lockscreen/com.hyadeos.lockscreen.html");
const login = read("loginui/com.hyadeos.loginui.html");

function storage(values) {
  const map = new Map(Object.entries(values));
  return { getItem: k => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: k => map.delete(k) };
}
function calendarCore(values) {
  const localStorage = storage(values);
  const sandbox = { localStorage, Date, Intl, Math, Number, String, console };
  sandbox.window = sandbox.self = sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(read("desktop/assets/calendar-core.js") + "\n;this.core = typeof CalendarCore !== 'undefined' ? CalendarCore : window.CalendarCore;", sandbox);
  return { core: sandbox.core, localStorage };
}

test("wallClock follows the time zone picked in Settings, counted from UTC", () => {
  const { core } = calendarCore({ timezoneOffset: "9", timezoneOffsetV2: "1" });
  const shown = core.wallClock().getTime() - Date.now();
  assert.ok(Math.abs(shown - 9 * 3600000) < 2000);
});

test("a time zone saved by an older version is dropped once", () => {
  const { localStorage } = calendarCore({ timezoneOffset: "-1" });
  assert.strictEqual(localStorage.getItem("timezoneOffset"), null);
  assert.notStrictEqual(localStorage.getItem("timezoneOffsetV2"), null);
});

test("desktop, lock and login screens read the same clock", () => {
  for (const page of [desktop, lock, login]) {
    assert.match(page, /CalendarCore\.wallClock\(\)/);
    assert.doesNotMatch(page, /hour12: false/);
  }
});

test("the texts of dialogs and notifications are never read as markup", () => {
  const start = desktop.indexOf("function openDialogWindow");
  assert.ok(start > 0);
  const body = desktop.slice(start, desktop.indexOf("\n    }\n", start));
  assert.doesNotMatch(body, /innerHTML\s*=\s*`[^`]*\$\{(title|message|text|confirmText|cancelText)/);
  assert.match(body, /textContent = /);
});

test("the lock survives a reload and only the lock screen can lift it", () => {
  assert.match(desktop, /LOCK_KEY = 'hyadeosLocked'/);
  assert.match(desktop, /sessionStorage\.setItem\(LOCK_KEY/);
  assert.match(desktop, /sessionStorage\.getItem\('hyadeosLocked'\)/);
  assert.match(lock, /postMessage\(\{ type: 'lockscreen-unlocked' \}, window\.location\.origin\)/);
  assert.match(lock, /window\.parent === window && e\.code === 'Space'/);
});

test("an ended session leads to a page the kernel serves", () => {
  for (const page of [desktop, lock]) assert.match(page, /location\.replace\('\/loginui\/com\.hyadeos\.loginui\.html'\)/);
});

test("deleting from the desktop uses the trash and dropping a file keeps the one already there", () => {
  assert.match(desktop, /postJson\('\/api\/system\/files\/trash'/);
  assert.match(desktop, /upload-raw\?[^`'"]*conflict=rename|conflict=rename/);
});

test("every blur has its -webkit- twin, for Safari and WebKit kiosks", () => {
  for (const file of ["desktop/com.hyadeos.desktop.html", "desktop/assets/desktop-extras.js", "desktop/assets/desktop-widgets.js", "lockscreen/com.hyadeos.lockscreen.html"]) {
    const text = read(file).replace(/@supports[^{]*\{/g, "");
    const plain = text.match(/(?<![-\w])backdrop-filter\s*:/g) || [], prefixed = text.match(/-webkit-backdrop-filter\s*:/g) || [];
    assert.ok(prefixed.length >= plain.length, `${file}: ${prefixed.length} of ${plain.length}`);
  }
});

test("the start-up animation does not hold the icons still: magnifying on hover keeps working", () => {
  const page = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "desktop", "com.hyadeos.desktop.html"), "utf8");
  const animations = page.match(/animation: iconPop[^;]*;/g);
  assert.ok(animations.length >= 2);
  for (const rule of animations) assert.match(rule, /backwards;$/);
});
