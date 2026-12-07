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
