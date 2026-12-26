// Entry point of the INSTALLED hyadeOS app (electron-builder). Development keeps using
// `npm run start-os` (system/launcher.js directly).
//
// The installer ships a copy of system/ under resources/system, which is read-only once
// installed. hyadeOS updates itself and keeps its data next to its code, so the system
// runs from a writable copy in the user's app-data folder:
//   - first start: resources/system is copied there;
//   - after installing a newer hyadeOS: the new files are copied over the old ones
//     (the bundle contains no user data, so config, notes and keys are never touched);
//   - otherwise the copy is left alone, so OTA updates installed from Settings persist.
// The kernel then runs with Electron's own Node.js: no separate Node install is needed.
//
// The data folder is named after the app, so the rename hyadeOSS -> hyadeOS moves it from
// %APPDATA%\hyadeOSS to %APPDATA%\hyadeOS. The old folder is brought over once (migrateLegacyData),
// and its code is replaced by the bundled one: the bundle holds no user data, so this is safe, and it
// repairs a copy that an interrupted update left half replaced.

const fs = require("fs");
const path = require("path");

// ---- Version order ------------------------------------------------------------------------------------

const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

function parseVersion(version) {
  const match = SEMVER.exec(String(version || "").trim());
  if (!match) return null;
  return { release: [Number(match[1]), Number(match[2]), Number(match[3])], prerelease: match[4] ? match[4].split(".") : [] };
}

// Semantic Versioning order: 2.1.0 is newer than 2.1.0-beta.4, and beta.10 is newer than beta.4.
// (The old comparison read "2.1.0-beta.4" as 2.1.0.0.4, which made a release look older than its own beta.)
function compareVersions(left, right) {
  for (let i = 0; i < 3; i++) {
    if (left.release[i] !== right.release[i]) return left.release[i] < right.release[i] ? -1 : 1;
  }
  const a = left.prerelease, b = right.prerelease;
  if (!a.length && !b.length) return 0;
  if (!a.length) return 1;
  if (!b.length) return -1;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i] === undefined) return -1;
    if (b[i] === undefined) return 1;
    const x = /^\d+$/.test(a[i]), y = /^\d+$/.test(b[i]);
    if (x && y) { if (Number(a[i]) !== Number(b[i])) return Number(a[i]) < Number(b[i]) ? -1 : 1; }
    else if (x !== y) return x ? -1 : 1;
    else if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  }
  return 0;
}

// The comparison used before semantic versions: numeric, part by part. Kept for names that are not a
// semantic version (an Insiders build such as "2.5.1_DEVPREVIEW3"), so those behave as they always did.
function naiveIsNewer(candidate, current) {
  if (!current) return true;
  const a = String(candidate || "").split(/[.-]/).map(Number);
  const b = String(current).split(/[.-]/).map(Number);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = Number.isFinite(a[i]) ? a[i] : 0;
    const y = Number.isFinite(b[i]) ? b[i] : 0;
    if (x !== y) return x > y;
  }
  return false;
}

function isNewer(candidate, current) {
  if (!current) return true;
  const a = parseVersion(candidate), b = parseVersion(current);
  if (a && b) return compareVersions(a, b) > 0;
  return naiveIsNewer(candidate, current);
}

// ---- The writable copy of the system --------------------------------------------------------------------

function readVersion(systemDir, fileSystem = fs) {
  try { return JSON.parse(fileSystem.readFileSync(path.join(systemDir, "version.json"), "utf8")).version || null; }
  catch (e) { return null; }
}

// Chromium's caches and lock files are rebuilt on their own: not worth copying.
const SKIP_WHEN_MIGRATING = /[\\/](?:Cache|Code Cache|GPUCache|DawnCache|ShaderCache|GrShaderCache|Singleton[^\\/]*)(?:[\\/]|$)/;

// Folders the data may still be in, newest name first: the app was called mariowOS, then hyadeOSS.
const LEGACY_DATA_FOLDERS = ["hyadeOSS", "mariowOS"];

// First start under the new name: bring the old data folder over once, then put the bundled code over the
// copied code. Returns the folder it migrated from, or null.
function migrateLegacyData({ appData, userData, runtimeSystem, bundledSystem, fileSystem = fs, log = console }) {
  if (fileSystem.existsSync(path.join(runtimeSystem, "server.js"))) return null; // already has a system
  for (const name of LEGACY_DATA_FOLDERS) {
    const legacy = path.join(appData, name);
    if (path.resolve(legacy) === path.resolve(userData)) continue;
    if (!fileSystem.existsSync(path.join(legacy, "system"))) continue;
    try {
      fileSystem.cpSync(legacy, userData, { recursive: true, force: false, filter: source => !SKIP_WHEN_MIGRATING.test(source) });
      log.log(`[installer]: migrated data from ${legacy}`);
      // The copied code may be old, or half replaced by an update that was interrupted: use the bundled one.
      // The bundle holds no user data (config, notes, keys), so nothing of the user's is overwritten.
      fileSystem.cpSync(bundledSystem, runtimeSystem, { recursive: true, force: true });
      log.log(`[installer]: system code refreshed from the installer (${readVersion(bundledSystem, fileSystem) || "?"})`);
      return legacy;
    } catch (error) {
      log.error(`[installer]: data migration from ${legacy} failed: ${error.message}`);
    }
  }
  return null;
}

