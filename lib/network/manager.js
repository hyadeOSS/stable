// The network manager: the one place the kernel talks to the radio.
//
// Why it exists: the Wi-Fi commands used to be called straight from the HTTP routes, so two scans, or a
// scan and a connect, or the boot-time reconnect and a click, could run at the same time and break each
// other (the helper restarts the supplicant and rebuilds the interface). Here every operation that touches
// the radio goes through ONE queue, runs alone, and ends with a real answer. A failed scan is an error with
// a code, never an empty list that looks like "no networks".
//
// A driver does the actual work for one operating system (lib/network/drivers/*.js):
//
//   available():                    Promise<boolean>          is there a Wi-Fi radio at all
//   status():                       Promise<{up, ssid, associated, ip}>   cheap, needs no privilege
//   scan():                         Promise<{networks: [{ssid, signal, secured, connected}]}>
//   connect(ssid, password, {onPhase})   Promise<void>
//   disconnect():                   Promise<void>
//   setPower(on):                   Promise<void>
//   saved():                        Promise<string[]>         remembered network names (no passwords)
//   forget(ssid):                   Promise<void>
//   reconnect():                    Promise<string>           optional: join the best remembered network
//   refresh():                      void                      optional: forget cached facts
//
// Errors thrown by a driver are turned into NetworkError (see toNetworkError).
"use strict";

const { EventEmitter } = require("node:events");

const CODES = ["NO_RADIO", "NO_SETUP", "TIMEOUT", "BAD_PASSWORD", "NEEDS_PASSWORD", "INVALID", "CANCELED", "UNSUPPORTED", "FAILED"];

class NetworkError extends Error {
  constructor(code, message, detail) {
    super(message || code);
    this.name = "NetworkError";
    this.code = CODES.includes(code) ? code : "FAILED";
    // The panel translates by this key; `message` is the English text for logs and old clients.
    this.key = "net.error." + this.code.toLowerCase().replace(/_/g, "-");
    if (detail) this.detail = String(detail);
  }
  toJSON() { return { code: this.code, key: this.key, message: this.message }; }
}

function toNetworkError(error, hint) {
  if (error instanceof NetworkError) return error;
  const message = String((error && error.message) || error || "Wi-Fi failed.");
  const detail = error && (error.detail || error.stderr);
  if (error && error.code === "WIFI_SETUP") return new NetworkError("NO_SETUP", message, detail);
  if (error && error.code === "WIFI_TIMEOUT") return new NetworkError("TIMEOUT", message, detail);
  if (/^Invalid |must have|invalid characters/i.test(message)) return new NetworkError("INVALID", message, detail);
  if (/no wi-?fi adapter|no radio/i.test(message)) return new NetworkError("NO_RADIO", message, detail);
  if (/check the password|wrong password|incorrect password/i.test(message)) return new NetworkError("BAD_PASSWORD", message, detail);
  if (/timed out|took too long/i.test(message)) return new NetworkError("TIMEOUT", message, detail);
  return new NetworkError(hint || "FAILED", message, detail);
}

// What the radio accepts: a network name of 1 to 32 bytes without control characters, and a password of at most 128
// characters (a WPA passphrase is 8 to 63, a hex key 64). Checked here once, so no driver gets odd text.
function validateNetworkInput(ssid, password) {
  if (typeof ssid !== "string" || !ssid) throw new NetworkError("INVALID", "Invalid network name: it is empty.");
  if (Buffer.byteLength(ssid, "utf8") > 32) throw new NetworkError("INVALID", "Invalid network name: it must have at most 32 bytes.");
  if (/[\u0000-\u001f\u007f]/.test(ssid)) throw new NetworkError("INVALID", "Invalid network name: it has invalid characters.");
  if (password !== undefined && password !== null) {
    if (typeof password !== "string") throw new NetworkError("INVALID", "Invalid password: it must be text.");
    if (password.length > 128) throw new NetworkError("INVALID", "Invalid password: it must have at most 128 characters.");
    if (/[\u0000\r\n]/.test(password)) throw new NetworkError("INVALID", "Invalid password: it has invalid characters.");
  }
}

const EMPTY_STATUS = { up: false, ssid: "", associated: false, ip: "" };

