"use strict";
// lib/web-proxy.js: the service worker route, the Wisp upgrade gate and the limits on what it may reach.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");
const express = require("express");
const { client: wispClient } = require("@mercuryworkshop/wisp-js/client");
const wp = require("../lib/web-proxy");

const root = path.join(__dirname, "..");

async function start({ allowed = () => true, requireAuth = (req, res, next) => next() } = {}) {
  const app = express();
  app.use("/desktop", express.static(path.join(root, "desktop")));
  wp.configureWisp();
  wp.registerWebProxyRoutes(app, { requireAuth, pagePath: path.join(root, "desktop", "sj-test.html"), hubPath: path.join(root, "desktop", "sj-hub.html") });
  const server = http.createServer(app);
  wp.attachWispUpgrade(server, { allowed });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  return { server, port: server.address().port, close: () => new Promise(resolve => server.close(resolve)) };
}

// Raw upgrade request: returns the first line of the answer.
function upgrade(port, headers = {}, url = "/wisp/") {
  return new Promise((resolve, reject) => {
    const socket = net.connect(port, "127.0.0.1", () => {
      const lines = [`GET ${url} HTTP/1.1`, `Host: 127.0.0.1:${port}`, "Connection: Upgrade", "Upgrade: websocket",
        "Sec-WebSocket-Version: 13", "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==",
        ...Object.entries(headers).map(([k, v]) => `${k}: ${v}`), "", ""];
      socket.write(lines.join("\r\n"));
    });
    let data = "";
    socket.on("data", chunk => { data += chunk; if (data.includes("\r\n")) { socket.destroy(); resolve(data.split("\r\n")[0]); } });
    socket.on("error", reject);
    socket.setTimeout(3000, () => { socket.destroy(); reject(new Error("no answer")); });
  });
}

test("it is on for FreeBSD and off elsewhere, with an override either way", () => {
  assert.equal(wp.enabled("freebsd", {}), true);
  assert.equal(wp.enabled("linux", {}), false);
  assert.equal(wp.enabled("win32", {}), false);
  assert.equal(wp.enabled("linux", { HYADEOS_WEB_PROXY: "1" }), true);
  assert.equal(wp.enabled("freebsd", { HYADEOS_WEB_PROXY: "0" }), false);
});

test("the wisp limits are the narrow ones", () => {
  const o = wp.SAFE_WISP_OPTIONS;
  assert.equal(o.allow_udp_streams, false);
  assert.equal(o.allow_private_ips, false);
  assert.equal(o.allow_loopback_ips, false);
  assert.deepEqual(o.port_whitelist, [80, 443]);
  assert.throws(() => { o.port_whitelist = null; }, TypeError, "the defaults cannot be edited in place");
});

