// These run the FreeBSD shell scripts: they need a Unix shell.
const test = process.platform === "win32" ? require("node:test").skip : require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const SCRIPT = path.join(__dirname, "..", "freebsd", "setup-wifi.sh");
const HELPER_SRC = path.join(__dirname, "..", "freebsd", "hyadeos-wifi.sh");

const fakeRoot = (doas) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "wifisetup-"));
  if (doas !== undefined) {
    fs.mkdirSync(path.join(root, "usr/local/etc"), { recursive: true });
    fs.writeFileSync(path.join(root, "usr/local/etc/doas.conf"), doas);
  }
  return root;
};
const run = (root, ...args) => spawnSync("sh", [SCRIPT, ...args], { env: { ...process.env, HYADEOS_ROOT: root }, encoding: "utf8" });
const read = (root, rel) => fs.readFileSync(path.join(root, rel), "utf8");
const RULE = "permit nopass davide as root cmd /usr/local/libexec/hyadeos-wifi";

test("both scripts parse with the system shell", () => {
  for (const file of [SCRIPT, HELPER_SRC]) assert.equal(spawnSync("sh", ["-n", file], { encoding: "utf8" }).status, 0, file);
});

test("setup: a root-owned COPY of the helper, executable, and one doas rule for that user", () => {
  const root = fakeRoot("permit persist :wheel\n");
  const r = run(root, "davide");
  assert.equal(r.status, 0, r.stderr);
  const helper = path.join(root, "usr/local/libexec/hyadeos-wifi");
  assert.equal(fs.readFileSync(helper, "utf8"), fs.readFileSync(HELPER_SRC, "utf8"), "a copy, not a link");
  assert.ok(!fs.lstatSync(helper).isSymbolicLink());
  assert.equal(fs.statSync(helper).mode & 0o777, 0o755);
  const conf = read(root, "usr/local/etc/doas.conf");
  assert.match(conf, /^permit persist :wheel$/m, "the existing rules stay");
  assert.equal(conf.split("\n").filter(l => l === RULE).length, 1);
  assert.match(conf, /# hyadeos-wifi begin\n.*\n# hyadeos-wifi end/s);
  assert.equal(fs.statSync(path.join(root, "usr/local/etc/doas.conf")).mode & 0o777, 0o644);
});

test("setup twice, or for another user, leaves exactly one rule", () => {
  const root = fakeRoot();
  run(root, "davide");
  run(root, "davide");
  run(root, "paola");
  const conf = read(root, "usr/local/etc/doas.conf");
  assert.equal(conf.split("\n").filter(l => l.startsWith("permit nopass")).length, 1);
  assert.match(conf, /permit nopass paola as root cmd/);
  assert.doesNotMatch(conf, /davide/);
});

test("--country and --regdomain write the radio settings, root-only folder", () => {
  const root = fakeRoot();
  assert.equal(run(root, "davide", "--country", "IT", "--regdomain", "ETSI").status, 0);
  assert.equal(read(root, "var/db/hyadeos/wlan.conf"), "country=IT\nregdomain=ETSI\n");
  assert.equal(fs.statSync(path.join(root, "var/db/hyadeos")).mode & 0o777, 0o700);
});

test("bad arguments are refused and write nothing", () => {
  for (const args of [[], ["davide", "--country", "italy"], ["davide", "--regdomain", "ET SI"], ["da vide"], ["davide", "--bogus"], ["davide", "--country"]]) {
    const root = fakeRoot();
    const r = run(root, ...args);
    assert.notEqual(r.status, 0, JSON.stringify(args));
    assert.ok(!fs.existsSync(path.join(root, "usr/local/libexec/hyadeos-wifi")), JSON.stringify(args));
  }
});

test("--undo removes the helper, the rule and the settings, and keeps the other rules", () => {
  const root = fakeRoot("permit persist :wheel\n");
  run(root, "davide", "--country", "IT");
  for (const f of ["known", "radio-off", "wpa_supplicant-hyadeos.conf"]) fs.writeFileSync(path.join(root, "var/db/hyadeos", f), "x");
  const r = run(root, "--undo", "davide");
  for (const f of ["known", "radio-off", "wpa_supplicant-hyadeos.conf"]) assert.ok(!fs.existsSync(path.join(root, "var/db/hyadeos", f)), f);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(!fs.existsSync(path.join(root, "usr/local/libexec/hyadeos-wifi")));
  assert.ok(!fs.existsSync(path.join(root, "var/db/hyadeos/wlan.conf")));
  const conf = read(root, "usr/local/etc/doas.conf");
  assert.equal(conf, "permit persist :wheel\n");
});

test("the final check message names the helper's real version, not a number written in the script", () => {
  const text = fs.readFileSync(SCRIPT, "utf8");
  assert.doesNotMatch(text, /must print \d/);
  const version = spawnSync("sed", ["-n", "s/^VERSION=//p", HELPER_SRC], { encoding: "utf8" }).stdout.trim();
  assert.equal(version, require("../lib/system/freebsd").HELPER_VERSION);
});
