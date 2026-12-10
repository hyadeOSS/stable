const test = require("node:test");
const assert = require("node:assert/strict");
const { createNetworkManager, NetworkError, toNetworkError } = require("../lib/network/manager");

// A pretend radio. Every call is logged; calls can be held open with gate() to see how they overlap.
function fakeDriver({ available = true, networks = null, saved = [], joined = "" } = {}) {
  const log = [];
  let active = 0, maxActive = 0, ssid = joined;
  const gates = {};
  const hold = name => gates[name] ? gates[name].promise : Promise.resolve();
  const track = async (name, fn) => {
    log.push(name);
    active++; maxActive = Math.max(maxActive, active);
    try { await hold(name); return await fn(); } finally { active--; }
  };
  const list = networks || [
    { ssid: "Casa Rossi", signal: 80, secured: true },
    { ssid: "Libera", signal: 50, secured: false },
  ];
  const driver = {
    available: () => track("available", async () => available),
    status: () => track("status", async () => ({ up: true, ssid, associated: !!ssid, ip: ssid ? "10.0.0.5" : "" })),
    scan: () => track("scan", async () => { if (driver.scanError) throw driver.scanError; return { networks: list.map(n => ({ ...n, connected: n.ssid === ssid })) }; }),
    connect: (name, pw, opts) => track("connect " + name, async () => { if (driver.connectError) throw driver.connectError; opts && opts.onPhase && opts.onPhase("dhcp"); ssid = name; }),
    disconnect: () => track("disconnect", async () => { ssid = ""; }),
    setPower: on => track("power " + on, async () => { if (!on) ssid = ""; }),
    saved: () => track("saved", async () => [...saved]),
    forget: name => track("forget " + name, async () => { const i = saved.indexOf(name); if (i >= 0) saved.splice(i, 1); }),
    reconnect: () => track("reconnect", async () => { ssid = "Casa Rossi"; return "connected Casa Rossi"; }),
  };
  const gate = name => { let open; const promise = new Promise(r => { open = r; }); gates[name] = { promise, open }; return () => { delete gates[name]; open(); }; };
  return { driver, log, gate, stats: () => ({ maxActive }) };
}
const tick = () => new Promise(r => setImmediate(r));

test("operations that touch the radio run one at a time", async () => {
  const f = fakeDriver();
  const m = createNetworkManager({ driver: f.driver });
  const release = f.gate("scan");
  const scan = m.scan();
  const connect = m.connect("Libera");
  const power = m.setPower(true);
  await tick();
  release();
  await Promise.all([scan, connect, power]);
  assert.equal(f.stats().maxActive, 1, "never two driver calls at once");
});

test("a scan is kept for scanTtl, joined when one is running, and forced on request", async () => {
  let clock = 1000;
  const f = fakeDriver();
  const m = createNetworkManager({ driver: f.driver, now: () => clock, scanTtl: 10000 });
  const release = f.gate("scan");
  const [a, b] = [m.scan(), m.scan()];
  await tick(); release();
  const [ra, rb] = await Promise.all([a, b]);
  assert.equal(f.log.filter(x => x === "scan").length, 1, "two callers, one scan");
  assert.deepEqual(ra.networks.map(n => n.ssid), ["Casa Rossi", "Libera"]);
  assert.equal(rb.networks.length, 2);
  clock += 5000;
  assert.equal((await m.scan()).fromCache, true);
  assert.equal(f.log.filter(x => x === "scan").length, 1);
  assert.equal((await m.scan({ force: true })).fromCache, false);
  clock += 11000;
  await m.scan();
  assert.equal(f.log.filter(x => x === "scan").length, 3);
});

test("a failed scan is an error with a code, the old list is kept, and the state says what failed", async () => {
  const f = fakeDriver();
  const m = createNetworkManager({ driver: f.driver, scanTtl: 0 });
  await m.scan();
  f.driver.scanError = Object.assign(new Error("The Wi-Fi took too long to answer."), { code: "WIFI_TIMEOUT" });
  await assert.rejects(m.scan(), e => e instanceof NetworkError && e.code === "TIMEOUT" && e.key === "net.error.timeout");
  const s = m.snapshot();
  assert.equal(s.networks.length, 2, "the list the user already had is not wiped");
  assert.equal(s.error.code, "TIMEOUT");
  assert.equal(s.error.op, "scan");
  f.driver.scanError = null;
  await m.scan();
  assert.equal(m.snapshot().error, null, "a good scan clears the error");
});

test("no radio and a missing one-time setup are told apart", async () => {
  const none = createNetworkManager({ driver: fakeDriver({ available: false }).driver });
  await assert.rejects(none.scan(), e => e.code === "NO_RADIO");
  assert.equal(none.snapshot().available, false);
  const f = fakeDriver();
  f.driver.scanError = Object.assign(new Error("Run setup"), { code: "WIFI_SETUP", detail: "doas: Operation not permitted" });
  await assert.rejects(createNetworkManager({ driver: f.driver }).scan(), e => e.code === "NO_SETUP" && e.detail === "doas: Operation not permitted");
});

test("a connect drops the scans that are still waiting and lets the running one finish", async () => {
  const f = fakeDriver();
  const m = createNetworkManager({ driver: f.driver, scanTtl: 0 });
  const release = f.gate("scan");
  const running = m.scan();
  await tick();
  const waitingScan = m.setPower(true);            // queued behind the running scan
  const connect = m.connect("Libera");              // takes priority over scans that wait
  await tick(); release();
  await running;
  await Promise.all([waitingScan, connect]);
  assert.equal(f.log.filter(x => x === "scan").length, 1);
  assert.ok(f.log.includes("connect Libera"));
});

