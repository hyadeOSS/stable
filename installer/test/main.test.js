// Tests for main.js of the installer. Run:  node --test installer/test   (needs only Node 18+, no Electron)
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const m = require("../main.js");

const quiet = { log() {}, error() {} };
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "hyadeos-installer-test-"));
const write = (root, rel, text) => { const p = path.join(root, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); };
const read = (root, rel) => fs.readFileSync(path.join(root, rel), "utf8");
const system = (root, version, extra = {}) => {
  write(root, "version.json", JSON.stringify({ version }));
  write(root, "server.js", `server ${version}`);
  write(root, "launcher.js", `launcher ${version}`);
  for (const [rel, text] of Object.entries(extra)) write(root, rel, text);
};
const cleanup = (...dirs) => dirs.forEach(d => { try { fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch (e) { /* temp */ } });

test("version order is semantic: a release is newer than its own betas, beta.10 than beta.4", () => {
  assert.equal(m.isNewer("2.0.5", "2.0.4"), true);
  assert.equal(m.isNewer("2.0.4", "2.0.4"), false);
  assert.equal(m.isNewer("2.0.3", "2.0.4"), false);
  assert.equal(m.isNewer("2.1.0", "2.1.0-beta.4"), true, "the old comparison said the opposite");
  assert.equal(m.isNewer("2.1.0-beta.4", "2.1.0"), false);
  assert.equal(m.isNewer("2.1.0-beta.10", "2.1.0-beta.4"), true);
  assert.equal(m.isNewer("2.1.0-beta.2", "2.1.0-beta.4"), false);
  assert.equal(m.isNewer("2.0.5", "2.1.0-beta.1"), false, "a stable older than the installed beta does not replace it");
  assert.equal(m.isNewer("2.1.1", "2.1.0-beta.4"), true);
  assert.equal(m.isNewer("2.0.5", null), true);
});

test("the version order of a name that is not a semantic version stays the old one (Insiders builds)", () => {
  assert.equal(m.isNewer("2.0.5", "2.5.1_DEVPREVIEW3"), false);
  assert.equal(m.isNewer("3.0.0", "2.5.1_DEVPREVIEW3"), true);
  assert.equal(m.isNewer("2.5.1_DEVPREVIEW3", "2.0.4"), m.naiveIsNewer("2.5.1_DEVPREVIEW3", "2.0.4"));
});

test("installing a release over an Insiders build replaces its code, keeps the data and leaves the Insiders channel", () => {
  const bundled = tmp(), data = tmp(), runtime = path.join(data, "system");
  try {
    system(bundled, "2.1.3", { "lib/new.js": "new" });
    system(runtime, "2.5.1_DEVPREVIEW5", { "config.json": JSON.stringify({ updateChannel: "insiders", theme: "light" }), "keys.json": "MY KEYS", "desktop/home/notes.txt": "MY NOTES" });
    assert.equal(m.prepareRuntimeSystem({ bundledSystem: bundled, runtimeSystem: runtime, log: quiet }), true);
    assert.equal(read(runtime, "server.js"), "server 2.1.3");
    assert.equal(read(runtime, "lib/new.js"), "new");
    assert.deepEqual(JSON.parse(read(runtime, "config.json")), { updateChannel: "stable", theme: "light" });
    assert.equal(read(runtime, "keys.json"), "MY KEYS");
    assert.equal(read(runtime, "desktop/home/notes.txt"), "MY NOTES");
    // Now it is a release: the same installer leaves it alone.
    assert.equal(m.prepareRuntimeSystem({ bundledSystem: bundled, runtimeSystem: runtime, log: quiet }), false);
  } finally { cleanup(bundled, data); }
});

test("the update channel goes back to stable from beta or insiders; stable and a broken config.json are left alone", () => {
  const dir = tmp();
  try {
    write(dir, "config.json", JSON.stringify({ updateChannel: "beta" }));
    assert.equal(m.resetInsiderChannel(dir, { log: quiet }), true);
    assert.equal(JSON.parse(read(dir, "config.json")).updateChannel, "stable");
    assert.equal(m.resetInsiderChannel(dir, { log: quiet }), false, "already stable");
    write(dir, "config.json", "{ not json");
    assert.equal(m.resetInsiderChannel(dir, { log: quiet }), false);
    assert.equal(read(dir, "config.json"), "{ not json");
    assert.equal(m.resetInsiderChannel(path.join(dir, "missing"), { log: quiet }), false);
  } finally { cleanup(dir); }
});

test("installing a release always brings the stable channel, whatever the old copy followed", () => {
  const bundled = tmp(), data = tmp(), runtime = path.join(data, "system");
  try {
    system(bundled, "2.1.3");
    system(runtime, "2.1.2", { "config.json": JSON.stringify({ updateChannel: "insiders" }) });
    assert.equal(m.prepareRuntimeSystem({ bundledSystem: bundled, runtimeSystem: runtime, log: quiet }), true);
    assert.equal(JSON.parse(read(runtime, "config.json")).updateChannel, "stable");
  } finally { cleanup(bundled, data); }
});

test("a fresh install copies the bundled system", () => {
  const bundled = tmp(), data = tmp(), runtime = path.join(data, "system");
  try {
    system(bundled, "2.0.5", { "desktop/a.html": "a" });
    assert.equal(m.prepareRuntimeSystem({ bundledSystem: bundled, runtimeSystem: runtime, log: quiet }), true);
    assert.equal(read(runtime, "server.js"), "server 2.0.5");
    assert.equal(read(runtime, "desktop/a.html"), "a");
  } finally { cleanup(bundled, data); }
});

test("a newer installer replaces the code but never the user's data", () => {
  const bundled = tmp(), data = tmp(), runtime = path.join(data, "system");
  try {
    system(bundled, "2.0.5", { "lib/new.js": "new" });
    system(runtime, "2.0.4", { "config.json": "MY SETTINGS", "desktop/home/notes.txt": "MY NOTES", "keys.json": "MY KEYS" });
    assert.equal(m.prepareRuntimeSystem({ bundledSystem: bundled, runtimeSystem: runtime, log: quiet }), true);
    assert.equal(read(runtime, "server.js"), "server 2.0.5");
    assert.equal(read(runtime, "lib/new.js"), "new");
    assert.equal(read(runtime, "config.json"), "MY SETTINGS");
    assert.equal(read(runtime, "desktop/home/notes.txt"), "MY NOTES");
    assert.equal(read(runtime, "keys.json"), "MY KEYS");
  } finally { cleanup(bundled, data); }
});

test("the same version leaves the copy alone, so updates installed from Settings persist", () => {
  const bundled = tmp(), data = tmp(), runtime = path.join(data, "system");
  try {
    system(bundled, "2.0.5");
    system(runtime, "2.0.5", { "server.js": "UPDATED BY OTA" });
    assert.equal(m.prepareRuntimeSystem({ bundledSystem: bundled, runtimeSystem: runtime, log: quiet }), false);
    assert.equal(read(runtime, "server.js"), "UPDATED BY OTA");
  } finally { cleanup(bundled, data); }
});

test("first start after the rename: the data comes over from the hyadeOSS folder, the code from the installer", () => {
  const bundled = tmp(), appData = tmp();
  const legacy = path.join(appData, "hyadeOSS"), userData = path.join(appData, "hyadeOS"), runtime = path.join(userData, "system");
  try {
    system(bundled, "2.0.5", { "lib/kernel-guard.js": "guard" });
    system(path.join(legacy, "system"), "2.0.4", { "config.json": "MY SETTINGS", "desktop/home/notes.txt": "MY NOTES", "lib/old.js": "old" });
    write(legacy, "Cache/big.bin", "x".repeat(50)); write(legacy, "GPUCache/g.bin", "g"); write(legacy, "Local Storage/leveldb/1.ldb", "kept");
    const from = m.migrateLegacyData({ appData, userData, runtimeSystem: runtime, bundledSystem: bundled, log: quiet });
    assert.equal(from, legacy);
    assert.equal(read(runtime, "config.json"), "MY SETTINGS", "settings kept");
    assert.equal(read(runtime, "desktop/home/notes.txt"), "MY NOTES", "notes kept");
    assert.equal(read(userData, "Local Storage/leveldb/1.ldb"), "kept", "the app's own data kept");
    assert.equal(read(runtime, "server.js"), "server 2.0.5", "the code is the installer's");
    assert.equal(read(runtime, "lib/kernel-guard.js"), "guard");
    assert.equal(fs.existsSync(path.join(userData, "Cache")), false, "caches are not copied");
    assert.equal(fs.existsSync(path.join(userData, "GPUCache")), false);
    assert.equal(read(path.join(legacy, "system"), "config.json"), "MY SETTINGS", "the old folder is left as it was");
  } finally { cleanup(bundled, appData); }
});

test("a copy left half updated (a beta, interrupted) is repaired by installing", () => {
  const bundled = tmp(), appData = tmp();
  const legacy = path.join(appData, "hyadeOSS"), userData = path.join(appData, "hyadeOS"), runtime = path.join(userData, "system");
  try {
    system(bundled, "2.0.5");
    // New launcher, old server, missing pieces: what an update killed at 70% leaves. Version still says beta.
    system(path.join(legacy, "system"), "2.1.0-beta.1", { "launcher.js": "NEW LAUNCHER", "server.js": "OLD SERVER", "config.json": "MY SETTINGS" });
    fs.rmSync(path.join(legacy, "system", "version.json")); write(path.join(legacy, "system"), "version.json", JSON.stringify({ version: "2.1.0-beta.1" }));
    m.migrateLegacyData({ appData, userData, runtimeSystem: runtime, bundledSystem: bundled, log: quiet });
    assert.equal(read(runtime, "launcher.js"), "launcher 2.0.5");
    assert.equal(read(runtime, "server.js"), "server 2.0.5");
    assert.equal(read(runtime, "config.json"), "MY SETTINGS");
    // And prepareRuntimeSystem afterwards has nothing left to do (same version as the bundle).
    assert.equal(m.prepareRuntimeSystem({ bundledSystem: bundled, runtimeSystem: runtime, log: quiet }), false);
  } finally { cleanup(bundled, appData); }
});

test("nothing is migrated when the new folder already has a system, or there is no old one", () => {
  const bundled = tmp(), appData = tmp();
  const legacy = path.join(appData, "hyadeOSS"), userData = path.join(appData, "hyadeOS"), runtime = path.join(userData, "system");
  try {
    system(bundled, "2.0.5");
    assert.equal(m.migrateLegacyData({ appData, userData, runtimeSystem: runtime, bundledSystem: bundled, log: quiet }), null, "no old folder");
    system(path.join(legacy, "system"), "2.0.4", { "config.json": "OLD" });
    system(runtime, "2.0.5", { "config.json": "NEW" });
    assert.equal(m.migrateLegacyData({ appData, userData, runtimeSystem: runtime, bundledSystem: bundled, log: quiet }), null, "already migrated");
    assert.equal(read(runtime, "config.json"), "NEW");
  } finally { cleanup(bundled, appData); }
});

test("the oldest name (mariowOS) is still brought over when hyadeOSS has nothing", () => {
  const bundled = tmp(), appData = tmp();
  const userData = path.join(appData, "hyadeOS"), runtime = path.join(userData, "system");
  try {
    system(bundled, "2.0.5");
    system(path.join(appData, "mariowOS", "system"), "2.0.2", { "config.json": "FROM MARIOW" });
    assert.equal(m.migrateLegacyData({ appData, userData, runtimeSystem: runtime, bundledSystem: bundled, log: quiet }), path.join(appData, "mariowOS"));
    assert.equal(read(runtime, "config.json"), "FROM MARIOW");
  } finally { cleanup(bundled, appData); }
});

test("the launcher gets both spellings of its environment", () => {
  const env = {};
  m.setLauncherEnvironment(env, "C:\\app\\hyadeOS.exe");
  assert.deepEqual(env, {
    HYADEOS_NODE_EXECUTABLE: "C:\\app\\hyadeOS.exe", HYADEOS_PACKAGED: "1",
    HYADEOSS_NODE_EXECUTABLE: "C:\\app\\hyadeOS.exe", HYADEOSS_PACKAGED: "1"
  });
});

test("outside Electron the file only exports: requiring it starts nothing", () => {
  assert.equal(typeof m.isNewer, "function");
  assert.equal(process.versions.electron, undefined);
});

test("replacing is clean: files the old code had and the new one dropped are gone, the data stays", () => {
  const bundled = tmp(), runtime = tmp();
  try {
    system(bundled, "2.2.0", { "lib/new.js": "new", "node_modules/pkg/index.js": "new", "desktop/index.html": "new desktop", "desktop/apps/calculator/index.html": "calc 2.2" });
    system(runtime, "2.1.0", {
      "lib/old-only.js": "old", "lib/new.js": "old", "desktop/old-page.html": "old", "desktop/apps/calculator/stale.js": "old",
      "node_modules/leftover/index.js": "old", "config.json": '{"name":"u"}', "keys.json": "[1]", "session.key": "k", "hyadeos.log": "log"
    });
    write(runtime, "desktop/apps/hyadecalc/index.html", "store app"); // installed by the user from the Store
    write(runtime, "extra-user-file.txt", "mine"); // not shipped by the installer: not ours
    assert.equal(m.prepareRuntimeSystem({ bundledSystem: bundled, runtimeSystem: runtime, log: quiet }), true);
    assert.equal(read(runtime, "version.json").includes("2.2.0"), true);
    assert.equal(read(runtime, "lib/new.js"), "new");
    for (const gone of ["lib/old-only.js", "desktop/old-page.html", "desktop/apps/calculator/stale.js", "node_modules/leftover/index.js"]) {
      assert.equal(fs.existsSync(path.join(runtime, gone)), false, `${gone} must be removed`);
    }
    assert.equal(read(runtime, "desktop/apps/calculator/index.html"), "calc 2.2");
    for (const kept of ["config.json", "keys.json", "session.key", "hyadeos.log", "extra-user-file.txt", "desktop/apps/hyadecalc/index.html"]) {
      assert.equal(fs.existsSync(path.join(runtime, kept)), true, `${kept} must stay`);
    }
    assert.equal(read(runtime, "config.json"), '{"name":"u"}');
  } finally { cleanup(bundled, runtime); }
});

test("a shipped default never overwrites the user's config.json", () => {
  const bundled = tmp(), runtime = tmp();
  try {
    system(bundled, "2.2.0", { "config.json": '{"default":true}' });
    system(runtime, "2.1.0", { "config.json": '{"mine":true}' });
    assert.equal(m.prepareRuntimeSystem({ bundledSystem: bundled, runtimeSystem: runtime, log: quiet }), true);
    assert.equal(read(runtime, "config.json"), '{"mine":true}');
  } finally { cleanup(bundled, runtime); }
});

test("a development checkout (a folder with .git) is never replaced", () => {
  const bundled = tmp(), runtime = tmp();
  try {
    system(bundled, "2.2.0");
    system(runtime, "2.1.0", { ".git/HEAD": "ref", "lib/mine.js": "work in progress" });
    assert.equal(m.prepareRuntimeSystem({ bundledSystem: bundled, runtimeSystem: runtime, log: quiet }), false);
    assert.equal(read(runtime, "lib/mine.js"), "work in progress");
    assert.equal(read(runtime, "server.js"), "server 2.1.0");
  } finally { cleanup(bundled, runtime); }
});

test("installing the stable release puts a Beta or Insiders channel back to stable", () => {
  const bundled = tmp(), runtime = tmp();
  try {
    system(bundled, "2.2.0");
    system(runtime, "2.1.0", { "config.json": '{"updateChannel":"beta","x":1}' });
    assert.equal(m.prepareRuntimeSystem({ bundledSystem: bundled, runtimeSystem: runtime, log: quiet }), true);
    assert.deepEqual(JSON.parse(read(runtime, "config.json")), { updateChannel: "stable", x: 1 });
  } finally { cleanup(bundled, runtime); }
});

test("a half-installed copy (no server.js) is cleaned and replaced", () => {
  const bundled = tmp(), runtime = tmp();
  try {
    system(bundled, "2.2.0", { "lib/new.js": "new" });
    write(runtime, "lib/broken.js", "half");
    write(runtime, "config.json", '{"keep":1}');
    assert.equal(m.prepareRuntimeSystem({ bundledSystem: bundled, runtimeSystem: runtime, log: quiet }), true);
    assert.equal(fs.existsSync(path.join(runtime, "lib/broken.js")), false);
    assert.equal(read(runtime, "config.json"), '{"keep":1}');
    assert.equal(read(runtime, "server.js"), "server 2.2.0");
  } finally { cleanup(bundled, runtime); }
});

test("channel builds are told from releases: only a plain X.Y.Z is a release", () => {
  for (const channel of ["2.5.1-FINAL", "2.5.1_DEVPREVIEW5", "2.1.0-beta.7", "2.5.1-rc.1", "3.0"]) assert.equal(m.isChannelBuild(channel), true, channel);
  for (const release of ["2.1.6", "2.0.4", " 10.20.30 "]) assert.equal(m.isChannelBuild(release), false, release);
  assert.equal(m.isChannelBuild(null), false);
});

test("an Insiders 2.5.1-FINAL copy (valid semver, higher number) is replaced by the stable release", () => {
  const bundled = tmp(), runtime = tmp();
  try {
    system(bundled, "2.1.6", { "lib/new.js": "new" });
    system(runtime, "2.5.1-FINAL", {
      "lib/new.js": "insiders", "lib/insiders-only.js": "insiders", ".github/workflows/x.yml": "x",
      ".rollback/manifest.json": "{}", ".rollback/files/server.js": "old server",
      "config.json": '{"updateChannel":"insiders","user":"me"}', "keys.json": "[1]"
    });
    assert.equal(m.prepareRuntimeSystem({ bundledSystem: bundled, runtimeSystem: runtime, log: quiet }), true);
    assert.equal(read(runtime, "version.json").includes("2.1.6"), true);
    assert.equal(read(runtime, "server.js"), "server 2.1.6");
    for (const gone of ["lib/insiders-only.js", ".github", ".rollback"]) assert.equal(fs.existsSync(path.join(runtime, gone)), false, `${gone} must be removed`);
    assert.deepEqual(JSON.parse(read(runtime, "config.json")), { updateChannel: "stable", user: "me" });
    assert.equal(read(runtime, "keys.json"), "[1]");
  } finally { cleanup(bundled, runtime); }
});

test("Insiders _DEVPREVIEW and Beta copies are replaced whatever their number", () => {
  for (const installed of ["2.5.1_DEVPREVIEW5", "2.1.0-beta.7", "9.9.9-FINAL"]) {
    const bundled = tmp(), runtime = tmp();
    try {
      system(bundled, "2.1.6");
      system(runtime, installed);
      assert.equal(m.prepareRuntimeSystem({ bundledSystem: bundled, runtimeSystem: runtime, log: quiet }), true, installed);
      assert.equal(read(runtime, "server.js"), "server 2.1.6", installed);
    } finally { cleanup(bundled, runtime); }
  }
});

test("a newer plain release (updated from Settings) is never replaced by an older installer", () => {
  const bundled = tmp(), runtime = tmp();
  try {
    system(bundled, "2.1.6");
    system(runtime, "2.1.9", { ".rollback/manifest.json": "{}" });
    assert.equal(m.prepareRuntimeSystem({ bundledSystem: bundled, runtimeSystem: runtime, log: quiet }), false);
    assert.equal(read(runtime, "server.js"), "server 2.1.9");
    assert.equal(fs.existsSync(path.join(runtime, ".rollback/manifest.json")), true, "nothing is touched when nothing is replaced");
  } finally { cleanup(bundled, runtime); }
});

// ---- The channel chosen in Settings must survive the next start ---------------------------------------------------

test("a channel build is replaced once per installer build, and a later switch to Insiders is kept", () => {
  const bundled = tmp(), runtime = tmp(), data = tmp();
  const stateFile = path.join(data, "installer-state.json");
  const prepare = () => m.prepareRuntimeSystem({ bundledSystem: bundled, runtimeSystem: runtime, stateFile, log: quiet });
  try {
    system(bundled, "2.1.8");
    system(runtime, "2.5.1-FINAL", { "config.json": JSON.stringify({ updateChannel: "insiders", name: "Ada" }) });
    assert.equal(prepare(), true, "first start of this installer: the stable system comes in");
    assert.equal(read(runtime, "server.js"), "server 2.1.8");
    assert.equal(JSON.parse(read(runtime, "config.json")).updateChannel, "stable");
    // The user now switches to Insiders in Settings: the update puts an Insiders build in place.
    system(runtime, "2.5.1_DEVPREVIEW5", { "config.json": JSON.stringify({ updateChannel: "insiders", name: "Ada" }) });
    for (let start = 0; start < 3; start++) {
      assert.equal(prepare(), false, "next starts leave the chosen channel alone");
      assert.equal(read(runtime, "server.js"), "server 2.5.1_DEVPREVIEW5");
      assert.equal(JSON.parse(read(runtime, "config.json")).updateChannel, "insiders");
    }
  } finally { cleanup(bundled, runtime, data); }
});

test("a plain stable start records the installer too, so a later Beta/Insiders choice is kept", () => {
  const bundled = tmp(), runtime = tmp(), data = tmp();
  const stateFile = path.join(data, "installer-state.json");
  const prepare = () => m.prepareRuntimeSystem({ bundledSystem: bundled, runtimeSystem: runtime, stateFile, log: quiet });
  try {
    system(bundled, "2.1.8");
    system(runtime, "2.1.8");
    assert.equal(prepare(), false);
    assert.equal(m.readInstallerState(stateFile), "2.1.8");
    system(runtime, "2.1.0-beta.7", { "config.json": JSON.stringify({ updateChannel: "beta" }) });
    assert.equal(prepare(), false);
    assert.equal(read(runtime, "server.js"), "server 2.1.0-beta.7");
  } finally { cleanup(bundled, runtime, data); }
});

test("a new installer build replaces a channel build again (once), and a broken state file counts as missing", () => {
  const bundled = tmp(), runtime = tmp(), data = tmp();
  const stateFile = path.join(data, "installer-state.json");
  const prepare = () => m.prepareRuntimeSystem({ bundledSystem: bundled, runtimeSystem: runtime, stateFile, log: quiet });
  try {
    system(bundled, "2.1.8");
    m.writeInstallerState(stateFile, "2.1.7", { log: quiet });
    system(runtime, "2.5.1_DEVPREVIEW5");
    assert.equal(prepare(), true, "2.1.8 is a new installer build");
    assert.equal(m.readInstallerState(stateFile), "2.1.8");
    system(runtime, "2.5.1_DEVPREVIEW5");
    assert.equal(prepare(), false, "...but only once");
    fs.writeFileSync(stateFile, "{ not json");
    assert.equal(m.readInstallerState(stateFile), null);
    assert.equal(prepare(), true, "unreadable state: decided on the versions, as before");
  } finally { cleanup(bundled, runtime, data); }
});

test("a fresh install records the installer version", () => {
  const bundled = tmp(), runtime = path.join(tmp(), "system"), data = tmp();
  const stateFile = path.join(data, "installer-state.json");
  try {
    system(bundled, "2.1.8");
    assert.equal(m.prepareRuntimeSystem({ bundledSystem: bundled, runtimeSystem: runtime, stateFile, log: quiet }), true);
    assert.equal(m.readInstallerState(stateFile), "2.1.8");
  } finally { cleanup(bundled, path.dirname(runtime), data); }
});
