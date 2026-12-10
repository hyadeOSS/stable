// Whether the Bluetooth radio is really on, for the Control Panel (it used to show what was saved, even if the
// radio had been switched off outside hyadeOS). Linux only for now (rfkill); anywhere else the answer is
// `null` = "not known" and the panel keeps the saved state. The answer is kept for a few seconds, so the
// panel reading it often does not run a command each time.
"use strict";

const childProcess = require("node:child_process");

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

function createBluetoothState({ platform = process.platform, execFile = childProcess.execFile, ttlMs = 5000, now = Date.now } = {}) {
  let cached = { at: 0, value: null };
  let pending = null;
  async function read() {
    if (platform !== "linux") return null;
    if (now() - cached.at < ttlMs) return cached.value;
    if (!pending) {
      pending = new Promise(resolve => {
        execFile("rfkill", ["list", "bluetooth"], { timeout: 3000, windowsHide: true }, (error, stdout) => resolve(error ? null : parseRfkill(stdout)));
      }).then(value => { cached = { at: now(), value }; pending = null; return value; });
    }
    return pending;
  }
  return { read, forget() { cached = { at: 0, value: null }; } };
}

module.exports = { createBluetoothState, parseRfkill };