test("a scan asked for while a connect runs returns the last list (stale) instead of waiting", async () => {
  const f = fakeDriver();
  const m = createNetworkManager({ driver: f.driver, scanTtl: 0 });
  await m.scan();
  const release = f.gate("connect Libera");
  const connect = m.connect("Libera");
  await tick(); await tick();
  const during = await m.scan();
  assert.equal(during.fromCache, true);
  assert.equal(during.busy, true);
  assert.equal(during.networks.length, 2);
  release(); await connect;
});

test("a protected network nobody has joined asks for a password; a remembered or open one does not", async () => {
  const f = fakeDriver({ saved: ["Casa Rossi"] });
  const m = createNetworkManager({ driver: f.driver });
  await m.connect("Casa Rossi");                    // remembered: the helper has its password
  await m.connect("Libera");                        // open
  const g = fakeDriver();
  const m2 = createNetworkManager({ driver: g.driver });
  await assert.rejects(m2.connect("Casa Rossi"), e => e.code === "NEEDS_PASSWORD");
  assert.ok(!g.log.includes("connect Casa Rossi"), "nothing was tried without the password");
  await m2.connect("Casa Rossi", "goodpassword");
  assert.equal(m2.snapshot().connected, "Casa Rossi");
});

test("connect errors keep their meaning: wrong password, bad input, timeout", async () => {
  const f = fakeDriver();
  const m = createNetworkManager({ driver: f.driver });
  f.driver.connectError = new Error("Could not join the network: check the password.");
  await assert.rejects(m.connect("Libera"), e => e.code === "BAD_PASSWORD");
  f.driver.connectError = new Error("The password must have 8 to 63 characters.");
  await assert.rejects(m.connect("Libera"), e => e.code === "INVALID");
  f.driver.connectError = Object.assign(new Error("slow"), { code: "WIFI_TIMEOUT" });
  await assert.rejects(m.connect("Libera"), e => e.code === "TIMEOUT");
  assert.equal(toNetworkError(new Error("boom")).code, "FAILED");
});

test("progress: the state says what is happening and ends idle; changes are announced", async () => {
  const f = fakeDriver();
  const m = createNetworkManager({ driver: f.driver });
  const seen = [];
  m.on("change", s => seen.push(`${s.op}/${s.phase}/${s.target}`));
  await m.connect("Libera");
  assert.ok(seen.includes("connecting/connecting/Libera"));
  assert.ok(seen.includes("connecting/associating/Libera"));
  assert.ok(seen.includes("connecting/dhcp/Libera"), "the driver's own phase comes through");
  assert.ok(seen.includes("connecting/verifying/Libera"));
  assert.equal(seen.at(-1), "idle//");
  assert.equal(m.snapshot().op, "idle");
});

test("disconnect and power off update the state and the list", async () => {
  const f = fakeDriver({ joined: "Libera" });
  const m = createNetworkManager({ driver: f.driver, scanTtl: 0 });
  await m.scan();
  assert.equal(m.snapshot().connected, "Libera");
  await m.disconnect();
  assert.equal(m.snapshot().connected, "");
  assert.ok(m.snapshot().networks.every(n => !n.connected));
  await m.connect("Libera");
  await m.setPower(false);
  assert.deepEqual(m.snapshot().networks, [], "switched off: no list to show");
});

test("remembered networks are cached until a connect or a forget changes them", async () => {
  const f = fakeDriver({ saved: ["Casa Rossi", "Libera"] });
  const m = createNetworkManager({ driver: f.driver });
  assert.deepEqual(await m.saved(), ["Casa Rossi", "Libera"]);
  await m.saved();
  assert.equal(f.log.filter(x => x === "saved").length, 1);
  await m.forget("Libera");
  assert.deepEqual(await m.saved(), ["Casa Rossi"]);
  assert.equal(f.log.filter(x => x === "saved").length, 2);
});

test("status comes from memory inside statusTtl and is re-read when old or asked fresh", async () => {
  let clock = 1000;
  const f = fakeDriver({ joined: "Libera" });
  const m = createNetworkManager({ driver: f.driver, now: () => clock, statusTtl: 3000 });
  assert.equal((await m.status()).connected, "Libera");
  await m.status();
  assert.equal(f.log.filter(x => x === "status").length, 1);
  clock += 4000;
  await m.status();
  assert.equal(f.log.filter(x => x === "status").length, 2);
  await m.status({ fresh: true });
  assert.equal(f.log.filter(x => x === "status").length, 3);
});

test("reconnect goes through the queue; a driver without it says unsupported", async () => {
  const f = fakeDriver();
  const m = createNetworkManager({ driver: f.driver });
  assert.equal(await m.reconnect(), "connected Casa Rossi");
  assert.equal(m.snapshot().connected, "Casa Rossi");
  const bare = { ...f.driver }; delete bare.reconnect;
  assert.equal(await createNetworkManager({ driver: bare }).reconnect(), "unsupported");
});

test("refresh() makes the manager look for the radio again", async () => {
  const f = fakeDriver({ available: false });
  const m = createNetworkManager({ driver: f.driver });
  await m.status();
  assert.equal(m.snapshot().available, false);
  const again = fakeDriver({ available: true });
  f.driver.available = again.driver.available;
  m.refresh();
  await m.status({ fresh: true });
  assert.equal(m.snapshot().available, true);
});

test("forgetting on a system that cannot is UNSUPPORTED, not a crash", async () => {
  const f = fakeDriver(); delete f.driver.forget;
  await assert.rejects(createNetworkManager({ driver: f.driver }).forget("x"), e => e.code === "UNSUPPORTED");
});
