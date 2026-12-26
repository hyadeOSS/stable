"use strict";

// FreeBSD side of the system calls (volume, battery, power).
//
// Every command is run with execFile and an argument list: no shell, so nothing the user typed
// can be turned into a command. Every command here is read from the FreeBSD manual pages and
// checked where docs/freebsd/SYSTEM-CALLS.md says so. What is not here (Bluetooth) answers
// "not available" instead of running a Linux tool by mistake.

const fs = require("fs");
const { execFile } = require("child_process");

const UNAVAILABLE = "Not available on FreeBSD yet.";

// `input` goes to the command's standard input (a Wi-Fi password never goes on a command line,
// where `ps` would show it). The error keeps what the command printed on standard error.
function defaultRun(file, args, { input, timeout = 10000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = execFile(file, args, { timeout, windowsHide: true }, (error, stdout, stderr) => {
      if (error) { error.stderr = String(stderr || ""); return reject(error); }
      resolve(String(stdout || ""));
    });
    if (input !== undefined) { child.stdin.on("error", () => {}); child.stdin.end(input); }
  });
}

// ---------------------------------------------------------------------------------------------
// Wi-Fi helpers (pure, tested without a radio).
// ---------------------------------------------------------------------------------------------

// `ifconfig wlan0 scan` prints one network per line:
//   SSID/MESH ID   BSSID              CHAN RATE   S:N     INT CAPS
//   Home Net       aa:bb:cc:dd:ee:ff    6  54M  -57:-95  100 EP  RSN WME
// The SSID may contain spaces, so each line is anchored on the BSSID. "P" in CAPS means the
// network is private (encrypted); an empty SSID is a hidden network and is skipped.
const SCAN_LINE = /^(.*?)\s+((?:[0-9a-f]{2}:){5}[0-9a-f]{2})\s+(\d+)\s+\S+\s+(-?\d+):(-?\d+)\s+\d+\s+(\S+)/i;

function signalPercent(signal) {
  const value = Number(signal);
  if (!Number.isFinite(value)) return 0;
  // Newer drivers print the signal in dBm (-57), older ones as dB over the noise floor (38).
  return Math.max(0, Math.min(100, value > 0 ? value * 2 : (value + 100) * 2));
}

function parseScan(output) {
  const best = new Map();
  for (const line of String(output || "").split("\n").slice(1)) {
    const match = line.match(SCAN_LINE);
    if (!match) continue;
    const ssid = match[1].trim();
    if (!ssid) continue;
    const entry = { ssid, signal: Math.round(signalPercent(match[4])), secured: /P/.test(match[6]) };
    const known = best.get(ssid);
    if (!known || entry.signal > known.signal) best.set(ssid, entry);
  }
  return [...best.values()].sort((a, b) => b.signal - a.signal);
}

// `ifconfig wlan0`: the flags line says whether the interface is up, "ssid" and "status" say
// what it is joined to.
function parseInterface(output) {
  const text = String(output || "");
  const flags = text.match(/flags=[0-9a-f]+<([^>]*)>/i);
  const ssid = text.match(/^\s*ssid\s+(?:"([^"]*)"|(\S+))/m);
  const status = text.match(/^\s*status:\s*(.+)$/m);
  const ip = text.match(/^\s*inet\s+(\d+\.\d+\.\d+\.\d+)/m);
  const joined = status ? /associated/i.test(status[1]) && !/no carrier/i.test(status[1]) : false;
  return {
    up: flags ? flags[1].split(",").includes("UP") : false,
    ssid: ssid ? (ssid[1] !== undefined ? ssid[1] : ssid[2]) : "",
    associated: joined,
    ip: ip ? ip[1] : "",
  };
}

// Same limits as the radio: an SSID is 1-32 bytes, a WPA passphrase is 8-63 printable
// characters or exactly 64 hex digits (the key itself). Control characters are refused so
// nothing can add a line to the supplicant's config file.
function validateWifiInput(ssid, password) {
  if (typeof ssid !== "string" || !ssid || Buffer.byteLength(ssid) > 32 || /[\u0000-\u001f\u007f]/.test(ssid)) {
    throw new Error("Invalid network name.");
  }
  if (password === undefined || password === null || password === "") return;
  if (typeof password !== "string" || /[\u0000-\u001f\u007f]/.test(password)) throw new Error("Invalid password.");
  const length = Buffer.byteLength(password);
  if (!(length >= 8 && length <= 63) && !/^[0-9a-fA-F]{64}$/.test(password)) {
    throw new Error("The password must have 8 to 63 characters.");
  }
}

