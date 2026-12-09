"use strict";
// The shell-check page (desktop/sw-test.html) is a diagnostic for the FreeBSD shell: its script and the
// worker must at least parse, and the worker must answer only its own made-up address.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const dir = path.join(__dirname, "..", "desktop");

test("the page script and the worker parse", () => {
  const html = fs.readFileSync(path.join(dir, "sw-test.html"), "utf8");
  const script = html.match(/<script>([\s\S]*)<\/script>/)[1];
  assert.doesNotThrow(() => new vm.Script(script));
  assert.doesNotThrow(() => new vm.Script(fs.readFileSync(path.join(dir, "sw-test-worker.js"), "utf8")));
});

test("the worker answers its ping address and nothing else", async () => {
  const listeners = {};
  const sandbox = {
    self: { addEventListener: (name, fn) => { listeners[name] = fn; }, skipWaiting() {}, clients: { claim: async () => {} } },
    URL, Response,
  };
  vm.runInNewContext(fs.readFileSync(path.join(dir, "sw-test-worker.js"), "utf8"), sandbox);
  const ask = pathname => {
    let answer = null;
    listeners.fetch({ request: { url: `http://127.0.0.1:3000${pathname}` }, respondWith: r => { answer = r; } });
    return answer;
  };
  assert.equal(await ask("/desktop/sw-test-ping").text(), "pong from the service worker");
  assert.equal(ask("/desktop/browser-home.html"), null, "other requests go through untouched");
});

test("the guide names the page", () => {
  const doc = fs.readFileSync(path.join(__dirname, "..", "docs", "freebsd", "SHELL-CHECK.md"), "utf8");
  assert.match(doc, /\/desktop\/sw-test\.html/);
});
