const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const H = require("../desktop/assets/holidays.js");

const root = path.join(__dirname, "..");
const read = rel => fs.readFileSync(path.join(root, rel), "utf8");
const on = (y, m, d) => H.holidayFor(new Date(y, m - 1, d));

test("Easter is worked out right for known years", () => {
  assert.deepEqual(H.easter(2024), { month: 3, day: 31 });
  assert.deepEqual(H.easter(2025), { month: 4, day: 20 });
  assert.deepEqual(H.easter(2026), { month: 4, day: 5 });
  assert.deepEqual(H.easter(2027), { month: 3, day: 28 });
  assert.deepEqual(H.easter(2028), { month: 4, day: 16 });
});

test("moving holidays follow Easter and the weekday rules", () => {
  assert.equal(on(2026, 4, 5).id, "easter");
  assert.equal(on(2026, 4, 6).id, "easter-monday");
  assert.equal(on(2026, 2, 17).id, "carnival", "Shrove Tuesday is 47 days before Easter");
  assert.equal(on(2027, 2, 9).id, "carnival");
  assert.equal(on(2026, 5, 10).id, "mothers-day", "second Sunday of May");
  assert.equal(on(2027, 5, 9).id, "mothers-day");
  assert.equal(on(2027, 3, 29).id, "easter-monday", "Easter in March");
});

test("fixed holidays are found, ordinary days are not", () => {
  for (const [m, d, id] of [[1, 1, "new-year"], [2, 14, "valentine"], [4, 25, "liberation"], [8, 15, "ferragosto"], [10, 31, "halloween"], [12, 25, "christmas"], [12, 31, "new-years-eve"]]) {
    assert.equal(on(2026, m, d).id, id);
  }
  assert.equal(on(2026, 7, 20), null);
  assert.equal(on(2026, 9, 9), null);
});

test("every holiday has both languages, colours, a known shape and a date, and no two share a day in a year", () => {
  const shapes = new Set(["fireworks", "stars", "confetti", "hearts", "dots", "pi", "eggs", "leaves", "pumpkins", "snow"]);
  const ids = new Set();
  for (const h of H.HOLIDAYS) {
    assert.ok(!ids.has(h.id), h.id); ids.add(h.id);
    assert.ok(shapes.has(h.shape), h.id + " shape");
    assert.ok(h.colors.length >= 3, h.id + " colours");
    for (const l of ["en", "it"]) assert.ok(h[l] && h[l].name && h[l].hi, h.id + " " + l);
    assert.ok(H.dateOf(h, 2026), h.id + " date");
  }
  for (const year of [2025, 2026, 2027, 2028, 2030]) {
    const seen = new Map();
    for (const h of H.HOLIDAYS) { const d = H.dateOf(h, year), key = d.month + "-" + d.day; assert.ok(!seen.has(key), `${year}: ${h.id} and ${seen.get(key)} on the same day`); seen.set(key, h.id); }
  }
});

test("the greeting follows the language, English for the rest", () => {
  const c = H.byId("christmas");
  assert.equal(H.textFor(c, "it").hi, "Buon Natale!");
  assert.equal(H.textFor(c, "it-IT").hi, "Buon Natale!");
  assert.equal(H.textFor(c, "fr").hi, "Merry Christmas!");
  assert.equal(H.textFor(c).hi, "Merry Christmas!");
});

test("with reduced motion nothing is drawn, and play never needs a page", () => {
  const stop = H.play(H.byId("christmas"), { reduced: true });
  assert.equal(typeof stop, "function");
  stop();
});

test("watch follows the clock: starts at midnight, stops at the next one, and speaks only on a change", () => {
  let now = new Date(2026, 11, 23, 23, 59, 59);
  const said = [];
  const w = H.watch(h => said.push(h ? h.id : null), { now: () => now });
  try {
    assert.deepEqual(said, [null], "an ordinary day");
    now = new Date(2026, 11, 24, 0, 0, 0); w.check();
    now = new Date(2026, 11, 24, 12, 0, 0); w.check();
    now = new Date(2026, 11, 24, 23, 59, 59); w.check();
    assert.deepEqual(said, [null, "christmas-eve"], "the whole day, said once");
    now = new Date(2026, 11, 25, 0, 0, 0); w.check();
    now = new Date(2026, 11, 27, 0, 0, 0); w.check();
    now = new Date(2026, 11, 31, 23, 59, 59); w.check();
    now = new Date(2027, 0, 1, 0, 0, 0); w.check();
    now = new Date(2027, 0, 2, 0, 0, 0); w.check();
    assert.deepEqual(said, [null, "christmas-eve", "christmas", null, "new-years-eve", "new-year", null]);
  } finally { w.stop(); }
});

test("the desktop loads it, can switch it off in Settings, and the server accepts the setting", () => {
  const desktop = read("desktop/com.hyadeos.desktop.html");
  assert.match(desktop, /<script src="\/desktop\/assets\/holidays\.js"><\/script>/);
  assert.match(desktop, /classList\.toggle\('no-holidays', st\.holidayEggs === false\)/);
  assert.match(desktop, /getElementById\('clockBtn'\)\.addEventListener/);
  assert.match(desktop, /H\.watch\([^\n]*\{ now: desktopNow \}\)/, "uses the desktop's own time zone and manual time");
  assert.match(desktop, /H\.play\(wanted, \{ allDay: true, layer: -50 \}\)/, "all day, behind icons and windows");
  assert.match(read("desktop/apps/settings/assets/wallpaper.html"), /id="holidayEggs"/);
  assert.match(read("server.js"), /holidayEggs: v => typeof v === "boolean"/);
  assert.match(read("desktop/assets/locales/it.json"), /"settings\.wallpaper\.holiday-eggs"/);
});

test("the file is plain shapes: no gradients, no blur, no glow", () => {
  const src = read("desktop/assets/holidays.js");
  assert.doesNotMatch(src, /createLinearGradient|createRadialGradient|shadowBlur|filter\s*=|gradient\(/i);
});
