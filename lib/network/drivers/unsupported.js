// A system whose Wi-Fi is still handled by the old code in server.js (Linux, Windows, macOS until they move
// to the network manager): the manager reports "no radio" and never runs a command.
"use strict";

function createUnsupportedDriver(name = "unsupported") {
  return {
    name,
    available: async () => false,
    status: async () => ({ up: false, ssid: "", associated: false, ip: "" }),
    scan: async () => ({ networks: [] }),
    connect: async () => { throw new Error("Wi-Fi is not available on this system."); },
    disconnect: async () => {},
    setPower: async () => { throw new Error("Wi-Fi is not available on this system."); },
  };
}

module.exports = { createUnsupportedDriver };
