// The link watcher: keeps an eye on the Wi-Fi link and on the Internet behind it.
//
//  - At start and whenever the link drops (and the person did not turn it off), it asks the manager to join
//    the best remembered network again, waiting longer after every failure (3 s, 20 s, 1 min, 2 min, 5 min).
//    Only systems whose driver can reconnect are touched; on the others the operating system does it and
//    the watcher just looks.
//  - While connected it asks, from time to time, whether the Internet answers, so the panel can tell
//    "connected" from "connected, but no Internet" and from a login page (captive portal).
//
// Nothing here runs a command of its own: the state comes from the manager, and a reconnect is queued like any
// other operation, so it never collides with a scan or a click.
"use strict";

const BACKOFF = [3000, 20000, 60000, 120000, 300000];
// Answers of the driver that mean "retrying will not help until something changes".
const PAUSING = /^(radio-off|nothing-known|unsupported)/;

// The Internet probe: HTTPS first. If that fails, plain HTTP tells a login page (a different host, or an
// answer that is not a redirect to the same host) from no Internet at all.
function createInternetProbe({ url = "https://api.github.com/", request, timeoutMs = 6000 } = {}) {
  const http = require("node:http");
  const https = require("node:https");
  const get = request || ((target, timeout) => new Promise((resolve, reject) => {
    const lib = target.startsWith("https:") ? https : http;
    const req = lib.request(target, { method: "HEAD", timeout, headers: { "User-Agent": "hyadeOS-link-check" } }, res => {
      res.resume();
      resolve({ status: res.statusCode, location: res.headers.location || "" });
    });
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", reject);
    req.end();
  }));
  return async function probe() {
    try {
      await get(url, timeoutMs);
      return "online";
    } catch (_) { /* fall through */ }
    try {
      const host = new URL(url).host;
      const plain = await get(url.replace(/^https:/, "http:"), timeoutMs);
      let sameHost = false;
      try { sameHost = !!plain.location && new URL(plain.location).host === host; } catch (_) { /* relative or broken */ }
      // A redirect to the same host is what a real server does; anything else answering for it is a portal.
      return sameHost ? "offline" : "captive";
    } catch (_) {
      return "offline";
    }
  };
}

function createLinkWatcher({
  manager, probe = null, intervalMs = 15000, internetEveryMs = 120000, firstDelayMs = 3000,
  now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout, log = () => {}, canReconnect = true,
} = {}) {
  if (!manager) throw new Error("A network manager is required.");
  let timer = null;
  let stopped = true;
  let failures = 0;
  let nextAttemptAt = 0;
  let paused = false;
  let lastInternetAt = 0;
  let lastLink = "";

  async function checkInternet(force) {
    if (!probe) return;
    if (!force && now() - lastInternetAt < internetEveryMs) return;
    lastInternetAt = now();
    try { manager.setInternet(await probe()); } catch (error) { log("internet check: " + (error && error.message)); }
  }

  async function tick() {
    let snap;
    try { snap = await manager.status({ fresh: true }); } catch (error) { log("link watch: " + (error && error.message)); return; }
    if (!snap.available) return;
    if (snap.connected) {
      // A new link (or a different network) is checked at once; then every internetEveryMs.
      const link = snap.connected;
      const fresh = link !== lastLink;
      lastLink = link;
      failures = 0; paused = false; nextAttemptAt = 0;
      await checkInternet(fresh);
      return;
    }
    if (lastLink) { lastLink = ""; lastInternetAt = 0; }
    manager.setInternet("unknown");
    if (!canReconnect || paused || !snap.radio || !manager.linkWanted() || snap.op !== "idle") return;
    if (now() < nextAttemptAt) return;
    let result = "";
    try {
      result = String(await manager.reconnect());
    } catch (error) {
      log("Wi-Fi reconnect: " + (error && error.message));
    }
    if (/^(connected|already)/.test(result)) {
      log("Wi-Fi: " + result);
      failures = 0; nextAttemptAt = 0;
      return;
    }
    if (PAUSING.test(result)) { paused = true; return; }
    nextAttemptAt = now() + BACKOFF[Math.min(failures, BACKOFF.length - 1)];
    failures++;
  }

  function loop(delay) {
    if (stopped) return;
    timer = setTimer(async () => {
      try { await tick(); } catch (error) { log("link watch: " + (error && error.message)); }
      loop(intervalMs);
    }, delay);
    if (timer && typeof timer.unref === "function") timer.unref();
  }

  return {
    start() { if (!stopped) return; stopped = false; failures = 0; paused = false; nextAttemptAt = 0; loop(firstDelayMs); },
    stop() { stopped = true; if (timer) clearTimer(timer); timer = null; },
    // For tests and for "something changed, look now".
    tick,
    // Start trying again right away (a Wi-Fi network was added, the adapter was plugged in).
    nudge() { paused = false; nextAttemptAt = 0; },
  };
}

module.exports = { createLinkWatcher, createInternetProbe, BACKOFF };