test("the service worker is served with its scope and stays inside /~/", async () => {
  const s = await start();
  try {
    const res = await fetch(`http://127.0.0.1:${s.port}/~/sw.js`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type"), /javascript/);
    assert.equal(res.headers.get("service-worker-allowed"), "/~/");
    const body = await res.text();
    assert.match(body, /controller\.sw\.js/);
    assert.match(body, /shouldRoute/);
    assert.equal((await fetch(`http://127.0.0.1:${s.port}/~/test.html`)).status, 200);
  } finally { await s.close(); }
});

test("the routes ask for a session", async () => {
  const s = await start({ requireAuth: (req, res) => res.status(401).json({ success: false }) });
  try {
    assert.equal((await fetch(`http://127.0.0.1:${s.port}/~/sw.js`)).status, 401);
    assert.equal((await fetch(`http://127.0.0.1:${s.port}/~/test.html`)).status, 401);
    assert.equal((await fetch(`http://127.0.0.1:${s.port}/~/hub.html`)).status, 401);
  } finally { await s.close(); }
});

test("the hub page is served for the Browser app's tabs", async () => {
  const s = await start();
  try {
    const answer = await fetch(`http://127.0.0.1:${s.port}/~/hub.html`);
    assert.equal(answer.status, 200);
    assert.match(await answer.text(), /window\.hub = \{/);
  } finally { await s.close(); }
});

test("only the proxy's own paths get the wider connect-src, and only that part changes", () => {
  const base = "default-src 'self'; connect-src 'self'; frame-ancestors 'self'";
  assert.equal(wp.proxyCsp(base), "default-src 'self'; connect-src 'self' data: blob:; frame-ancestors 'self'");
  assert.equal(wp.isProxyPath("/~/hub.html"), true);
  assert.equal(wp.isProxyPath("/~/sj/x/y/http%3A%2F%2Fa.b%2F"), true);
  for (const other of ["/", "/desktop/com.hyadeos.desktop.html", "/api/x/~/", "/~", undefined]) assert.equal(wp.isProxyPath(other), false, String(other));
});

test("the hub script parses and offers what the desktop's tab stand-in calls", () => {
  const vm = require("node:vm");
  const hubHtml = fs.readFileSync(path.join(root, "desktop", "sj-hub.html"), "utf8");
  const script = hubHtml.match(/<script>([\s\S]*)<\/script>/)[1];
  assert.doesNotThrow(() => new vm.Script(script));
  // The scripts the page needs, in the order the engine wants them (scramjet.js first).
  const order = [...hubHtml.matchAll(/<script src="([^"]+)"/g)].map(m => path.basename(m[1]));
  assert.deepEqual(order, ["scramjet.js", "controller.api.js", "libcurl-transport.js"]);
  const desktop = fs.readFileSync(path.join(root, "desktop", "com.hyadeos.desktop.html"), "utf8");
  const calls = new Set([...desktop.matchAll(/\bhub\.(\w+)\(/g)].map(m => m[1]));
  assert.ok(calls.size >= 6, "the desktop should talk to the hub");
  for (const name of calls) assert.match(script, new RegExp(`\\b${name}: (async )?function`), `hub.${name} is missing in sj-hub.html`);
});

test("the hub shows the address of a proxied page, not the engine's private one", () => {
  const hubHtml = fs.readFileSync(path.join(root, "desktop", "sj-hub.html"), "utf8");
  const source = hubHtml.match(/function realUrl\(href\) \{[\s\S]*?\n  \}/)[0];
  const realUrl = new Function("location", `${source}; return realUrl;`)({ origin: "http://127.0.0.1:3000" });
  const enc = u => `http://127.0.0.1:3000/~/sj/ab12/cd34/${encodeURIComponent(u)}`;
  assert.equal(realUrl(enc("https://github.com/")), "https://github.com/");
  assert.equal(realUrl(enc("https://a.org/x?y=1") + "?$io=https://a.org"), "https://a.org/x?y=1");
  assert.equal(realUrl("http://127.0.0.1:3000/desktop/browser-home.html"), "http://127.0.0.1:3000/desktop/browser-home.html");
  assert.equal(realUrl(undefined), undefined);
});

test("the wisp upgrade needs a session and the same origin", async () => {
  const closed = await start({ allowed: () => false });
  try {
    assert.match(await upgrade(closed.port), /401/);
  } finally { await closed.close(); }
  const open = await start({ allowed: () => true });
  try {
    assert.match(await upgrade(open.port, { Origin: "https://evil.example" }), /403/, "another site cannot use it");
    assert.match(await upgrade(open.port, { Origin: `http://127.0.0.1:${open.port}` }), /101/);
    assert.match(await upgrade(open.port), /101/, "no Origin header (not a browser page) is fine once logged in");
  } finally { await open.close(); }
});

test("a throwing session check refuses", async () => {
  const s = await start({ allowed: () => { throw new Error("boom"); } });
  try { assert.match(await upgrade(s.port), /401/); } finally { await s.close(); }
});

// What a connected page may ask the kernel to open: nothing on this machine, no odd ports.
function openStream(port, host, hostPort) {
  return new Promise(resolve => {
    const conn = new wispClient.ClientConnection(`ws://127.0.0.1:${port}/wisp/`);
    const timer = setTimeout(() => { conn.close(); resolve("timeout"); }, 4000);
    conn.onopen = () => {
      const stream = conn.create_stream(host, hostPort);
      stream.onclose = reason => { clearTimeout(timer); conn.close(); resolve(`closed:${reason}`); };
    };
    conn.onerror = () => { clearTimeout(timer); resolve("error"); };
  });
}

test("the server's own loopback and a closed port are refused", async () => {
  const target = http.createServer((req, res) => res.end("secret"));
  await new Promise(resolve => target.listen(0, "127.0.0.1", resolve));
  const s = await start();
  try {
    const own = await openStream(s.port, "127.0.0.1", target.address().port);
    assert.match(own, /^closed:/, "loopback is blocked");
    const odd = await openStream(s.port, "93.184.216.34", 22);
    assert.match(odd, /^closed:/, "port 22 is blocked");
  } finally { await s.close(); target.close(); }
});

test("the scripts of the test page parse", () => {
  const vm = require("node:vm");
  const html = fs.readFileSync(path.join(root, "desktop", "sj-test.html"), "utf8");
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  assert.ok(scripts.length >= 2);
  for (const code of scripts) assert.doesNotThrow(() => new vm.Script(code));
});

test("the vendored scripts have no regex modifier groups, which the FreeBSD shell's WebKit rejects", () => {
  const { MODIFIER_GROUP } = require("../tools/patch-scramjet");
  const dir = path.join(root, "desktop", "assets", "vendor", "scramjet");
  for (const file of fs.readdirSync(dir).filter(name => name.endsWith(".js"))) {
    assert.ok(!MODIFIER_GROUP.test(fs.readFileSync(path.join(dir, file), "utf8")), `${file} has a (?i:...) style group`);
  }
});

test("the patch keeps the meaning of (?i:url) and is safe to run twice", () => {
  const { patchScramjet } = require("../tools/patch-scramjet");
  const source = "a.replace(/(?i:url)\\(x/g,b);c.replace(/@import\\s+((?i:url)\\s*?\\(.{0,9}?\\)|z)/g,d)";
  const once = patchScramjet(source);
  assert.ok(!once.includes("(?i:"));
  assert.equal(patchScramjet(once), once);
  assert.ok(once.includes("[uU][rR][lL]\\(x") && once.includes("([uU][rR][lL]\\s*?"));
  // Where this Node still understands the modifier syntax, both forms must accept the same text.
  let modern = null;
  try { modern = new RegExp("(?i:url)\\("); } catch { /* older engine: nothing to compare with */ }
  if (modern) {
    const patched = new RegExp("[uU][rR][lL]\\(");
    for (const text of ["url(a)", "URL(a)", "Url(a)", "uRl(a)", "ur(a)", "urlx(a)", "xurl (a)"]) {
      assert.equal(patched.test(text), modern.test(text), text);
    }
  }
});

test("the test page's address box accepts the usual ways of typing an address", () => {
  const html = fs.readFileSync(path.join(root, "desktop", "sj-test.html"), "utf8");
  const source = html.match(/function normalizeUrl\(text\) \{[\s\S]*?\n  \}/)[0];
  const normalizeUrl = new Function(`${source}; return normalizeUrl;`)();
  for (const [typed, shown] of [
    ["github.com", "https://github.com"],
    ["  github.com/x?y=1 ", "https://github.com/x?y=1"],
    ["https://github.com", "https://github.com"],
    ["https:/github.com", "https://github.com"],
    ["HTTP://Example.com", "http://Example.com"],
    ["https:///github.com", "https://github.com"],
  ]) assert.equal(normalizeUrl(typed), shown, typed);
});

test("the test page has an image check and probes the image formats", () => {
  const html = fs.readFileSync(path.join(root, "desktop", "sj-test.html"), "utf8");
  assert.match(html, /id="imgtest"/);
  assert.match(html, /image format /);
  assert.match(html, /async function imageTest\(/);
  assert.match(html, /async function describeAnswer\(/);
});

test("the test page script still parses and the answer report is awaited before the next picture", () => {
  const html = fs.readFileSync(path.join(root, "desktop", "sj-test.html"), "utf8");
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  for (const code of scripts) new Function(code);
  assert.match(html, /await describeAnswer\(view\.contentWindow\)/);
});

test("the vendored browser files are there and the licenses are written down", () => {
  const dir = path.join(root, "desktop", "assets", "vendor", "scramjet");
  for (const file of ["scramjet.js", "scramjet.wasm", "controller.api.js", "controller.inject.js", "controller.sw.js", "libcurl-transport.js", "README.md"]) {
    assert.ok(fs.existsSync(path.join(dir, file)), file);
  }
  assert.match(fs.readFileSync(path.join(dir, "README.md"), "utf8"), /AGPL-3\.0/);
});

test("the controller hands pictures over as bytes when the browser cannot transfer streams", () => {
  const { patchController } = require("../tools/patch-scramjet");
  const file = path.join(root, "desktop", "assets", "vendor", "scramjet", "controller.api.js");
  const source = fs.readFileSync(file, "utf8");
  assert.ok(source.includes("$sjCanStream"), "controller.api.js must carry the stream patch");
  assert.equal(patchController(source), source, "patching twice changes nothing");
  new Function(source);
  // the three places: the response of a page request, the answer to a fetch() of a page, the capability test
  assert.match(source, /new Response\(b\)\.arrayBuffer\(\)/);
  assert.ok(source.includes("s={...s,body:await"));
  assert.throws(() => patchController("not the controller"), /expected version/);
});
