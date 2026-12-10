const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createNetworkManager } = require("../lib/network/manager");
const { createLinkWatcher, createInternetProbe, BACKOFF } = require("../lib/network/watch");

// A radio whose link can be dropped and whose reconnect answer can be chosen.
function radio({ joined = "Casa", reconnectAnswer = "connected Casa" } = {}) {
  let ssid = joined, up = true;
  const calls = [];
  const state = { reconnectAnswer };
  const driver = {
    available: async () => true,
    status: async () => ({ up, ssid, associated: !!ssid, ip: ssid ? "10.0.0.5" : "" }),
    scan: async () => ({ networks: [] }),
    connect: async name => { ssid = name; },
    disconnect: async () => { ssid = ""; },
    setPower: async on => { up = !!on; if (!on) ssid = ""; },
    reconnect: async () => {
      calls.push("reconnect");
      if (/^connected/.test(state.reconnectAnswer)) ssid = "Casa";
      return state.reconnectAnswer;
    },
  };
  return { driver, calls, state, drop: () => { ssid = ""; } };
}
function clock() {
  let t = 1000;
  return { now: () => t, advance: ms => { t += ms; } };
}
function watcher(r, extra = {}) {
  const c = clock();
  const manager = createNetworkManager({ driver: r.driver, now: c.now, statusTtl: 0 });
  const w = createLinkWatcher({ manager, now: c.now, ...extra });
  return { manager, w, c };
}

test("a dropped link is joined again, and a link that is up is left alone", async () => {
  const r = radio();
  const { w } = watcher(r);
  await w.tick();
  assert.deepEqual(r.calls, []);
  r.drop();
  await w.tick();
  assert.deepEqual(r.calls, ["reconnect"]);
});

test("after a failed try it waits longer each time: 3 s, 20 s, 1 min, 2 min, 5 min", async () => {
  assert.deepEqual(BACKOFF, [3000, 20000, 60000, 120000, 300000]);
  const r = radio({ joined: "", reconnectAnswer: "none" });
  const { w, c } = watcher(r);
  await w.tick();                       // try 1
  assert.equal(r.calls.length, 1);
  await w.tick();                       // too early
  assert.equal(r.calls.length, 1);
  c.advance(3000); await w.tick();      // try 2
  assert.equal(r.calls.length, 2);
  c.advance(19000); await w.tick();
  assert.equal(r.calls.length, 2);
  c.advance(1000); await w.tick();      // try 3
  assert.equal(r.calls.length, 3);
  c.advance(60000); await w.tick();     // try 4
  assert.equal(r.calls.length, 4);
  c.advance(120000); await w.tick();    // try 5
  c.advance(300000); await w.tick();    // try 6
  c.advance(300000); await w.tick();    // stays at 5 min
  assert.equal(r.calls.length, 7);
});

test("it stops trying when nothing is remembered or the radio is off, until the person acts", async () => {
  const r = radio({ joined: "", reconnectAnswer: "nothing-known" });
  const { w, c } = watcher(r);
  await w.tick();
  c.advance(600000); await w.tick();
  assert.equal(r.calls.length, 1);
  w.nudge();
  await w.tick();
  assert.equal(r.calls.length, 2);
});

test("it never fights a person who turned Wi-Fi off or disconnected", async () => {
  const r = radio();
  const { w, manager, c } = watcher(r);
  await manager.disconnect();
  assert.equal(manager.linkWanted(), false);
  await w.tick(); c.advance(600000); await w.tick();
  assert.deepEqual(r.calls, []);
  await manager.connect("Casa");
  assert.equal(manager.linkWanted(), true);
  r.drop();
  await w.tick();
  assert.deepEqual(r.calls, ["reconnect"]);
});

test("a radio that is off is not woken up", async () => {
  const r = radio();
  const { w, manager } = watcher(r);
  await manager.setPower(false);
  await w.tick();
  assert.deepEqual(r.calls, []);
});

test("success resets the waiting", async () => {
  const r = radio({ joined: "", reconnectAnswer: "none" });
  const { w, c } = watcher(r);
  await w.tick();
  r.state.reconnectAnswer = "connected Casa";
  c.advance(3000); await w.tick();
  assert.equal(r.calls.length, 2);
  r.drop(); r.state.reconnectAnswer = "none";
  await w.tick();                         // tries at once: the waiting was reset
  assert.equal(r.calls.length, 3);
});

test("the Internet check runs on a new link at once, then every internetEveryMs, and says what it finds", async () => {
  const r = radio();
  const answers = ["online", "offline", "captive"];
  let asked = 0;
  const probe = async () => answers[asked++];
  const { w, manager, c } = watcher(r, { probe, internetEveryMs: 120000 });
  assert.equal(manager.snapshot().internet, "unknown");
  await w.tick();
  assert.equal(manager.snapshot().internet, "online");
  c.advance(60000); await w.tick();
  assert.equal(asked, 1);
  c.advance(60000); await w.tick();
  assert.equal(manager.snapshot().internet, "offline");
  c.advance(120000); await w.tick();
  assert.equal(manager.snapshot().internet, "captive");
  r.drop(); r.state.reconnectAnswer = "none";
  await w.tick();
  assert.equal(manager.snapshot().internet, "unknown");
});

test("a failing probe or status read never throws out of the watcher", async () => {
  const r = radio();
  const { w } = watcher(r, { probe: async () => { throw new Error("boom"); } });
  await w.tick();
});

test("the probe tells online, a login page and no Internet apart", async () => {
  const ok = createInternetProbe({ url: "https://x.test/", request: async () => ({ status: 200, location: "" }) });
  assert.equal(await ok(), "online");
  const portal = createInternetProbe({
    url: "https://x.test/",
    request: async target => { if (target.startsWith("https:")) throw new Error("cert"); return { status: 302, location: "http://login.hotel.test/" }; },
  });
  assert.equal(await portal(), "captive");
  const normalRedirect = createInternetProbe({
    url: "https://x.test/",
    request: async target => { if (target.startsWith("https:")) throw new Error("down"); return { status: 301, location: "https://x.test/" }; },
  });
  assert.equal(await normalRedirect(), "offline");
  const dead = createInternetProbe({ url: "https://x.test/", request: async () => { throw new Error("ENOTFOUND"); } });
  assert.equal(await dead(), "offline");
});

test("start and stop use the timer and do not keep the process alive", () => {
  const timers = [];
  const manager = { status: async () => ({ available: false }) };
  const w = createLinkWatcher({ manager, setTimer: (fn, ms) => { const t = { fn, ms, unref() { this.unrefd = true; } }; timers.push(t); return t; }, clearTimer: () => {} });
  w.start(); w.start();
  assert.equal(timers.length, 1);
  assert.equal(timers[0].ms, 3000);
  assert.equal(timers[0].unrefd, true);
  w.stop();
});

test("server.js starts the watcher, reads quick settings without side effects, and the desktop checks /api/system/health", () => {
  const server = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
  assert.match(server, /createLinkWatcher\(\{\s*\n\s*manager: networkManager/);
  assert.doesNotMatch(server, /WIFI_RETRY_DELAYS/);
  assert.doesNotMatch(server, /config\.quickSettings\.isEthernet = /);
  const desktop = fs.readFileSync(path.join(__dirname, "..", "desktop", "com.hyadeos.desktop.html"), "utf8");
  const fn = desktop.slice(desktop.indexOf("function checkBackendHealth"), desktop.indexOf("function checkBackendHealth") + 300);
  assert.match(fn, /\/api\/system\/health/);
  assert.doesNotMatch(fn, /quick-settings/);
});