// The root side of Wi-Fi: freebsd/hyadeos-wifi.sh, installed by freebsd/setup-wifi.sh. The kernel
// runs as a normal user and reaches it through doas(1); a kernel that is root calls it directly.
const HELPER = "/usr/local/libexec/hyadeos-wifi";
const HELPER_VERSION = "4";
const SETUP_HINT = "Wi-Fi needs a one-time setup: run `sh freebsd/setup-wifi.sh <user>` as root (see docs/freebsd/WIFI.md).";
const OUTDATED_HINT = "The Wi-Fi helper is out of date: run `sh freebsd/setup-wifi.sh <user>` as root again.";

// The service starts with the short PATH of rc (/sbin:/bin:/usr/sbin:/usr/bin), which has no
// /usr/local/bin, where the doas package installs it: by its bare name it is "not found" (seen on
// the test laptop). So look for it where it lives.
const DOAS_PATHS = ["/usr/local/bin/doas", "/usr/bin/doas", "/bin/doas"];
function findDoas(exists = fs.existsSync) {
  return DOAS_PATHS.find(candidate => exists(candidate)) || "doas";
}

function createFreebsdSystem({
  run = defaultRun,
  helper = HELPER,
  doas = findDoas(),
  isRoot = () => typeof process.getuid === "function" && process.getuid() === 0,
  now = Date.now,
} = {}) {
  // "A radio exists" is kept for good. "There is none" is only kept for 15 s: an adapter plugged in
  // later (a USB stick) must be found without restarting the kernel.
  let wifiAvailableCache = null;
  let wifiMissingAt = 0;
  let helperChecked = false;

  function setupError(message, cause) {
    const error = new Error(message);
    error.code = "WIFI_SETUP";
    if (cause) error.detail = String(cause.stderr || "").trim() || cause.message;   // for the log, not the panel
    return error;
  }

  // One privileged call. The helper's own failures (exit 2 or 3) carry a message for the user on
  // its last line of standard error; "doas refused" or "no such file" means the setup was not done.
  async function priv(verb, args = [], options = {}) {
    const [file, fileArgs] = isRoot() ? [helper, [verb, ...args]] : [doas, ["-n", helper, verb, ...args]];
    try {
      // Waking or rebuilding a radio can take a while: 30 s unless the call says otherwise.
      return await run(file, fileArgs, { timeout: 30000, ...options });
    } catch (error) {
      // The helper runs as root (through doas), so when a call outlasts its time limit Node cannot stop it
      // ("kill EPERM", seen on the test laptop). It is a timeout, and the helper finishes by itself.
      if (error.killed || error.code === "EPERM" || error.code === "ETIMEDOUT" || /^kill E(PERM|SRCH)/.test(String(error.message))) {
        const timeout = new Error("The Wi-Fi took too long to answer. Try again in a moment.");
        timeout.code = "WIFI_TIMEOUT";
        timeout.detail = error.message;
        throw timeout;
      }
      const lastLine = String(error.stderr || "").trim().split("\n").pop().replace(/^hyadeos-wifi:\s*/, "");
      if (error.code === 2 || error.code === 3) throw new Error(lastLine || "Wi-Fi command failed.");
      if (error.code === "ENOENT" || /not permitted|not found|no such file|command not found/i.test(String(error.stderr || "") + error.message)) {
        throw setupError(SETUP_HINT, error);
      }
      throw new Error(lastLine || error.message);
    }
  }

  async function checkHelper() {
    if (helperChecked) return;
    const version = String(await priv("version")).trim();
    if (version !== HELPER_VERSION) throw setupError(OUTDATED_HINT);
    helperChecked = true;
  }

  // Reading the state needs no privilege: the wlan interface, and whether a radio exists.
  async function wifiInterface() {
    const names = String(await run("ifconfig", ["-l"]).catch(() => "")).trim().split(/\s+/);
    const existing = names.find(name => /^wlan\d+$/.test(name));
    if (existing) return existing;
    const devices = String(await run("sysctl", ["-n", "net.wlan.devices"]).catch(() => "")).trim().split(/\s+/).filter(Boolean);
    return devices.length ? "wlan0" : null;
  }

  return {
    unavailable: UNAVAILABLE,

    // Is there a Wi-Fi radio at all? A VM has none; most laptops list one in net.wlan.devices.
    async wifiAvailable() {
      if (wifiAvailableCache === true) return true;
      if (wifiAvailableCache === false && now() - wifiMissingAt < 15000) return false;
      try {
        wifiAvailableCache = (await wifiInterface()) !== null;
      } catch {
        wifiAvailableCache = false;
      }
      if (!wifiAvailableCache) wifiMissingAt = now();
      return wifiAvailableCache;
    },

    async wifiStatus() {
      const iface = await wifiInterface();
      if (!iface) return { available: false, up: false, ssid: "", associated: false, ip: "" };
      const info = parseInterface(await run("ifconfig", [iface]).catch(() => ""));
      return { available: true, ...info };
    },

    async setWifiPower(on) {
      await checkHelper();
      await priv("power", [on ? "on" : "off"]);
    },

    async wifiScan() {
      await checkHelper();
      const status = await this.wifiStatus();
      const networks = parseScan(await priv("scan", [], { timeout: 60000 }));
      const connected = status.associated ? status.ssid : "";
      return {
        connected,
        networks: networks
          .map(network => ({ ...network, connected: !!connected && network.ssid === connected }))
          .sort((a, b) => b.connected - a.connected || b.signal - a.signal),
      };
    },

    // Join a network and get an address (the helper does it: an open network is `ifconfig ssid`, a
    // protected one goes through wpa_supplicant). The password travels on standard input.
    async wifiConnect(ssid, password) {
      validateWifiInput(ssid, password);
      await checkHelper();
      await priv("connect", [ssid], { input: `${password || ""}\n`, timeout: 60000 });
      return this.wifiStatus();
    },

    // At kernel start: join the best remembered network that is in range. Quiet when there is
    // nothing to do: no radio, no one-time setup, nothing remembered, or the user switched the radio
    // off. Resolves to what the helper printed ("connected NAME", "already NAME", "none", ...).
    async wifiAutoConnect() {
      if (!(await this.wifiAvailable())) return "no-radio";
      try {
        await checkHelper();
      } catch (error) {
        if (error.code === "WIFI_SETUP") return "no-setup";
        throw error;
      }
      return String(await priv("reconnect", [], { timeout: 150000 })).trim();
    },

    // Forget what was learned about the radio and the helper (the next call looks again).
    refresh() {
      wifiAvailableCache = null;
      helperChecked = false;
    },

    // The names of the remembered networks (never their passwords).
    async wifiSaved() {
      await checkHelper();
      return String(await priv("list")).split("\n").map(line => line.trim()).filter(Boolean);
    },

    // Leave the current network; it stays remembered but is not rejoined by itself.
    async wifiDisconnect() {
      await checkHelper();
      await priv("disconnect");
      return this.wifiStatus();
    },

    // Remove a remembered network (its password goes with it).
    async wifiForget(ssid) {
      validateWifiInput(ssid);
      await checkHelper();
      await priv("forget", [ssid]);
    },

    // mixer(8) on FreeBSD 15 takes levels from 0.00 to 1.00 ("vol=0.50:0.50"). Confirmed on
    // 15.2-RC2: "vol=42:42" is clamped to 1.00, so the percentage is sent as a fraction.
    async setVolume(percent) {
      const level = Math.max(0, Math.min(100, Math.round(Number(percent))));
      if (!Number.isFinite(level)) throw new Error("Invalid volume.");
      const fraction = (level / 100).toFixed(2);
      await run("mixer", [`vol=${fraction}:${fraction}`]);
      return level;
    },

    // hw.acpi.battery.life is the charge in percent; the sysctl is missing without a battery.
    async hasBattery() {
      try {
        const life = parseInt(await run("sysctl", ["-n", "hw.acpi.battery.life"]), 10);
        return Number.isFinite(life) && life >= 0 && life <= 100;
      } catch {
        return false;
      }
    },

    // { level: 0-100 | null, charging: true | false | null }. hw.acpi.battery.state: 1 discharging, 2 charging, 0 full or idle.
    async batteryState() {
      const read = async name => { try { return parseInt(await run("sysctl", ["-n", name]), 10); } catch { return NaN; } };
      const [life, acline] = await Promise.all([read("hw.acpi.battery.life"), read("hw.acpi.acline")]);
      return { level: life >= 0 && life <= 100 ? life : null, charging: Number.isFinite(acline) ? acline === 1 : null };
    },

    // shutdown(8): -p powers the machine off after halting (-h alone only halts).
    shutdownCommand(minutes = 1) {
      return { command: "shutdown", args: ["-p", `+${Math.max(1, Math.floor(minutes))}`] };
    },

    // shutdown(8) is mode 4554 root:operator: only root and the "operator" group may run it
    // (confirmed on 15.2-RC2: a user in "wheel" but not "operator" gets "permission denied").
    async canPower() {
      if (typeof process.getuid === "function" && process.getuid() === 0) return true;
      try {
        return String(await run("id", ["-Gn"])).trim().split(/\s+/).includes("operator");
      } catch {
        return false;
      }
    },

    // Real power off or restart of the computer, right now. Only these two actions exist.
    powerCommand(action) {
      if (action === "shutdown") return { command: "shutdown", args: ["-p", "now"] };
      if (action === "reboot") return { command: "shutdown", args: ["-r", "now"] };
      throw new Error("Unknown power action.");
    },
    async power(action) {
      const { command, args } = this.powerCommand(action);
      await run(command, args);
    },
  };
}

module.exports = { createFreebsdSystem, findDoas, UNAVAILABLE, parseScan, parseInterface, validateWifiInput, signalPercent, HELPER, HELPER_VERSION };
