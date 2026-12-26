// Linux: NetworkManager through nmcli. Every call is execFile with an argument list (no shell), so a password
// with $ ; & ' " is just a password. "-t -e yes" prints a machine-readable table where ":" and "\" inside a
// name are escaped, so a network called "Café: guests" is read back whole.
"use strict";

const os = require("node:os");
const { NetworkError } = require("../manager");
const { createRunner, ipv4Of } = require("./run");

// Split one line of "nmcli -t -e yes" output into its fields.
function splitTerse(line) {
  const fields = [];
  let current = "";
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === "\\" && i + 1 < line.length) { current += line[++i]; continue; }
    if (ch === ":") { fields.push(current); current = ""; continue; }
    current += ch;
  }
  fields.push(current);
  return fields;
}

// nmcli -t -e yes -f SSID,SIGNAL,SECURITY,IN-USE dev wifi list
function parseScan(text) {
  const best = new Map();
  for (const line of String(text).split("\n")) {
    if (!line.trim()) continue;
    const [ssid, signal, security, inUse] = splitTerse(line);
    const name = (ssid || "").trim();
    if (!name) continue; // a hidden network has no name to show
    const entry = {
      ssid: name,
      signal: Math.max(0, Math.min(100, parseInt(signal, 10) || 0)),
      secured: !!security && security !== "--",
      connected: inUse === "*",
    };
    const before = best.get(name);
    if (!before) best.set(name, entry);
    else { before.signal = Math.max(before.signal, entry.signal); before.connected = before.connected || entry.connected; }
  }
  return [...best.values()].sort((a, b) => b.connected - a.connected || b.signal - a.signal);
}

// nmcli -t -e yes -f DEVICE,TYPE,STATE,CONNECTION device
function parseDevices(text) {
  return String(text).split("\n").filter(Boolean).map(line => {
    const [device, type, state, connection] = splitTerse(line);
    return { device, type, state, connection: connection || "" };
  });
}

// nmcli -t -e yes -f NAME,TYPE connection show
function parseSaved(text) {
  const names = [];
  for (const line of String(text).split("\n")) {
    const [name, type] = splitTerse(line);
    if (name && /wireless/.test(type || "") && !names.includes(name)) names.push(name);
  }
  return names;
}

// What nmcli says when a connect fails, as an error code.
function connectError(error) {
  const text = String((error && (error.detail || error.message)) || "");
  if (error && error.code === "WIFI_TIMEOUT") return error;
  if (/secrets were required|password|802-1x|key-mgmt|4-way handshake|no secrets/i.test(text)) return new NetworkError("BAD_PASSWORD", "Could not join. Check the password.", text);
  // The adapter first: "Device 'wlan9' not found" must not read as "that network is not in range".
  if (/no wi-?fi device|device .* not found|unavailable/i.test(text)) return new NetworkError("NO_RADIO", "No Wi-Fi adapter found.", text);
  if (/no network with ssid|not found/i.test(text)) return new NetworkError("FAILED", "That network is not in range.", text);
  return error;
}

function createLinuxDriver({ run = createRunner(), networkInterfaces = os.networkInterfaces } = {}) {
  // In English whatever the system's language is: "enabled" and the error texts below are read by this driver.
  const nmcli = (args, options) => run("nmcli", args, { ...options, env: { LC_ALL: "C.UTF-8", LANGUAGE: "" } });

  async function wifiDevice() {
    const { stdout } = await nmcli(["-t", "-e", "yes", "-f", "DEVICE,TYPE,STATE,CONNECTION", "device"]);
    return parseDevices(stdout).find(d => d.type === "wifi") || null;
  }

  return {
    name: "linux",
    async available() {
      try { return !!(await wifiDevice()); } catch (error) { if (error.code === "WIFI_SETUP") return false; throw error; }
    },
    async status() {
      const [radio, device] = await Promise.all([
        nmcli(["radio", "wifi"]).then(r => /enabled/i.test(r.stdout)).catch(() => false),
        wifiDevice().catch(() => null),
      ]);
      const associated = !!(device && device.state === "connected");
      return {
        up: radio, associated, ssid: associated ? device.connection : "",
        ip: associated ? ipv4Of(networkInterfaces(), name => name === device.device) : "",
      };
    },
    async scan() {
      const { stdout } = await nmcli(["-t", "-e", "yes", "-f", "SSID,SIGNAL,SECURITY,IN-USE", "device", "wifi", "list", "--rescan", "yes"], { timeout: 30000 });
      return { networks: parseScan(stdout) };
    },
    async connect(ssid, password, { onPhase } = {}) {
      if (onPhase) onPhase("joining");
      const args = ["--wait", "30", "device", "wifi", "connect", ssid];
      if (password) args.push("password", password);
      try { await nmcli(args, { timeout: 45000 }); } catch (error) { throw connectError(error); }
    },
    async disconnect() {
      const device = await wifiDevice();
      if (!device) throw new NetworkError("NO_RADIO", "No Wi-Fi adapter found.");
      await nmcli(["device", "disconnect", device.device]);
    },
    async setPower(on) { await nmcli(["radio", "wifi", on ? "on" : "off"]); },
    async saved() {
      const { stdout } = await nmcli(["-t", "-e", "yes", "-f", "NAME,TYPE", "connection", "show"]);
      return parseSaved(stdout);
    },
    async forget(ssid) { await nmcli(["connection", "delete", "id", ssid]); },
  };
}

module.exports = { createLinuxDriver, parseScan, parseDevices, parseSaved, splitTerse, connectError };
