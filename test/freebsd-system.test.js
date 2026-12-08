const test = require("node:test");
const assert = require("node:assert/strict");
const { createFreebsdSystem, UNAVAILABLE } = require("../lib/system/freebsd");

function recorder(results = {}) {
  const calls = [];
  const run = async (file, args) => {
    calls.push([file, ...args]);
    const key = [file, ...args].join(" ");
    if (results[key] instanceof Error) throw results[key];
    return results[key] ?? "";
  };
  return { calls, run };
}

test("volume uses mixer(8) with a 0-1 fraction and an argument list, never a shell", async () => {
  const { calls, run } = recorder();
  const system = createFreebsdSystem({ run });
  assert.equal(await system.setVolume(42), 42);
  assert.deepEqual(calls, [["mixer", "vol=0.42:0.42"]]);
});

test("volume is clamped to 0-100 and rejects a non-number", async () => {
  const { calls, run } = recorder();
  const system = createFreebsdSystem({ run });
  assert.equal(await system.setVolume(250), 100);
  assert.equal(await system.setVolume(-5), 0);
  await assert.rejects(system.setVolume("abc"), /Invalid volume/);
  assert.deepEqual(calls.map(call => call[1]), ["vol=1.00:1.00", "vol=0.00:0.00"]);
});

test("a failing mixer reports the error to the caller", async () => {
  const { run } = recorder({ "mixer vol=0.10:0.10": new Error("mixer: not found") });
  await assert.rejects(createFreebsdSystem({ run }).setVolume(10), /not found/);
});

test("battery: present for a percentage, absent for an error or nonsense", async () => {
  const key = "sysctl -n hw.acpi.battery.life";
  assert.equal(await createFreebsdSystem({ run: recorder({ [key]: "87\n" }).run }).hasBattery(), true);
  assert.equal(await createFreebsdSystem({ run: recorder({ [key]: "-1\n" }).run }).hasBattery(), false);
  assert.equal(await createFreebsdSystem({ run: recorder({ [key]: new Error("unknown oid") }).run }).hasBattery(), false);
  assert.equal(await createFreebsdSystem({ run: recorder({ [key]: "n/a" }).run }).hasBattery(), false);
});

test("shutdown powers off (-p), at least one minute out", () => {
  const system = createFreebsdSystem({ run: recorder().run });
  assert.deepEqual(system.shutdownCommand(1), { command: "shutdown", args: ["-p", "+1"] });
  assert.deepEqual(system.shutdownCommand(0), { command: "shutdown", args: ["-p", "+1"] });
  assert.deepEqual(system.shutdownCommand(5), { command: "shutdown", args: ["-p", "+5"] });
});

test("the not-available message is exposed for the routes that have no FreeBSD code yet", () => {
  assert.equal(createFreebsdSystem().unavailable, UNAVAILABLE);
});

test("server.js only builds the FreeBSD system on FreeBSD and guards the Linux-only tools", () => {
  const source = require("fs").readFileSync(require("path").join(__dirname, "..", "server.js"), "utf8");
  assert.match(source, /currentOS === "freebsd" \? require\("\.\/lib\/system\/freebsd"\)/);
  for (const guard of [
    /function setWifiPower\(on\) \{\n  if \(freebsdSystem\)/,
    /function setBluetoothPower\(on\) \{\n  if \(freebsdSystem\)/,
    /if \(freebsdSystem\) return freebsdSystem\.setVolume/,
    /if \(freebsdSystem\) return res\.status\(501\)/,
    /currentOS === "win32" \|\| freebsdSystem/,
    /if \(freebsdSystem\) return freebsdSystem\.hasBattery/,
  ]) assert.match(source, guard);
});

test("power commands: real power off and restart, nothing else", () => {
  const sys = createFreebsdSystem({ run: async () => "" });
  assert.deepStrictEqual(sys.powerCommand("shutdown"), { command: "shutdown", args: ["-p", "now"] });
  assert.deepStrictEqual(sys.powerCommand("reboot"), { command: "shutdown", args: ["-r", "now"] });
  assert.throws(() => sys.powerCommand("halt; rm -rf /"));
});

test("power() runs the command with an argument list", async () => {
  const calls = [];
  const sys = createFreebsdSystem({ run: async (file, args) => { calls.push([file, args]); return ""; } });
  await sys.power("reboot");
  assert.deepStrictEqual(calls, [["shutdown", ["-r", "now"]]]);
});

test("canPower: needs the operator group (or root)", async () => {
  const asRoot = typeof process.getuid === "function" && process.getuid() === 0;
  const withOp = createFreebsdSystem({ run: async () => "davide wheel operator video\n" });
  const without = createFreebsdSystem({ run: async () => "davide wheel video\n" });
  const broken = createFreebsdSystem({ run: async () => { throw new Error("no id"); } });
  assert.strictEqual(await withOp.canPower(), true);
  assert.strictEqual(await without.canPower(), asRoot);
  assert.strictEqual(await broken.canPower(), asRoot);
});

test("server.js: the power route exists only behind the FreeBSD guard and whitelists two actions", () => {
  const src = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "server.js"), "utf8");
  const start = src.indexOf("app.post('/api/system/power'");
  assert.ok(start > 0, "power route missing");
  const body = src.slice(start, start + 900);
  assert.match(body, /if \(!freebsdSystem\) return res\.status\(501\)/);
  assert.match(body, /action !== 'shutdown' && action !== 'reboot'/);
  assert.match(body, /canPower\(\)/);
});

test("rc.d service: starts the kernel under daemon(8) as a user, with a restart and checks", () => {
  const { execFileSync } = require("node:child_process");
  const file = require("node:path").join(__dirname, "..", "freebsd", "rc.d", "hyadeos");
  const text = require("node:fs").readFileSync(file, "utf8");
  execFileSync("sh", ["-n", file]); // valid shell
  assert.match(text, /^# PROVIDE: hyadeos$/m);
  assert.match(text, /^# REQUIRE: LOGIN NETWORKING$/m);
  assert.match(text, /^\. \/etc\/rc\.subr$/m);
  assert.match(text, /hyadeos_enable:="NO"/, "off unless the owner turns it on");
  assert.match(text, /command="\/usr\/sbin\/daemon"/);
  assert.match(text, /-r -R 5 -P \$\{pidfile\} -o \$\{hyadeos_log\}/);
  assert.doesNotMatch(text, /daemon.*-u \$\{hyadeos_user\}|-u \$\{hyadeos_user\} -o/, "no daemon -u: rc.subr already runs the command as hyadeos_user");
  assert.match(text, /HYADEOS_PORT=/);
  assert.match(text, /pidfile="\$\{piddir\}\/\$\{name\}\.pid"/, "pid file in a folder the user owns: daemon -u writes it after dropping privileges");
  assert.match(text, /chown "\$\{hyadeos_user\}" "\$\{piddir\}"/);
  assert.doesNotMatch(text, /hyadeos_user:="root"/, "never root by default");
  assert.match(text, /^run_rc_command "\$1"$/m);
});
