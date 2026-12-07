"use strict";

// FreeBSD side of the system calls (volume, battery, power).
//
// Every command is run with execFile and an argument list: no shell, so nothing the user typed
// can be turned into a command. Every command here is a CANDIDATE read from the FreeBSD manual
// pages, not yet confirmed on a real machine (see docs/freebsd/SYSTEM-CALLS.md). What is not
// here (Wi-Fi, Bluetooth) answers "not available" instead of running a Linux tool by mistake.

const { execFile } = require("child_process");

const UNAVAILABLE = "Not available on FreeBSD yet.";

function defaultRun(file, args) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { timeout: 10000, windowsHide: true }, (error, stdout) => {
      if (error) return reject(error);
      resolve(String(stdout || ""));
    });
  });
}

function createFreebsdSystem({ run = defaultRun } = {}) {
  return {
    unavailable: UNAVAILABLE,

    // mixer(8): "vol=50:50" sets the left and right level of the default mixer.
    async setVolume(percent) {
      const level = Math.max(0, Math.min(100, Math.round(Number(percent))));
      if (!Number.isFinite(level)) throw new Error("Invalid volume.");
      await run("mixer", [`vol=${level}:${level}`]);
      return level;
    },

    // hw.acpi.battery.life is the charge in percent; the sysctl is missing without a battery.
    async hasBattery() {
      try {
        const life = parseInt(await run("sysctl", ["-n", "hw.acpi.battery.life"]), 10);
        return Number.isFinite(life) && life >= 0 && life <= 100;
      } catch {
        return false;
      }
    },

    // shutdown(8): -p powers the machine off after halting (-h alone only halts).
    shutdownCommand(minutes = 1) {
      return { command: "shutdown", args: ["-p", `+${Math.max(1, Math.floor(minutes))}`] };
    },
  };
}

module.exports = { createFreebsdSystem, UNAVAILABLE };
