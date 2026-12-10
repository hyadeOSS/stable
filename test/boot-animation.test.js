"use strict";
// The startup screen: a sharp (vector) logo, and the "gather" animation instead of the old "pulse".
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = file => fs.readFileSync(path.join(root, file), "utf8");

for (const file of ["boot.html", "splash/boot.html"]) {
  test(`${file}: sharp logo and the gather animation (no pulse)`, () => {
    const html = read(file);
    assert.match(html, /icons\/stars\.svg/, "the logo is a vector, not a 64 px picture stretched");
    assert.doesNotMatch(html, /stars\.png/);
    assert.match(html, /<body data-anim="gather">/, "gather is the default");
    assert.match(html, /@keyframes pieceIn/);
    assert.doesNotMatch(html, /logoPulse/);
    assert.match(html, /requestedAnimation === 'pulse' \? 'gather'/, "a saved choice of pulse plays gather");
    assert.match(html, /prefers-reduced-motion: reduce[\s\S]*#bootGather \.piece/, "reduced motion stops it");
    const gather = html.slice(html.indexOf("#bootGather {"), html.indexOf("#bootOrbit {") > html.indexOf("#bootGather {") ? html.indexOf("#bootOrbit {") : html.indexOf("@media (prefers-reduced-motion"));
    assert.ok(gather.length > 200);
    assert.doesNotMatch(gather, /filter|drop-shadow/, "gather moves only opacity and transforms (cheap without a graphics card)");
  });
}

test("the two copies of the boot page stay the same apart from the Tauri host check", () => {
  const a = read("boot.html").split("\n"), b = read("splash/boot.html").split("\n");
  assert.equal(a.length, b.length);
  assert.ok(a.filter((line, i) => line !== b[i]).length <= 1);
});

test("the server offers gather, not pulse, and the default logo is the vector", () => {
  const server = read("server.js");
  assert.match(server, /BOOT_ANIMATIONS = \["fade", "zoom", "gather", "orbit"\]/);
  assert.match(server, /icons\/stars\.svg/);
  assert.match(read("launcher.js"), /bootAnimation \|\| 'gather'/);
  const lab = read("desktop/apps/settings/assets/lab.html");
  assert.doesNotMatch(lab, /value="pulse"/);
  assert.match(lab, /value="gather"/);
});

test("the logo files: a vector and a 512 px picture", () => {
  const svg = read("desktop/assets/icons/stars.svg");
  assert.equal((svg.match(/<path /g) || []).length, 3);
  const png = fs.readFileSync(path.join(root, "desktop/assets/icons/stars.png"));
  assert.equal(png.readUInt32BE(16), 512);
  assert.equal(png.readUInt32BE(20), 512);
});
