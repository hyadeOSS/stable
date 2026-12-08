const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

// Runs just the Accessibility block of desktop/assets/i18n.js against a small fake browser.
const source = fs.readFileSync(path.join(__dirname, "..", "desktop", "assets", "i18n.js"), "utf8");
const start = source.indexOf("// Accessibility (Settings");
const end = source.indexOf("\n(function () {\n  const ATTRIBUTES");
assert.ok(start >= 0 && end > start, "Accessibility block not found in i18n.js");
const block = source.slice(start, end);

function browser({ renderer, noWebgl = false, saved } = {}) {
  const store = new Map();
  if (saved !== undefined) store.set("hyadeosA11y", JSON.stringify(saved));
  const classes = new Set();
  const root = { classList: { toggle: (name, on) => (on ? classes.add(name) : classes.delete(name)) }, appendChild() {} };
  let contexts = 0;
  const gl = {
    RENDERER: 1, getExtension: n => (n === "WEBGL_debug_renderer_info" ? { UNMASKED_RENDERER_WEBGL: 2 } : null),
    getParameter: () => renderer,
  };
  const win = {};
  win.top = win;
  win.matchMedia = () => ({ matches: false, media: "" });
  win.addEventListener = () => {};
  const sandbox = {
    window: win,
    localStorage: { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) },
    document: {
      documentElement: root, head: root, body: null, addEventListener() {},
      createElement: () => ({ getContext: () => { contexts++; return noWebgl ? null : gl; }, id: "", textContent: "" }),
      querySelectorAll: () => [],
    },
  };
  vm.runInNewContext(block, sandbox);
  return { classes, api: win.hyadeOSA11y, store, contexts: () => contexts, win };
}

test("software renderers are recognised, real GPUs are not", () => {
  const { api } = browser({ renderer: "x" });
  for (const name of ["llvmpipe (LLVM 15.0.7, 256 bits)", "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device))", "Microsoft Basic Render Driver", "Mesa softpipe", ""]) {
    assert.equal(api.isSoftwareRenderer(name), true, name);
  }
  for (const name of ["ANGLE (Intel, Intel(R) HD Graphics 620 Direct3D11)", "NVIDIA GeForce GTX 1650", "Apple M2", "AMD Radeon RX 580"]) {
    assert.equal(api.isSoftwareRenderer(name), false, name);
  }
});

test("no graphics card: Reduce motion turns on by itself", () => {
  const b = browser({ renderer: "llvmpipe (LLVM 15)" });
  assert.ok(b.classes.has("a11y-motion"));
  assert.equal(b.api.effective().reduceMotionAuto, true);
  assert.equal(b.win.matchMedia("(prefers-reduced-motion: reduce)").matches, true);
  assert.equal(b.store.get("hyadeosGpu"), "soft"); // remembered: the graphics context is asked only once
});

test("a real GPU: nothing changes", () => {
  const b = browser({ renderer: "ANGLE (Intel, Intel(R) UHD Graphics 630 Direct3D11)" });
  assert.ok(!b.classes.has("a11y-motion"));
  assert.equal(b.win.matchMedia("(prefers-reduced-motion: reduce)").matches, false);
});

test("no graphics context at all counts as software drawing", () => {
  assert.ok(browser({ noWebgl: true }).classes.has("a11y-motion"));
});

test("the person's own choice wins, on or off", () => {
  const off = browser({ renderer: "llvmpipe", saved: { reduceMotion: false } });
  assert.ok(!off.classes.has("a11y-motion"));
  assert.equal(off.contexts(), 0, "no graphics context needed when the choice is saved");
  const on = browser({ renderer: "NVIDIA GeForce", saved: { reduceMotion: true } });
  assert.ok(on.classes.has("a11y-motion"));
});

test("only Reduce motion is automatic: transparency is never turned on by itself", () => {
  const b = browser({ renderer: "llvmpipe" });
  assert.ok(!b.classes.has("a11y-solid"));
});

test("the remembered answer is used without asking again", () => {
  const b = browser({ renderer: "NVIDIA" });
  b.store.set("hyadeosGpu", "soft");
  b.api.apply();
  assert.ok(b.classes.has("a11y-motion"));
});
