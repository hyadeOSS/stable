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

    // mixer(8) on FreeBSD 15 takes levels from 0.00 to 1.00 ("vol=0.50:0.50"). Confirmed on
    // 15.2-RC2: "vol=42:42" is clamped to 1.00, so the percentage is sent as a fraction.
    async setVolume(percent) {
      const level = Math.max(0, Math.min(100, Math.round(Number(percent))));
      if (!Number.isFinite(level)) throw new Error("Invalid volume.");
      const fraction = (level / 100).toFixed(2);
      await run("mixer", [`vol=${fraction}:${fraction}`]);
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

    // shutdown(8) is mode 4554 root:operator: only root and the "operator" group may run it
    // (confirmed on 15.2-RC2: a user in "wheel" but not "operator" gets "permission denied").
    async canPower() {
      if (typeof process.getuid === "function" && process.getuid() === 0) return true;
      try {
        return String(await run("id", ["-Gn"])).trim().split(/\s+/).includes("operator");
      } catch {
        return false;
      }
    },

    // Real power off or restart of the computer, right now. Only these two actions exist.
    powerCommand(action) {
      if (action === "shutdown") return { command: "shutdown", args: ["-p", "now"] };
      if (action === "reboot") return { command: "shutdown", args: ["-r", "now"] };
      throw new Error("Unknown power action.");
    },
    async power(action) {
      const { command, args } = this.powerCommand(action);
      await run(command, args);
    },
  };
}

module.exports = { createFreebsdSystem, UNAVAILABLE };
