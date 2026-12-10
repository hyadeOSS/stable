// What the Control Panel may change through POST /api/system/quick-settings. Every setting has a type; anything
// else (a typo, a key meant for another place, `__proto__`) is refused instead of being written into config.json.
"use strict";

const POWER_MODES = Object.freeze(["Balanced", "Performance", "Battery Saver"]);
const TOGGLES = Object.freeze(["wifi", "bluetooth", "airplane", "dnd", "nightLight"]);

// -> { ok: true, value } | { ok: false, error }
function validateQuickSetting(setting, value) {
  if (typeof setting !== "string") return { ok: false, error: "Missing setting." };
  if (TOGGLES.includes(setting)) {
    return typeof value === "boolean" ? { ok: true, value } : { ok: false, error: `${setting} must be true or false.` };
  }
  if (setting === "powerMode") {
    return POWER_MODES.includes(value) ? { ok: true, value } : { ok: false, error: `powerMode must be one of: ${POWER_MODES.join(", ")}.` };
  }
  if (setting === "volume") return { ok: false, error: "The volume is set with /api/system/set-volume." };
  return { ok: false, error: `Unknown setting: ${setting.slice(0, 40)}.` };
}

// The volume, 0 to 100, from whatever a client sent. NaN, text and out-of-range numbers are refused, not guessed.
function parseVolume(value) {
  const number = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  if (typeof number !== "number" || !Number.isFinite(number)) return null;
  if (number < 0 || number > 100) return null;
  return Math.round(number);
}

module.exports = { validateQuickSetting, parseVolume, POWER_MODES, TOGGLES };