// A release is a plain X.Y.Z ("2.1.6"). Anything else is a channel build: Insiders ("2.5.1_DEVPREVIEW5",
// "2.5.1-FINAL"), Beta ("2.1.0-beta.7") or any other suffix. Their number can look newer than any release (2.5 > 2.1), so
// comparing would keep that code for ever after installing a release over it (the "-FINAL" form is a valid semantic
// version, so it was compared and won). The installer brings the STABLE system on purpose: a channel build is always
// replaced (the data stays). A plain release is still only replaced by a newer one, so updates from Settings persist.
function isChannelBuild(version) {
  return !!version && !/^\d+\.\d+\.\d+$/.test(String(version).trim());
}
const isInsiderBuild = isChannelBuild; // the old name, kept for callers and tests

// The installer always brings the STABLE system: on a copy that followed Beta or Insiders the Updater would otherwise
// offer that build again. Only that one key of config.json changes. Returns true when it was changed.
function resetInsiderChannel(runtimeSystem, { fileSystem = fs, log = console } = {}) {
  const file = path.join(runtimeSystem, "config.json");
  try {
    if (!fileSystem.existsSync(file)) return false;
    const config = JSON.parse(fileSystem.readFileSync(file, "utf8"));
    const channel = config && typeof config === "object" ? String(config.updateChannel || "").toLowerCase() : "";
    if (channel !== "insiders" && channel !== "beta") return false;
    config.updateChannel = "stable";
    fileSystem.writeFileSync(file, JSON.stringify(config, null, 2));
    log.log(`[installer]: update channel set back to stable (was ${channel})`);
    return true;
  } catch (error) {
    log.error(`[installer]: could not reset the update channel: ${error.message}`);
    return false;
  }
}

// ---- Replacing the old code completely ------------------------------------------------------------------------

// What belongs to the user or to this PC and must survive every replacement (the kernel's own update list, plus the
// Store's record of installed apps). Everything else the installer ships is code and is replaced.
const KEEP_FILES = new Set(["config.json", "keys.json", "session.key", "spotify-token.json", ".env", "boot-mode.json", "sota-installed.json"]);
const STALE_FOLDERS = [".rollback", ".github"];
const isKept = name => KEEP_FILES.has(name) || /\.log$/i.test(name);

