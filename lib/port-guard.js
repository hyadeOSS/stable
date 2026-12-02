// hyadeOS launcher guard: the kernel's port (3000) is already taken.
// (C) 2026 mariowstech and the hyadeOS team - Licensed under the Apache License, Version 2.0
//
// The kernel is a child process of the launcher. If the launcher is closed badly (crash, task killed, an installer
// that ends the main process) the kernel can stay alive on its own and keep the port. The next start then fails
// with EADDRINUSE ("kernel failed to bind its HTTP server") until the user kills that process by hand.
// These helpers find out who holds the port and, only when it is an orphaned hyadeOS kernel, stop it.
// Plain functions with injectable I/O, so they are tested without Electron.

const net = require("net");
const { execFile } = require("child_process");

// Resolves true when nothing is listening on host:port.
function isPortFree(port, host = "127.0.0.1") {
  return new Promise(resolve => {
    const server = net.createServer();
    server.once("error", () => resolve(false));
    server.once("listening", () => server.close(() => resolve(true)));
    server.listen(port, host);
  });
}

// PIDs that LISTEN on `port`, from `netstat -ano` (Windows) or `lsof -t` (macOS, Linux) output.
function parseListeningPids(output, port, platform = process.platform) {
  const pids = new Set();
  const text = String(output || "");
  if (platform === "win32") {
    for (const line of text.split(/\r?\n/)) {
      const parts = line.trim().split(/\s+/);
      // TCP  127.0.0.1:3000  0.0.0.0:0  LISTENING  1234     (the state word is localised on some systems)
      if (parts.length < 5 || parts[0].toUpperCase() !== "TCP") continue;
      const local = parts[1];
      if (local.slice(local.lastIndexOf(":") + 1) !== String(port)) continue;
      if (!/^0\.0\.0\.0:0$|^\[::\]:0$|^\*:0$/.test(parts[2])) continue; // a listener has no remote end
      const pid = Number(parts[parts.length - 1]);
      if (Number.isInteger(pid) && pid > 0) pids.add(pid);
    }
  } else {
    for (const token of text.split(/\s+/)) {
      const pid = Number(token);
      if (Number.isInteger(pid) && pid > 0) pids.add(pid);
    }
  }
  return [...pids];
}

function run(command, args, execFn = execFile) {
  return new Promise(resolve => {
    try {
      execFn(command, args, { windowsHide: true, timeout: 8000, encoding: "utf8" }, (error, stdout) => resolve(error && !stdout ? "" : String(stdout || "")));
    } catch (error) { resolve(""); }
  });
}

async function findListeningPids(port, { platform = process.platform, execFn = execFile } = {}) {
  const output = platform === "win32"
    ? await run("netstat", ["-ano", "-p", "TCP"], execFn)
    : await run("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-t"], execFn);
  return parseListeningPids(output, port, platform);
}

// Ends a process and what it started.
function killPid(pid, { platform = process.platform, execFn = execFile, killFn = process.kill.bind(process) } = {}) {
  return new Promise(resolve => {
    if (platform === "win32") {
      try { execFn("taskkill", ["/pid", String(pid), "/t", "/f"], { windowsHide: true, timeout: 8000 }, () => resolve()); }
      catch (error) { resolve(); }
      return;
    }
    try { killFn(pid, "SIGTERM"); } catch (error) { /* already gone */ }
    setTimeout(() => { try { killFn(pid, "SIGKILL"); } catch (error) { /* gone */ } resolve(); }, 1500);
  });
}

async function waitUntilFree(port, host, { tries = 20, delayMs = 250, isFree = isPortFree } = {}) {
  for (let i = 0; i < tries; i++) {
    if (await isFree(port, host)) return true;
    await new Promise(resolve => setTimeout(resolve, delayMs));
  }
  return false;
}

// Makes sure `port` can be bound. Returns:
//   { free: true }                                   nothing was in the way, or an old hyadeOS kernel was stopped
//   { free: false, foreign: true,  pids }            a program that is not a hyadeOS kernel holds it: never touched
//   { free: false, foreign: false, pids, reason }    an old kernel was found but could not be stopped
// `requestHealth()` must resolve the parsed /api/system/health JSON of whatever answers on the port, or reject.
async function ensurePortFree({
  port, host = "127.0.0.1", ownPids = [process.pid], requestHealth,
  isFree = isPortFree, findPids = findListeningPids, kill = killPid, wait = waitUntilFree, log = console
}) {
  if (await isFree(port, host)) return { free: true };
  let health = null;
  try { health = await requestHealth(); } catch (error) { /* not a hyadeOS kernel, or not an HTTP server */ }
  const isKernel = !!health && health.status === "ok" && typeof health.instanceId === "string" && health.instanceId.length > 0;
  const pids = (await findPids(port)).filter(pid => !ownPids.includes(pid));
  if (!isKernel) {
    log.error(`[sniffer]: port ${port} is used by another program${pids.length ? ` (PID ${pids.join(", ")})` : ""}.`);
    return { free: false, foreign: true, pids };
  }
  if (!pids.length) return { free: false, foreign: false, pids, reason: "could not find the process holding the port" };
  log.warn(`[sniffer]: an old hyadeOS kernel still holds port ${port} (PID ${pids.join(", ")}); stopping it.`);
  for (const pid of pids) await kill(pid);
  const freed = await wait(port, host, { isFree });
  return freed ? { free: true } : { free: false, foreign: false, pids, reason: "the old kernel did not stop" };
}

module.exports = { isPortFree, parseListeningPids, findListeningPids, killPid, waitUntilFree, ensurePortFree };
