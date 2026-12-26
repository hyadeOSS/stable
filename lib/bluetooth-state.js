// Whether the Bluetooth radio is really on, for the Control Panel (it used to show what was saved, even if the
// radio had been switched off outside hyadeOS). Linux only for now (rfkill); anywhere else the answer is
// `null` = "not known" and the panel keeps the saved state. The answer is kept for a few seconds, so the
// panel reading it often does not run a command each time.
"use strict";

const childProcess = require("node:child_process");
const fs = require("node:fs");

// The text of `rfkill list bluetooth` -> true (on), false (off, soft or hard blocked) or null (no adapter / unreadable).
function parseRfkill(text) {
  const blocks = String(text || "").split(/\n(?=\d+:)/).filter(block => /bluetooth/i.test(block));
  if (!blocks.length) return null;
  let on = null;
  for (const block of blocks) {
    const soft = /soft blocked:\s*(yes|no)/i.exec(block);
    const hard = /hard blocked:\s*(yes|no)/i.exec(block);
    if (!soft && !hard) continue;
    const blocked = (soft && soft[1].toLowerCase() === "yes") || (hard && hard[1].toLowerCase() === "yes");
    on = on === true ? true : !blocked;
  }
  return on;
}

// `bluetoothctl devices` -> [{ mac, name }]
function parseDevices(text) {
  return String(text || "").split("\n").map(line => line.trim().match(/^Device\s+([0-9A-F:]{17})\s+(.+)$/i))
    .filter(Boolean).map(match => ({ mac: match[1], name: match[2] }));
}
// Both `bluetoothctl info` ("Connected: yes") and a line of `blueutil --paired` ("..., not connected, ...").
const saysConnected = text => /^\s*Connected:\s*yes\b/im.test(text) || /(^|,\s*)connected\b/i.test(text);

function createBluetoothState({ platform = process.platform, execFile = childProcess.execFile, readdir = fs.readdirSync, ttlMs = 5000, now = Date.now } = {}) {
  let cached = { at: 0, value: null };
  let pending = null;
  let listing = null;
  // bluetoothctl waits for ever when its service is not running, so every call has a time limit.
  const run = (file, args, timeout = 4000) => new Promise((resolve, reject) =>
    execFile(file, args, { timeout, windowsHide: true, env: { ...process.env, LC_ALL: "C" } }, (error, stdout) => error ? reject(error) : resolve(String(stdout || ""))));

  // false: this computer certainly has no Bluetooth adapter. null: not known on this system.
  function hasAdapter() {
    if (platform !== "linux") return null;
    try { return readdir("/sys/class/bluetooth").length > 0; } catch { return false; }
  }
  async function read() {
    if (platform !== "linux") return null;
    if (now() - cached.at < ttlMs) return cached.value;
    if (!pending) {
      pending = run("rfkill", ["list", "bluetooth"], 3000).then(parseRfkill, () => null)
        .then(value => { cached = { at: now(), value }; pending = null; return value; });
    }
    return pending;
  }
  // The paired devices of a Linux computer with their real state. Requests that arrive together share one answer.
  function devices() {
    if (!listing) {
      listing = run("bluetoothctl", ["devices"]).then(text => Promise.all(parseDevices(text).slice(0, 30).map(async device => ({
        ...device, connected: await run("bluetoothctl", ["info", device.mac]).then(saysConnected, () => false)
      })))).finally(() => { listing = null; });
    }
    return listing;
  }
  // Connects or disconnects, whichever changes how the device is now -> true when it ends up connected. Throws when it fails.
  async function toggle(mac) {
    const linux = platform === "linux";
    const isConnected = () => linux ? run("bluetoothctl", ["info", mac]).then(saysConnected, () => false)
      : run("blueutil", ["--is-connected", mac]).then(text => text.trim() === "1", () => false);
    const wanted = !(await isConnected());
    const action = wanted ? "connect" : "disconnect";
    await run(linux ? "bluetoothctl" : "blueutil", [linux ? action : `--${action}`, mac], 30000);
    if (await isConnected() !== wanted) throw new Error(wanted ? "The device did not connect." : "The device did not disconnect.");
    return wanted;
  }
  return { read, hasAdapter, devices, toggle, forget() { cached = { at: 0, value: null }; } };
}

module.exports = { createBluetoothState, parseRfkill, parseDevices, saysConnected };
