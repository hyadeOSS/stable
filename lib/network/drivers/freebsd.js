// The FreeBSD driver: a thin skin over lib/system/freebsd.js (which talks to the root helper through doas).
// The system layer keeps the parsing, the validation and the timeouts; this file only gives it the shape
// the network manager expects and the manager's error codes.
"use strict";

const { NetworkError, toNetworkError } = require("../manager");

function createFreebsdDriver(system) {
  const wrap = fn => async (...args) => {
    try { return await fn(...args); } catch (error) { throw toNetworkError(error); }
  };
  return {
    name: "freebsd",
    available: wrap(() => system.wifiAvailable()),
    status: wrap(async () => {
      const info = await system.wifiStatus();
      return { up: !!info.up, ssid: info.ssid || "", associated: !!info.associated, ip: info.ip || "" };
    }),
    scan: wrap(async () => {
      const { networks } = await system.wifiScan();
      return { networks };
    }),
    connect: wrap(async (ssid, password, { onPhase } = {}) => {
      if (onPhase) onPhase("joining");
      await system.wifiConnect(ssid, password);
    }),
    disconnect: wrap(() => system.wifiDisconnect().then(() => undefined)),
    setPower: wrap(on => system.setWifiPower(on)),
    saved: wrap(() => system.wifiSaved()),
    forget: wrap(ssid => system.wifiForget(ssid)),
    reconnect: wrap(() => system.wifiAutoConnect()),
    refresh: () => system.refresh(),
  };
}

module.exports = { createFreebsdDriver, NetworkError };
