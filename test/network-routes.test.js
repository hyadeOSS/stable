const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const http = require("node:http");
const { createNetworkManager } = require("../lib/network/manager");
const { registerNetworkRoutes, createLimiter } = require("../lib/network/routes");

function radio({ saved = ["Casa Rossi"], scanError = null } = {}) {
  let ssid = "";
  const calls = [];
  return {
    calls,
    driver: {
      available: async () => true,
      status: async () => ({ up: true, ssid, associated: !!ssid, ip: ssid ? "10.0.0.5" : "" }),
      scan: async () => { calls.push("scan"); if (scanError) throw scanError; return { networks: [{ ssid: "Casa Rossi", signal: 80, secured: true }, { ssid: "Libera", signal: 50, secured: false }, { ssid: "Nuova", signal: 40, secured: true }] }; },
      connect: async (name, pw) => { calls.push("connect " + name); if (pw === "wrongpassword") throw new Error("Could not join the network: check the password."); ssid = name; },
      disconnect: async () => { calls.push("disconnect"); ssid = ""; },
      setPower: async on => { calls.push("power " + on); },
      saved: async () => [...saved],
      forget: async name => { calls.push("forget " + name); const i = saved.indexOf(name); if (i >= 0) saved.splice(i, 1); },
    },
  };
}

async function serve(options = {}) {
  const r = radio(options.radio);
  const manager = createNetworkManager({ driver: r.driver, scanTtl: 0 });
  const app = express();
  app.use(express.json());
  registerNetworkRoutes(app, { manager, limiter: options.limiter, heartbeatMs: 50 });
  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, body) => {
    const res = await fetch(base + path, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  return { call, base, manager, calls: r.calls, close: () => { server.closeAllConnections && server.closeAllConnections(); return new Promise(done => server.close(done)); } };
}

test("status, scan and the list: one JSON shape, the networks come with the state", async () => {
  const s = await serve();
  try {
    const status = await s.call("GET", "/api/network/status");
    assert.equal(status.status, 200);
    assert.equal(status.body.success, true);
    assert.equal(status.body.available, true);
    assert.equal(status.body.op, "idle");
    const scan = await s.call("POST", "/api/network/scan", {});
    assert.equal(scan.body.success, true);
    assert.deepEqual(scan.body.networks.map(n => n.ssid), ["Casa Rossi", "Libera", "Nuova"]);
  } finally { await s.close(); }
});

test("a failed scan is an error answer with a code and a locale key, never an empty list", async () => {
  const s = await serve({ radio: { scanError: Object.assign(new Error("The Wi-Fi took too long to answer."), { code: "WIFI_TIMEOUT" }) } });
  try {
    const scan = await s.call("POST", "/api/network/scan", {});
    assert.equal(scan.status, 504);
    assert.deepEqual([scan.body.success, scan.body.code, scan.body.key], [false, "TIMEOUT", "net.error.timeout"]);
    assert.match(scan.body.error, /took too long/);
  } finally { await s.close(); }
});

test("connect: needs a password for a new protected network (409), not for a remembered or open one", async () => {
  const s = await serve();
  try {
    const nova = await s.call("POST", "/api/network/connect", { ssid: "Nuova" });
    assert.equal(nova.status, 409);
    assert.equal(nova.body.needsPassword, true);
    assert.equal(nova.body.code, "NEEDS_PASSWORD");
    assert.ok(!s.calls.includes("connect Nuova"));
    assert.equal((await s.call("POST", "/api/network/connect", { ssid: "Casa Rossi" })).body.connected, "Casa Rossi");
    assert.equal((await s.call("POST", "/api/network/connect", { ssid: "Libera" })).body.connected, "Libera");
    assert.equal((await s.call("POST", "/api/network/connect", { ssid: "Nuova", password: "goodpassword" })).body.ip, "10.0.0.5");
  } finally { await s.close(); }
});

test("connect: a wrong password is 422 with BAD_PASSWORD (not 401, which means 'log in again'); bad input is 400", async () => {
  const s = await serve();
  try {
    const wrong = await s.call("POST", "/api/network/connect", { ssid: "Nuova", password: "wrongpassword" });
    assert.equal(wrong.status, 422);
    assert.equal(wrong.body.code, "BAD_PASSWORD");
    for (const body of [{}, { ssid: "" }, { ssid: 5 }, { ssid: "x".repeat(65) }]) {
      const bad = await s.call("POST", "/api/network/connect", body);
      assert.equal(bad.status, 400, JSON.stringify(body));
      assert.equal(bad.body.code, "INVALID");
    }
  } finally { await s.close(); }
});

test("disconnect, power, saved and forget", async () => {
  const s = await serve();
  try {
    await s.call("POST", "/api/network/connect", { ssid: "Libera" });
    assert.equal((await s.call("POST", "/api/network/disconnect")).body.connected, "");
    assert.equal((await s.call("POST", "/api/network/power", { on: false })).body.success, true);
    assert.ok(s.calls.includes("power false"));
    assert.deepEqual((await s.call("GET", "/api/network/saved")).body.saved, ["Casa Rossi"]);
    const forgotten = await s.call("POST", "/api/network/forget", { ssid: "Casa Rossi" });
    assert.deepEqual(forgotten.body.saved, []);
    assert.equal((await s.call("POST", "/api/network/forget", {})).status, 400);
  } finally { await s.close(); }
});

test("a flood of state-changing calls is stopped (429); reading is never limited", async () => {
  const s = await serve({ limiter: createLimiter({ limit: 3, windowMs: 60000 }) });
  try {
    for (let i = 0; i < 3; i++) assert.equal((await s.call("POST", "/api/network/scan", {})).status, 200);
    const refused = await s.call("POST", "/api/network/scan", {});
    assert.equal(refused.status, 429);
    assert.equal(refused.body.code, "TOO_MANY");
    assert.equal((await s.call("GET", "/api/network/status")).status, 200);
  } finally { await s.close(); }
});

test("events: the state first, then every change, as Server-Sent Events", async () => {
  const s = await serve();
  const controller = new AbortController();
  try {
    const res = await fetch(s.base + "/api/network/events", { signal: controller.signal });
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type"), /text\/event-stream/);
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let text = "";
    const until = async pattern => { while (!pattern.test(text)) { const { value, done } = await reader.read(); if (done) break; text += decoder.decode(value); } };
    await until(/event: state/);
    s.call("POST", "/api/network/connect", { ssid: "Libera" });
    await until(/"op":"connecting"/);
    await until(/"connected":"Libera"/);
    assert.match(text, /"phase":"associating"/);
  } finally { controller.abort(); await s.close(); }
});