function removeTree(target, fileSystem, log) {
  try { fileSystem.rmSync(target, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
  catch (error) { log.error(`[installer]: could not remove ${target}: ${error.message}`); }
}

// A clean replacement: every file and folder that the new system ships is removed from the old copy first (so nothing
// of the old code is left behind: renamed, deleted or half-updated files), then the new one is copied in. Not touched:
// the user's data (KEEP_FILES, logs), anything the new system does not ship, Store apps installed by the user
// (desktop/apps/<id> that is not one of the bundled apps) and a developer's checkout (a folder with .git).
function replaceSystemCode({ bundledSystem, runtimeSystem, fileSystem = fs, log = console }) {
  if (fileSystem.existsSync(path.join(runtimeSystem, ".git"))) {
    log.log("[installer]: the system folder is a git checkout (development): left alone");
    return false;
  }
  fileSystem.mkdirSync(runtimeSystem, { recursive: true });
  // Left by the old code: the update's rollback point (restoring it would bring the OLD files back) and the
  // repository's own .github folder from a copy made out of a zip. Neither is user data.
  for (const leftover of STALE_FOLDERS) removeTree(path.join(runtimeSystem, leftover), fileSystem, log);
  for (const entry of fileSystem.readdirSync(bundledSystem, { withFileTypes: true })) {
    if (isKept(entry.name)) continue;
    const target = path.join(runtimeSystem, entry.name);
    if (entry.name === "desktop" && entry.isDirectory()) {
      removeDesktopCode(path.join(bundledSystem, "desktop"), target, fileSystem, log);
    } else {
      removeTree(target, fileSystem, log);
    }
  }
  fileSystem.cpSync(bundledSystem, runtimeSystem, { recursive: true, force: true, filter: source => {
    const relative = path.relative(bundledSystem, source);
    return !(relative && !relative.includes(path.sep) && isKept(relative) && fileSystem.existsSync(path.join(runtimeSystem, relative)));
  } });
  return true;
}

// desktop/ is code, except desktop/apps/<id> folders that the Store installed for the user.
function removeDesktopCode(bundledDesktop, runtimeDesktop, fileSystem, log) {
  if (!fileSystem.existsSync(runtimeDesktop)) return;
  for (const entry of fileSystem.readdirSync(runtimeDesktop, { withFileTypes: true })) {
    const target = path.join(runtimeDesktop, entry.name);
    if (entry.name !== "apps" || !entry.isDirectory()) { removeTree(target, fileSystem, log); continue; }
    for (const app of fileSystem.readdirSync(target, { withFileTypes: true })) {
      const shipped = fileSystem.existsSync(path.join(bundledDesktop, "apps", app.name));
      if (shipped || !app.isDirectory()) removeTree(path.join(target, app.name), fileSystem, log);
    }
  }
}

// Which installer build already prepared this data folder. It lives in the data folder next to `system/` (never inside
// it), so a replacement of the code does not remove it. Without it the "replace Insiders/Beta" rule would run at EVERY
// start and undo a channel the user chose later in Settings (the system went back to stable after each update).
function readInstallerState(stateFile, fileSystem = fs) {
  try {
    const state = JSON.parse(fileSystem.readFileSync(stateFile, "utf8"));
    return state && typeof state.appliedVersion === "string" ? state.appliedVersion : null;
  } catch (error) { return null; }
}
function writeInstallerState(stateFile, version, { fileSystem = fs, log = console } = {}) {
  try {
    fileSystem.mkdirSync(path.dirname(stateFile), { recursive: true });
    fileSystem.writeFileSync(stateFile, JSON.stringify({ appliedVersion: version }));
  } catch (error) { log.error(`[installer]: could not save the installer state: ${error.message}`); }
}

// Runs at every start, but the system is only touched once per installer build: the first start after this installer
// was installed. After that the user's own choice stays (an update to Insiders or Beta, a newer stable from Settings).
// `stateFile` is optional: without it every call decides on the versions alone.
function prepareRuntimeSystem({ bundledSystem, runtimeSystem, stateFile, fileSystem = fs, log = console }) {
  const bundled = readVersion(bundledSystem, fileSystem);
  const installed = fileSystem.existsSync(path.join(runtimeSystem, "server.js")) ? readVersion(runtimeSystem, fileSystem) : null;
  const remember = () => { if (stateFile && bundled) writeInstallerState(stateFile, bundled, { fileSystem, log }); };
  if (installed && stateFile && readInstallerState(stateFile, fileSystem) === bundled) return false;
  const fromInsiders = isChannelBuild(installed) && !!parseVersion(bundled) && !isChannelBuild(bundled);
  if (installed && !fromInsiders && !isNewer(bundled, installed)) { remember(); return false; }
  log.log(`[installer]: ${installed ? `${fromInsiders ? "replacing the channel build (Insiders/Beta)" : "upgrading"} ${installed} -> ${bundled}` : `installing ${bundled}`} in ${runtimeSystem}`);
  const replaced = replaceSystemCode({ bundledSystem, runtimeSystem, fileSystem, log });
  remember();
  if (!replaced) return false;
  resetInsiderChannel(runtimeSystem, { fileSystem, log });
  return true;
}

// The launcher starts the kernel as `<HYADEOS_NODE_EXECUTABLE> server.js`: use this very executable in Node
// mode; the launcher sets ELECTRON_RUN_AS_NODE for the kernel only (Chromium's own GPU/network helpers
// inherit this process's env and would break). Both spellings are set: the system in the data folder may be
// from before the rename (it reads HYADEOSS_*), or after it (it reads HYADEOS_* first).
function setLauncherEnvironment(env, executable) {
  for (const prefix of ["HYADEOS_", "HYADEOSS_"]) {
    env[prefix + "NODE_EXECUTABLE"] = executable;
    env[prefix + "PACKAGED"] = "1";
  }
}

function run() {
  const { app } = require("electron");
  const bundledSystem = path.join(process.resourcesPath, "system");
  const userData = app.getPath("userData");
  const runtimeSystem = path.join(userData, "system");
  migrateLegacyData({ appData: app.getPath("appData"), userData, runtimeSystem, bundledSystem });
  prepareRuntimeSystem({ bundledSystem, runtimeSystem, stateFile: path.join(userData, "installer-state.json") });
  setLauncherEnvironment(process.env, process.execPath);
  require(path.join(runtimeSystem, "launcher.js"));
}

module.exports = { KEEP_FILES, readInstallerState, writeInstallerState, replaceSystemCode, parseVersion, compareVersions, isNewer, naiveIsNewer, readVersion, migrateLegacyData, prepareRuntimeSystem, isInsiderBuild, isChannelBuild, resetInsiderChannel, setLauncherEnvironment, LEGACY_DATA_FOLDERS };

// Inside Electron this file is the entry point; under Node (the tests) it only exports the functions above.
if (process.versions.electron) run();
