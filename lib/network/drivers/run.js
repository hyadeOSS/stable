// Runs a command WITHOUT a shell and with a time limit: what the Linux, Windows and macOS drivers use.
// A slow command becomes an error with code WIFI_TIMEOUT (the manager shows it as "took too long"), never a
// hang. The driver gets the command's text output; anything it needs to understand is parsed in pure functions
// that the tests feed with real output.
"use strict";

const childProcess = require("node:child_process");

function createRunner({ execFile = childProcess.execFile, timeout = 20000 } = {}) {
  return function run(command, args = [], { timeout: limit = timeout, env, input } = {}) {
    return new Promise((resolve, reject) => {
      const child = execFile(command, args, {
        timeout: limit, windowsHide: true, maxBuffer: 4 * 1024 * 1024, encoding: "utf8",
        env: env ? { ...process.env, ...env } : process.env,
      }, (error, stdout, stderr) => {
        if (!error) return resolve({ stdout: String(stdout || ""), stderr: String(stderr || "") });
        const out = String(stdout || ""), err = String(stderr || "");
        if (error.killed || error.code === "ETIMEDOUT") {
          const timeoutError = new Error("The Wi-Fi took too long to answer. Try again in a moment.");
          timeoutError.code = "WIFI_TIMEOUT";
          return reject(timeoutError);
        }
        if (error.code === "ENOENT") {
          const missing = new Error(`${command} is not installed.`);
          missing.code = "WIFI_SETUP";
          return reject(missing);
        }
        // The text the tool printed is what says why (a wrong password, no such network): keep it.
        error.stdout = out; error.stderr = err;
        error.detail = (err || out).trim().slice(0, 400);
        error.message = error.detail || error.message;
        reject(error);
      });
      if (input !== undefined && child && child.stdin) child.stdin.end(input);
    });
  };
}

// The Wi-Fi address from os.networkInterfaces(): the first IPv4 of an interface that matches.
function ipv4Of(interfaces, matches) {
  for (const [name, list] of Object.entries(interfaces || {})) {
    if (!matches(name)) continue;
    const found = (list || []).find(entry => entry.family === "IPv4" && !entry.internal);
    if (found) return found.address;
  }
  return "";
}

module.exports = { createRunner, ipv4Of };
