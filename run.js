// Keeps the kernel running where there is no desktop launcher (launcher.js) to do it: `npm start`, a server, the
// FreeBSD service. It restarts the kernel after an update or a crash, and goes back to the previous version when an
// update does not start.
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");
const rollback = require("./lib/rollback");
const { envVar, envPair } = require("./lib/env");

const EXIT = Object.freeze({ SHUTDOWN: 20, UPDATE_RESTART: 21, KERNEL_REBOOT: 22, INSTALL_UPDATE: 23 });
const ROLLBACK_AFTER_FAILURES = 3;
const GIVE_UP_AFTER_FAILURES = 5;

function configuredPort() {
  if (envVar("PORT")) return envVar("PORT");
  try {
    const line = fs.readFileSync(path.join(__dirname, ".env"), "utf8").match(/^\s*HYADEOS_PORT\s*=\s*["']?(\d+)/m);
    if (line) return line[1];
  } catch { /* no .env */ }
  return "3000";
}

let child = null;
let stopping = false;
let failures = 0;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

function start({ install = false } = {}) {
  const instanceId = crypto.randomBytes(16).toString("hex");
  const marker = path.join(os.tmpdir(), `hyadeos-update-${process.pid}-${instanceId}.json`);
  const kernel = spawn(process.execPath, ["server.js"], {
    cwd: __dirname,
    stdio: "inherit",
    env: {
      ...process.env,
      HYADEOS_SUPERVISED: "1",
      ...envPair("BACKEND_INSTANCE_ID", instanceId),
      ...envPair("UPDATE_MARKER", marker),
      ...(install ? envPair("APPLY_STAGED", "1") : {})
    }
  });
  child = kernel;
  kernel.once("error", error => { console.error("[run] could not start the kernel:", error.message); ended(kernel, 1, null, marker); });
  kernel.once("exit", (code, signal) => ended(kernel, code, signal, marker));
  if (!install) void confirmStart(kernel, instanceId);
}

// An update counts as good once the new kernel answers.
async function confirmStart(kernel, instanceId) {
  const url = `http://127.0.0.1:${configuredPort()}/api/system/health`;
  while (child === kernel && !stopping) {
    try {
      const health = await (await fetch(url, { signal: AbortSignal.timeout(2000) })).json();
      if (health.instanceId === instanceId) {
        failures = 0;
        rollback.markRollbackVerified(__dirname);
        return;
      }
    } catch { /* not listening yet */ }
    await delay(500);
  }
}

// After an update of server.js a helper swaps the file and then writes the marker.
async function waitForMarker(marker) {
  const deadline = Date.now() + 70000;
  while (!stopping && Date.now() < deadline && !fs.existsSync(marker)) await delay(200);
}

async function ended(kernel, code, signal, marker) {
  if (child !== kernel) return;
  child = null;
  // Asked to stop: by the desktop, by this process or by whoever ran `kill`.
  if (stopping || code === 0 || code === EXIT.SHUTDOWN || signal === "SIGTERM" || signal === "SIGINT") {
    fs.rmSync(marker, { force: true });
    process.exit(code === EXIT.SHUTDOWN || signal ? 0 : code || 0);
  }
  if (code === EXIT.UPDATE_RESTART) await waitForMarker(marker);
  fs.rmSync(marker, { force: true });
  if (stopping) process.exit(0);
  if ([EXIT.UPDATE_RESTART, EXIT.KERNEL_REBOOT, EXIT.INSTALL_UPDATE].includes(code)) {
    failures = 0;
    return start({ install: code === EXIT.INSTALL_UPDATE });
  }

  failures++;
  console.error(`[run] the kernel stopped unexpectedly (${signal || code}).`);
  if (failures >= ROLLBACK_AFTER_FAILURES && rollback.canRollback(__dirname) && !rollback.readRollbackPoint(__dirname).verified) {
    try {
      const restored = rollback.restoreRollbackPoint(__dirname);
      console.error(`[run] update ${restored.toVersion || ""} did not start; restored ${restored.fromVersion || "the previous version"}.`);
      failures = 0;
      return start();
    } catch (error) { console.error("[run] could not restore the previous version:", error.message); }
  }
  if (failures >= GIVE_UP_AFTER_FAILURES) {
    console.error("[run] the kernel does not start. The messages above say why.");
    process.exit(1);
  }
  await delay(1000 * failures);
  if (!stopping) start();
}

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    stopping = true;
    if (child) child.kill(signal);
    else process.exit(0);
    setTimeout(() => process.exit(0), 10000).unref();
  });
}

start();
