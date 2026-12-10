// Picks the driver for this operating system.
"use strict";

function createDriverFor(platform, { freebsdSystem } = {}) {
  if (platform === "freebsd" && freebsdSystem) return require("./freebsd").createFreebsdDriver(freebsdSystem);
  if (platform === "linux") return require("./linux").createLinuxDriver();
  if (platform === "win32") return require("./win32").createWin32Driver();
  if (platform === "darwin") return require("./darwin").createDarwinDriver();
  return require("./unsupported").createUnsupportedDriver(platform);
}

module.exports = { createDriverFor };
