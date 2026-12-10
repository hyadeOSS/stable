"use strict";
// The welcome screen and the setup screens must stay light enough for a computer that draws without a graphics
// card (a VM): the intro is drawn on one canvas, not on hundreds of elements, and the heavy effects have a
// "lite" switch.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = file => fs.readFileSync(path.join(root, file), "utf8");

test("the welcome intro is drawn on one canvas, not on one element per star", () => {
  const html = read("desktop/welcome.html");
  assert.match(html, /<canvas id="particles"/);
  assert.doesNotMatch(html, /particle-star/, "no element per star any more");
  assert.doesNotMatch(html, /createElement\(['"]div['"]\)[\s\S]{0,200}numStars/, "no loop that builds hundreds of elements");
  assert.doesNotMatch(html, /backdrop-filter/, "no glass on the welcome screen");
  assert.doesNotMatch(html, /filter:\s*blur/, "no blur on the welcome screen");
});

test("the intro is skipped only on a real request for less motion, and measures its own speed", () => {
  const html = read("desktop/welcome.html");
  assert.match(html, /prefers-reduced-motion: reduce/);
  assert.match(html, /reduceMotionAuto/, "the automatic reduce-motion of a computer without a GPU does not skip it");
  assert.match(html, /hyadeosLite/, "a slow run is remembered for the next screens");
  assert.match(html, /playFinal\(\)/);
});

test("the setup screens have a light mode", () => {
  const css = read("desktop/assets/setup.css");
  const js = read("desktop/assets/setup.js");
  assert.doesNotMatch(css, /backdrop-filter\s*:\s*blur/);
  assert.match(js, /const COUNT = lite \?/);
  assert.match(js, /function fly\(/);
  assert.match(js, /reduceMotionAuto/);
  assert.match(js, /hyadeosLite", "1"/);
  assert.match(js, /classList\.add\("lite"\)/);
  assert.match(js, /hyadeosGpu/);
});

test("the screenshots are small files in a format every browser opens", () => {
  for (const name of ["oldmwos", "newmwos"]) {
    const file = path.join(root, "desktop/assets", name + ".webp");
    assert.ok(fs.statSync(file).size < 400 * 1024, `${name}.webp is under 400 KB`);
    assert.equal(fs.existsSync(path.join(root, "desktop/assets", name + ".png")), false, `${name}.png is gone`);
  }
  for (const page of ["welcome", "highlights"]) assert.doesNotMatch(read(`desktop/${page}.html`), /mwos\.png/);
});