function createNetworkManager({ driver, now = Date.now, scanTtl = 10000, statusTtl = 3000, log = () => {} } = {}) {
  if (!driver) throw new Error("A network driver is required.");
  const events = new EventEmitter();
  events.setMaxListeners(50);

  // ---- state ----------------------------------------------------------------------------------
  const state = {
    available: null,           // null until first looked at
    status: { ...EMPTY_STATUS },
    statusAt: 0,
    networks: [],
    scannedAt: 0,
    saved: null,               // names, or null when not read yet
    op: "idle",                // idle | scanning | connecting | disconnecting | power | forgetting | reconnecting | reading
    target: "",
    phase: "",
    startedAt: 0,
    queued: 0,
    error: null,               // the last failure: { code, key, message, op, at }
    wanted: true,              // false after the person turned Wi-Fi off or disconnected on purpose
    internet: "unknown",       // unknown | online | offline | captive (set by the link watcher)
    internetAt: 0,
    updatedAt: now(),
  };

  function snapshot() {
    const joined = state.status.associated ? state.status.ssid : "";
    return {
      available: state.available !== false,
      known: state.available !== null,
      radio: !!state.status.up,
      connected: joined,
      ssid: joined,
      ip: state.status.ip || "",
      networks: state.networks,
      scannedAt: state.scannedAt,
      stale: !state.scannedAt || now() - state.scannedAt > scanTtl,
      saved: state.saved,
      op: state.op,
      target: state.target,
      phase: state.phase,
      startedAt: state.startedAt,
      queued: state.queued,
      error: state.error,
      internet: state.internet,
      internetAt: state.internetAt,
      updatedAt: state.updatedAt,
    };
  }
  function changed() {
    state.updatedAt = now();
    events.emit("change", snapshot());
  }

  // ---- the queue: one operation at a time ------------------------------------------------------
  const queue = [];
  let running = null;
  let nextId = 1;

  function enqueue(kind, label, run, { target = "" } = {}) {
    return new Promise((resolve, reject) => {
      const job = { id: nextId++, kind, label, run, target, resolve, reject, canceled: false };
      queue.push(job);
      state.queued = queue.length;
      pump();
    });
  }

  async function pump() {
    if (running || !queue.length) return;
    const job = queue.shift();
    state.queued = queue.length;
    if (job.canceled) { job.reject(new NetworkError("CANCELED", "Canceled.")); return pump(); }
    running = job;
    state.op = job.label;
    state.target = job.target;
    state.phase = job.label;
    state.startedAt = now();
    changed();
    try {
      const result = await job.run((phase) => { state.phase = phase; changed(); });
      job.resolve(result);
    } catch (raw) {
      const error = toNetworkError(raw);
      state.error = { ...error.toJSON(), op: job.kind, at: now() };
      log(`network ${job.kind} failed: ${error.code} ${error.message}${error.detail ? " | " + error.detail : ""}`);
      events.emit("failure", { op: job.kind, error });
      job.reject(error);
    } finally {
      running = null;
      state.op = queue.length ? state.op : "idle";
      if (!queue.length) { state.target = ""; state.phase = ""; state.startedAt = 0; }
      changed();
      pump();
    }
  }

  function cancelQueued(predicate) {
    for (let i = queue.length - 1; i >= 0; i--) {
      if (!predicate(queue[i])) continue;
      const [job] = queue.splice(i, 1);
      job.reject(new NetworkError("CANCELED", "Canceled."));
    }
    state.queued = queue.length;
  }

  // ---- facts that are cheap to read -----------------------------------------------------------
  async function readStatus() {
    try {
      if (state.available === null || state.available === false) state.available = await driver.available();
      state.status = state.available ? { ...EMPTY_STATUS, ...(await driver.status()) } : { ...EMPTY_STATUS };
    } catch (error) {
      log("network status: " + (error && error.message));
    }
    state.statusAt = now();
    changed();
    return snapshot();
  }
  // The state, from memory unless it is older than statusTtl (a refresh needs no privilege and no queue).
  async function status({ fresh = false } = {}) {
    if (fresh || state.available === null || now() - state.statusAt > statusTtl) await readStatus();
    return snapshot();
  }

  let scanPromise = null;

  // ---- operations ------------------------------------------------------------------------------
  const manager = {
    snapshot, status,
    on: (name, fn) => { events.on(name, fn); return () => events.off(name, fn); },

    // The networks in range. Fresh results (< scanTtl) are returned as they are; a scan that is already
    // queued or running is joined, not repeated. While another operation owns the radio the last list is
    // returned marked `stale` instead of waiting behind a connect.
    async scan({ force = false } = {}) {
      if (!force && state.scannedAt && now() - state.scannedAt < scanTtl) return { ...snapshot(), fromCache: true };
      if (scanPromise) return scanPromise;
      if (running && running.kind !== "scan" && state.scannedAt) return { ...snapshot(), fromCache: true, busy: true };
      scanPromise = enqueue("scan", "scanning", async () => {
        if (state.available !== true) {
          state.available = await driver.available();
          if (!state.available) throw new NetworkError("NO_RADIO", "No Wi-Fi adapter found.");
        }
        const result = await driver.scan();
        state.networks = Array.isArray(result && result.networks) ? result.networks : [];
        state.scannedAt = now();
        state.error = null;
        state.status = { ...EMPTY_STATUS, ...(await driver.status().catch(() => state.status)) };
        state.statusAt = now();
        return { ...snapshot(), fromCache: false };
      }).catch(error => {
        // A connect took the radio before this scan started: the last list is the answer.
        if (error instanceof NetworkError && error.code === "CANCELED") return { ...snapshot(), fromCache: true, busy: true };
        throw error;
      }).finally(() => { scanPromise = null; });
      return scanPromise;
    },

    // Join a network. A scan that is still waiting in the queue is dropped (this click matters more).
    async connect(ssid, password = "") {
      validateNetworkInput(ssid, password);
      cancelQueued(job => job.kind === "scan");
      return enqueue("connect", "connecting", async (phase) => {
        if (!(await driver.available())) throw new NetworkError("NO_RADIO", "No Wi-Fi adapter found.");
        if (!password) await ensureNoPasswordNeeded(ssid);
        phase("associating");
        await driver.connect(ssid, password, { onPhase: phase });
        phase("verifying");
        state.status = { ...EMPTY_STATUS, ...(await driver.status()) };
        state.statusAt = now();
        state.saved = null;
        state.error = null;
        state.wanted = true;
        // The list marks the joined network.
        state.networks = state.networks.map(n => ({ ...n, connected: n.ssid === ssid }));
        return snapshot();
      }, { target: ssid });
    },

    async disconnect() {
      cancelQueued(job => job.kind === "scan");
      return enqueue("disconnect", "disconnecting", async () => {
        await driver.disconnect();
        state.status = { ...EMPTY_STATUS, ...(await driver.status().catch(() => ({}))) };
        state.statusAt = now();
        state.networks = state.networks.map(n => ({ ...n, connected: false }));
        state.error = null;
        state.wanted = false;
        return snapshot();
      });
    },

    async setPower(on) {
      cancelQueued(job => job.kind === "scan");
      return enqueue("power", "power", async () => {
        if (!(await driver.available())) throw new NetworkError("NO_RADIO", "No Wi-Fi adapter found.");
        await driver.setPower(!!on);
        state.status = { ...EMPTY_STATUS, ...(await driver.status().catch(() => ({}))) };
        state.statusAt = now();
        if (!on) { state.networks = []; state.scannedAt = 0; }
        state.error = null;
        state.wanted = !!on;
        return snapshot();
      });
    },

    // The remembered networks (names only), cached until a connect or forget changes them.
    async saved({ force = false } = {}) {
      if (state.saved && !force) return state.saved;
      if (typeof driver.saved !== "function") return [];
      return enqueue("saved", "reading", async () => {
        state.saved = await driver.saved();
        return state.saved;
      });
    },

    async forget(ssid) {
      validateNetworkInput(ssid);
      if (typeof driver.forget !== "function") throw new NetworkError("UNSUPPORTED", "Forgetting a network is not available on this system.");
      return enqueue("forget", "forgetting", async () => {
        await driver.forget(ssid);
        state.saved = null;
        return true;
      }, { target: ssid });
    },

    // At start, and when the link drops: join the best remembered network in range. Resolves to what the
    // driver says ("connected X", "already X", "none", "nothing-known", "radio-off", "disconnected").
    async reconnect() {
      if (typeof driver.reconnect !== "function") return "unsupported";
      return enqueue("reconnect", "reconnecting", async () => {
        const result = String(await driver.reconnect()).trim();
        state.status = { ...EMPTY_STATUS, ...(await driver.status().catch(() => ({}))) };
        state.statusAt = now();
        state.saved = null;
        return result;
      });
    },

    // Should the link be kept up? False after the person turned Wi-Fi off or disconnected on purpose.
    linkWanted: () => state.wanted,

    // The link watcher reports whether the Internet answers (unknown | online | offline | captive).
    setInternet(value) {
      if (value === state.internet) { state.internetAt = now(); return; }
      state.internet = value;
      state.internetAt = now();
      changed();
    },

    // Drop the facts that may have changed outside our control (an adapter plugged in, a helper updated).
    refresh() {
      state.available = null;
      state.statusAt = 0;
      if (typeof driver.refresh === "function") driver.refresh();
    },

    // Take a waiting operation out of the queue. The one that is running cannot be stopped (it is a root
    // helper); the caller just stops waiting for it.
    cancel(id) {
      cancelQueued(job => job.id === id);
    },
  };

  // A protected network that was never joined needs a password. A remembered one does not (the helper
  // keeps it); an open one does not either.
  async function ensureNoPasswordNeeded(ssid) {
    if (typeof driver.saved === "function") {
      const saved = state.saved || (state.saved = await driver.saved().catch(() => []));
      if (saved.includes(ssid)) return;
    }
    let networks = state.networks;
    if (!networks.some(n => n.ssid === ssid)) {
      let result;
      try { result = await driver.scan(); }
      catch (error) {
        // A system that cannot list networks (macOS without its old "airport" tool) cannot say if a password is
        // needed: let the join try, and the system's own answer says so.
        if (error && error.code === "UNSUPPORTED") return;
        throw error;
      }
      networks = state.networks = Array.isArray(result && result.networks) ? result.networks : [];
      state.scannedAt = now();
    }
    const found = networks.find(n => n.ssid === ssid);
    if (found && found.secured) throw new NetworkError("NEEDS_PASSWORD", "This network needs a password.");
  }

  return manager;
}

module.exports = { createNetworkManager, NetworkError, toNetworkError, validateNetworkInput, CODES };
