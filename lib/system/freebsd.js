"use strict";

// FreeBSD side of the system calls (volume, battery, power).
//
// Every command is run with execFile and an argument list: no shell, so nothing the user typed
// can be turned into a command. Every command here is read from the FreeBSD manual pages and
// checked where docs/freebsd/SYSTEM-CALLS.md says so. What is not here (Bluetooth) answers
// "not available" instead of running a Linux tool by mistake.

const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");

const UNAVAILABLE = "Not available on FreeBSD yet.";

function defaultRun(file, args) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { timeout: 10000, windowsHide: true }, (error, stdout) => {
      if (error) return reject(error);
      resolve(String(stdout || ""));
    });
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

// wpa_supplicant.conf for one network. The SSID goes in as hex, so quotes or spaces in it cannot
// break the file; a 64-digit password is the raw key, anything else a passphrase.
function wpaConfig(ssid, password) {
  const hexSsid = Buffer.from(ssid, "utf8").toString("hex");
  const psk = /^[0-9a-fA-F]{64}$/.test(password) ? password : `"${password}"`;
  return [
    "# Written by hyadeOS. Holds a Wi-Fi password: keep it readable by root only.",
    "ctrl_interface=/var/run/wpa_supplicant",
    "update_config=0",
    "network={",
    `\tssid=${hexSsid}`,
    `\tpsk=${psk}`,
    "\tkey_mgmt=WPA-PSK",
    "}",
    "",
  ].join("\n");
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function createFreebsdSystem({
  run = defaultRun,
  stateDir = process.env.HYADEOS_WIFI_DIR || "/var/db/hyadeos",
  country = process.env.HYADEOS_WIFI_COUNTRY || "",
  files = fs,
  wait = sleep,
  killPid = (pid) => process.kill(pid, "SIGTERM"),
} = {}) {
  const confFile = path.join(stateDir, "wpa_supplicant-hyadeos.conf");
  const pidFile = path.join(stateDir, "wpa_supplicant-hyadeos.pid");
  const logFile = "/var/log/hyadeos-wpa.log";
  let wifiAvailableCache = null;

  // The interface the radio is reached through: an existing wlanN, or one created on the first
  // physical device (ath0, iwn0, iwm0...) that `net.wlan.devices` lists.
  async function wifiInterface({ create = true } = {}) {
    const names = String(await run("ifconfig", ["-l"]).catch(() => "")).trim().split(/\s+/);
    const existing = names.find(name => /^wlan\d+$/.test(name));
    if (existing) return existing;
    const devices = String(await run("sysctl", ["-n", "net.wlan.devices"]).catch(() => "")).trim().split(/\s+/).filter(Boolean);
    if (!devices.length) return null;
    if (!create) return "wlan0";
    const args = ["wlan0", "create", "wlandev", devices[0]];
    if (/^[A-Z]{2}$/.test(country)) args.push("country", country);
    await run("ifconfig", args);
    return "wlan0";
  }

  async function stopSupplicant() {
    try {
      const pid = parseInt(files.readFileSync(pidFile, "utf8"), 10);
      if (pid > 1) killPid(pid);
    } catch {}
    try { files.unlinkSync(pidFile); } catch {}
  }

  return {
    unavailable: UNAVAILABLE,

    // Is there a Wi-Fi radio at all? A VM has none; most laptops list one in net.wlan.devices.
    async wifiAvailable() {
      if (wifiAvailableCache !== null) return wifiAvailableCache;
      try {
        wifiAvailableCache = (await wifiInterface({ create: false })) !== null;
      } catch {
        wifiAvailableCache = false;
      }
      return wifiAvailableCache;
    },

    async wifiStatus() {
      const iface = await wifiInterface({ create: false });
      if (!iface) return { available: false, up: false, ssid: "", associated: false, ip: "" };
      const info = parseInterface(await run("ifconfig", [iface]).catch(() => ""));
      return { available: true, ...info };
    },

    async setWifiPower(on) {
      const iface = await wifiInterface();
      if (!iface) throw new Error("No Wi-Fi adapter found.");
      if (!on) await stopSupplicant();
      await run("ifconfig", [iface, on ? "up" : "down"]);
    },

    async wifiScan() {
      const iface = await wifiInterface();
      if (!iface) return { networks: [], connected: "" };
      await run("ifconfig", [iface, "up"]);
      const status = parseInterface(await run("ifconfig", [iface]).catch(() => ""));
      const networks = parseScan(await run("ifconfig", [iface, "scan"]));
      const connected = status.associated ? status.ssid : "";
      return {
        connected,
        networks: networks
          .map(network => ({ ...network, connected: !!connected && network.ssid === connected }))
          .sort((a, b) => b.connected - a.connected || b.signal - a.signal),
      };
    },

    // Join a network and get an address. An open network is just `ifconfig ssid`; a protected
    // one needs wpa_supplicant for the WPA handshake. The password goes to a file readable by
    // root only, never to a command line (ps would show it).
    async wifiConnect(ssid, password) {
      validateWifiInput(ssid, password);
      const iface = await wifiInterface();
      if (!iface) throw new Error("No Wi-Fi adapter found.");
      await stopSupplicant();
      // Drop whatever the radio is joined to: otherwise "associated" below could be the OLD
      // network and a wrong password would look like a success.
      await run("ifconfig", [iface, "down"]).catch(() => {});
      await run("ifconfig", [iface, "up"]);

      if (password) {
        files.mkdirSync(stateDir, { recursive: true, mode: 0o700 });
        files.writeFileSync(confFile, wpaConfig(ssid, password), { mode: 0o600 });
        // A new supplicant owns the interface: stop an older one (the rc.d service, a manual run).
        await run("killall", ["wpa_supplicant"]).catch(() => {});
        await run("wpa_supplicant", ["-B", "-i", iface, "-D", "bsd", "-c", confFile, "-P", pidFile, "-f", logFile]);
      } else {
        await run("killall", ["wpa_supplicant"]).catch(() => {});
        await run("ifconfig", [iface, "ssid", ssid, "up"]);
      }

      // Wait for the radio to join (a wrong password never does), then ask for an address.
      let joined = false;
      for (let attempt = 0; attempt < 20 && !joined; attempt++) {
        if (attempt) await wait(1000);
        const now = parseInterface(await run("ifconfig", [iface]).catch(() => ""));
        joined = now.associated && now.ssid === ssid;
      }
      if (!joined) {
        await stopSupplicant();
        await run("ifconfig", [iface, "down"]).catch(() => {});
        await run("ifconfig", [iface, "up"]).catch(() => {});
        const error = new Error(password ? "Could not join the network: check the password." : "Could not join the network.");
        error.code = "WIFI_NOT_JOINED";
        throw error;
      }
      await run("killall", ["dhclient"]).catch(() => {});
      await run("dhclient", [iface]);
      return parseInterface(await run("ifconfig", [iface]).catch(() => ""));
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

module.exports = { createFreebsdSystem, UNAVAILABLE, parseScan, parseInterface, validateWifiInput, wpaConfig, signalPercent };
