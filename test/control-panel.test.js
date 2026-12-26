const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { writeFileAtomic, readConfigFile, saveConfigFile } = require("../lib/config-store");
const { validateQuickSetting, parseVolume } = require("../lib/quick-settings");
const { isWiredInterface, wiredInterfaces } = require("../lib/network/interfaces");
const { createBluetoothState, parseRfkill } = require("../lib/bluetooth-state");

const root = path.join(__dirname, "..");
const read = file => fs.readFileSync(path.join(root, file), "utf8");
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "hy-cfg-"));

test("config-store: an atomic write leaves no temporary file and keeps the last good copy", () => {
  const dir = tmp(), file = path.join(dir, "config.json");
  saveConfigFile(file, { a: 1 });
  saveConfigFile(file, { a: 2 });
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), { a: 2 });
  assert.deepEqual(JSON.parse(fs.readFileSync(file + ".bak", "utf8")), { a: 1 });
  assert.deepEqual(fs.readdirSync(dir).filter(n => n.endsWith(".tmp")), []);
});

test("config-store: a failed write keeps the old file and removes the temporary one", () => {
  const dir = tmp(), file = path.join(dir, "config.json");
  fs.writeFileSync(file, "{\"ok\":true}");
  const target = path.join(dir, "folder");
  fs.mkdirSync(target);                       // renaming a file over a directory fails
  assert.throws(() => writeFileAtomic(target, "x"));
  assert.deepEqual(fs.readdirSync(dir).filter(n => n.endsWith(".tmp")), []);
  assert.equal(fs.readFileSync(file, "utf8"), "{\"ok\":true}");
});

test("config-store: a broken config falls back to the backup and is kept as .broken", () => {
  const dir = tmp(), file = path.join(dir, "config.json");
  saveConfigFile(file, { good: true });
  saveConfigFile(file, { good: true, more: 1 });
  fs.writeFileSync(file, "{\"cut\":");
  const logs = [];
  const got = readConfigFile(file, { log: m => logs.push(m) });
  assert.equal(got.from, "backup");
  assert.deepEqual(got.data, { good: true });
  assert.equal(fs.readFileSync(file + ".broken", "utf8"), "{\"cut\":");
  assert.ok(logs.length >= 1);
});

test("config-store: without file or backup the defaults are used and nothing throws", () => {
  const dir = tmp(), file = path.join(dir, "config.json");
  assert.equal(readConfigFile(file).from, "none");
  fs.writeFileSync(file, "[1,2]");
  assert.equal(readConfigFile(file).from, "none");
});

test("config-store: a broken file is never copied over a good backup", () => {
  const dir = tmp(), file = path.join(dir, "config.json");
  saveConfigFile(file, { v: 1 });
  saveConfigFile(file, { v: 2 });
  fs.writeFileSync(file, "garbage");
  saveConfigFile(file, { v: 3 });
  assert.deepEqual(JSON.parse(fs.readFileSync(file + ".bak", "utf8")), { v: 1 });
});

test("quick settings: only known settings with the right type are accepted", () => {
  assert.equal(validateQuickSetting("wifi", true).ok, true);
  assert.equal(validateQuickSetting("wifi", "yes").ok, false);
  assert.equal(validateQuickSetting("powerMode", "Performance").ok, true);
  assert.equal(validateQuickSetting("powerMode", "Turbo").ok, false);
  assert.equal(validateQuickSetting("volume", 50).ok, false);
  for (const bad of ["__proto__", "constructor", "nope", "", undefined, 5, null]) {
    assert.equal(validateQuickSetting(bad, true).ok, false, String(bad));
  }
});

test("parseVolume: 0 to 100 only", () => {
  assert.equal(parseVolume(70), 70);
  assert.equal(parseVolume("45"), 45);
  assert.equal(parseVolume(33.6), 34);
  for (const bad of [NaN, "abc", "", -1, 101, null, undefined, {}, [], Infinity]) assert.equal(parseVolume(bad), null, String(bad));
});

test("wired interfaces: wireless, virtual and VPN adapters are left out", () => {
  assert.equal(isWiredInterface("Ethernet"), true);
  assert.equal(isWiredInterface("em0"), true);
  for (const n of ["Wi-Fi", "wlan0", "vEthernet (WSL)", "VirtualBox Host-Only", "Tailscale", "ZeroTier One", "Bluetooth Network"]) assert.equal(isWiredInterface(n), false, n);
  assert.equal(isWiredInterface("en0", "darwin"), false);
  assert.equal(isWiredInterface("en5", "darwin"), true);
  const found = wiredInterfaces({
    em0: [{ family: "IPv4", address: "10.0.0.2", internal: false }],
    lo0: [{ family: "IPv4", address: "127.0.0.1", internal: true }],
    wlan0: [{ family: "IPv4", address: "10.0.0.3", internal: false }],
    em1: [{ family: "IPv6", address: "fe80::1", internal: false }],
  }, "freebsd");
  assert.deepEqual(found, [{ name: "em0", ip: "10.0.0.2" }]);
});

test("bluetooth: rfkill output is read, and the answer is kept for a few seconds", async () => {
  const off = "0: hci0: Bluetooth\n\tSoft blocked: yes\n\tHard blocked: no\n";
  const on = "0: hci0: Bluetooth\n\tSoft blocked: no\n\tHard blocked: no\n";
  assert.equal(parseRfkill(off), false);
  assert.equal(parseRfkill(on), true);
  assert.equal(parseRfkill(""), null);
  let calls = 0, clock = 1_000_000;
  const state = createBluetoothState({ platform: "linux", now: () => clock, execFile: (f, a, o, cb) => { calls++; cb(null, on); } });
  assert.equal(await state.read(), true);
  assert.equal(await state.read(), true);
  assert.equal(calls, 1);
  state.forget();
  await state.read();
  assert.equal(calls, 2);
  const other = createBluetoothState({ platform: "freebsd", execFile: () => { throw new Error("must not run"); } });
  assert.equal(await other.read(), null);
});

test("source guard: one save path, no flashing switch, one volume path", () => {
  const server = read("server.js");
  assert.ok(!/writeFileSync\(configFile/.test(server), "config.json must only be written by saveConfig()");
  assert.ok(!read("desktop/apps/settings/assets/lab.html").includes("set-flashing"), "flashing cannot be allowed from the UI");
  const desktop = read("desktop/com.hyadeos.desktop.html");
  assert.ok(!/(get|set)Item\(.hmos_system_volume/.test(desktop), "the volume has one source of truth: the server");
  assert.ok(desktop.includes("/api/system/set-volume"));
  assert.ok(!/invalidKeywords/.test(read("desktop/apps/settings/index.html")), "the wired filter lives on the server only");
});
