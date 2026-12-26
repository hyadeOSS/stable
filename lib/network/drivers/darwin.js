// macOS: networksetup. The Wi-Fi interface is looked up (it is not always en0), and every call is execFile
// with arguments, no shell. The "airport" tool was removed from recent macOS; it is used only when present.
"use strict";

const fs = require("node:fs");
const os = require("node:os");
const { NetworkError } = require("../manager");
const { createRunner, ipv4Of } = require("./run");

const AIRPORT = "/System/Library/PrivateFrameworks/Apple80211.framework/Versions/Current/Resources/airport";

// networksetup -listallhardwareports: "Hardware Port: Wi-Fi\nDevice: en1\n..."
function parseWifiDevice(text) {
  const blocks = String(text).split(/\n\s*\n/);
  for (const block of blocks) {
    if (/^Hardware Port:\s*(Wi-?Fi|AirPort)\s*$/im.test(block)) {
      const match = block.match(/^Device:\s*(\S+)\s*$/m);
      if (match) return match[1];
    }
  }
  return "";
}

// airport -s: the name column is right-aligned and can hold spaces, so the line is read from the BSSID on.
function parseScan(text) {
  const best = new Map();
  for (const line of String(text).split("\n")) {
    const match = line.match(/^\s*(.*?)\s+((?:[0-9a-f]{1,2}:){5}[0-9a-f]{1,2})\s+(-\d+)\s+\S+\s+\S+\s+\S+\s+(.*?)\s*$/i);
    if (!match) continue;
    const ssid = match[1].trim();
    if (!ssid) continue;
    const signal = Math.max(0, Math.min(100, (parseInt(match[3], 10) + 100) * 2));
    const secured = match[4] !== "NONE" && match[4] !== "--";
    const before = best.get(ssid);
    if (!before) best.set(ssid, { ssid, signal, secured, connected: false });
    else before.signal = Math.max(before.signal, signal);
  }
  return [...best.values()].sort((a, b) => b.signal - a.signal);
}

// networksetup -getairportnetwork en0
function parseCurrent(text) {
  const match = String(text).match(/^Current Wi-?Fi Network:\s*(.+)$/im);
  return match ? match[1].trim() : "";
}

// networksetup -listpreferredwirelessnetworks en0: a header, then one name per line, indented.
function parseSaved(text) {
  return String(text).split("\n").slice(1).map(line => line.trim()).filter(Boolean);
}

// networksetup says "Failed to join network X." or "Error: ..." and still exits 0.
function joinError(text) {
  if (!/failed|error|could not/i.test(text)) return null;
  if (/password|incorrect|-3900|authentication/i.test(text)) return new NetworkError("BAD_PASSWORD", "Could not join. Check the password.", text);
  return new NetworkError("FAILED", String(text).trim().split("\n")[0] || "Could not join the network.", text);
}

function createDarwinDriver({ run = createRunner(), networkInterfaces = os.networkInterfaces, exists = fs.existsSync } = {}) {
  let device = null;
  async function wifiDevice() {
    if (device) return device;
    const { stdout } = await run("networksetup", ["-listallhardwareports"]);
    device = parseWifiDevice(stdout);
    if (!device) throw new NetworkError("NO_RADIO", "No Wi-Fi adapter found.");
    return device;
  }
  const setup = async (args, options) => run("networksetup", [args[0], await wifiDevice(), ...args.slice(1)], options);

  return {
    name: "darwin",
    async available() {
      try { await wifiDevice(); return true; } catch (error) { if (error.code === "NO_RADIO") return false; throw error; }
    },
    async status() {
      const dev = await wifiDevice();
      const power = await setup(["-getairportpower"]).then(r => /:\s*on/i.test(r.stdout)).catch(() => false);
      const ssid = power ? await setup(["-getairportnetwork"]).then(r => parseCurrent(r.stdout)).catch(() => "") : "";
      return { up: power, associated: !!ssid, ssid, ip: ssid ? ipv4Of(networkInterfaces(), name => name === dev) : "" };
    },
    async scan() {
      if (!exists(AIRPORT)) throw new NetworkError("UNSUPPORTED", "This macOS cannot list networks from here.");
      const { stdout } = await run(AIRPORT, ["-s"], { timeout: 30000 });
      const networks = parseScan(stdout);
      // Recent versions keep the tool but it only prints a warning: that is not "no networks around".
      if (!networks.length && !/\bBSSID\b/.test(stdout)) throw new NetworkError("UNSUPPORTED", "This macOS cannot list networks from here.");
      const current = await setup(["-getairportnetwork"]).then(r => parseCurrent(r.stdout)).catch(() => "");
      return { networks: networks.map(n => ({ ...n, connected: n.ssid === current })) };
    },
    async connect(ssid, password, { onPhase } = {}) {
      if (onPhase) onPhase("joining");
      const { stdout, stderr } = await setup(password ? ["-setairportnetwork", ssid, password] : ["-setairportnetwork", ssid], { timeout: 45000 });
      const error = joinError(stdout + "\n" + stderr);
      if (error) throw error;
    },
    async disconnect() { throw new NetworkError("UNSUPPORTED", "Disconnecting is not available on this system."); },
    async setPower(on) { await setup(["-setairportpower", on ? "on" : "off"]); },
    async saved() { const { stdout } = await setup(["-listpreferredwirelessnetworks"]); return parseSaved(stdout); },
    async forget(ssid) { await setup(["-removepreferredwirelessnetwork", ssid]); },
  };
}

module.exports = { createDarwinDriver, parseWifiDevice, parseScan, parseCurrent, parseSaved, joinError };
