// The speaker volume on Linux. Which program can set it depends on the sound system: wpctl (PipeWire), pactl
// (PulseAudio and PipeWire), amixer (ALSA). The first one that answers is remembered.
"use strict";

const childProcess = require("node:child_process");

// "Volume: 0.45 [MUTED]" / "Volume: front-left: 29491 /  45% / ..." / "Front Left: Playback 29491 [45%] [on]" -> 45
function parseLevel(text) {
  const share = String(text).match(/^Volume:\s*(\d+(?:\.\d+)?)(?:\s|$)/m);
  const percent = String(text).match(/(\d{1,3})%/);
  const level = percent ? Number(percent[1]) : share ? Math.round(Number(share[1]) * 100) : NaN;
  return Number.isFinite(level) ? Math.min(100, level) : null;
}

const TOOLS = [
  { file: "wpctl", get: ["get-volume", "@DEFAULT_AUDIO_SINK@"], set: level => ["set-volume", "@DEFAULT_AUDIO_SINK@", `${level}%`] },
  { file: "pactl", get: ["get-sink-volume", "@DEFAULT_SINK@"], set: level => ["set-sink-volume", "@DEFAULT_SINK@", `${level}%`] },
  { file: "amixer", get: ["-D", "pulse", "sget", "Master"], set: level => ["-D", "pulse", "sset", "Master", `${level}%`] },
  { file: "amixer", get: ["sget", "Master"], set: level => ["sset", "Master", `${level}%`] }
];

function createLinuxVolume({ execFile = childProcess.execFile, ttlMs = 5000, now = Date.now } = {}) {
  const run = (file, args) => new Promise((resolve, reject) =>
    execFile(file, args, { timeout: 4000, windowsHide: true, env: { ...process.env, LC_ALL: "C" } }, (error, stdout) => error ? reject(error) : resolve(String(stdout || ""))));
  let tool = null;
  let cached = { at: 0, level: null };
  let pending = null;

  async function look() {
    for (const candidate of tool ? [tool, ...TOOLS.filter(other => other !== tool)] : TOOLS) {
      const level = await run(candidate.file, candidate.get).then(parseLevel, () => null);
      if (level !== null) { tool = candidate; return level; }
    }
    tool = null;
    return null;
  }
  // The real level, or null when nothing here can tell (the desktop then says the volume is not available).
  async function read() {
    if (cached.at && now() - cached.at < ttlMs) return cached.level;
    pending ??= look().then(level => { cached = { at: now(), level }; pending = null; return level; });
    return pending;
  }
  async function set(level) {
    if (!tool) await look();
    if (!tool) throw Object.assign(new Error("No program here can set the volume (wpctl, pactl or amixer)."), { code: "NO_VOLUME" });
    await run(tool.file, tool.set(level));
    cached = { at: now(), level };
  }
  return { read, set };
}

module.exports = { createLinuxVolume, parseLevel };
