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
    /if \(!\(await freebsdSystem\.wifiAvailable\(\)\)\) return res\.status\(501\)/,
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

// ---- Wi-Fi ----------------------------------------------------------------------------------
const { parseScan, parseInterface, validateWifiInput, wpaConfig } = require("../lib/system/freebsd");

const SCAN = [
  "SSID/MESH ID                    BSSID              CHAN RATE    S:N     INT CAPS",
  "Casa Rossi                      aa:bb:cc:00:00:01    6   54M -57:-95  100 EPS  RSN WME",
  "Libera                          aa:bb:cc:00:00:02   11   54M -80:-95  100 ES   WME",
  "Casa Rossi                      aa:bb:cc:00:00:03    1   54M -70:-95  100 EPS  RSN WME",
  "                                aa:bb:cc:00:00:04    1   54M -60:-95  100 EPS  RSN",
].join("\n");

test("a scan is parsed: spaces in names, secured flag, best signal per name, hidden skipped", () => {
  const networks = parseScan(SCAN);
  assert.deepEqual(networks, [
    { ssid: "Casa Rossi", signal: 86, secured: true },
    { ssid: "Libera", signal: 40, secured: false },
  ]);
  assert.deepEqual(parseScan(""), []);
});

test("the interface state is read from ifconfig", () => {
  const up = parseInterface([
    "wlan0: flags=8843<UP,BROADCAST,RUNNING,SIMPLEX,MULTICAST> metric 0 mtu 1500",
    "\tssid \"Casa Rossi\" channel 6 (2437 MHz 11g)",
    "\tinet 192.168.1.20 netmask 0xffffff00 broadcast 192.168.1.255",
    "\tstatus: associated",
  ].join("\n"));
  assert.deepEqual(up, { up: true, ssid: "Casa Rossi", associated: true, ip: "192.168.1.20" });
  const down = parseInterface("wlan0: flags=8802<BROADCAST,SIMPLEX,MULTICAST> metric 0 mtu 1500\n\tstatus: no carrier");
  assert.equal(down.up, false);
  assert.equal(down.associated, false);
});

test("an SSID or password that could break the config file is refused", () => {
  assert.throws(() => validateWifiInput("", "x"), /Invalid network name/);
  assert.throws(() => validateWifiInput("a".repeat(33)), /Invalid network name/);
  assert.throws(() => validateWifiInput("net\nwork"), /Invalid network name/);
  assert.throws(() => validateWifiInput("net", "short"), /8 to 63/);
  assert.throws(() => validateWifiInput("net", "good password\nnetwork={"), /Invalid password/);
  assert.doesNotThrow(() => validateWifiInput("net", "correct horse"));
  assert.doesNotThrow(() => validateWifiInput("net", "a".repeat(64)));
  assert.doesNotThrow(() => validateWifiInput("open net", ""));
});

test("the supplicant config holds the SSID as hex and the passphrase quoted", () => {
  const text = wpaConfig('Café "Z"', "secret pass");
  assert.match(text, /ssid=436166c3a920225a22/);
  assert.match(text, /psk="secret pass"/);
  assert.match(text, /key_mgmt=WPA-PSK/);
  assert.match(wpaConfig("n", "a".repeat(64)), new RegExp(`psk=${"a".repeat(64)}\\n`));
});

function wifiHarness(extra = {}) {
  const written = {};
  const files = {
    mkdirSync() {},
    writeFileSync(file, data, options) { written[file] = { data, options }; },
    readFileSync() { throw new Error("none"); },
    unlinkSync() {},
  };
  const state = { joined: false, ssid: extra.staleSsid || "" };
  if (extra.staleSsid) state.joined = true;
  const calls = [];
  const run = async (file, args) => {
    calls.push([file, ...args]);
    const key = [file, ...args].join(" ");
    if (key === "ifconfig -l") return "em0 lo0 wlan0";
    if (key === "ifconfig wlan0") {
      return state.joined
        ? `wlan0: flags=8843<UP,BROADCAST,RUNNING> metric 0 mtu 1500\n\tssid "${state.ssid || "Home"}" channel 1\n\tstatus: associated\n`
        : "wlan0: flags=8843<UP,BROADCAST,RUNNING> metric 0 mtu 1500\n\tstatus: no carrier\n";
    }
    if (key === "ifconfig wlan0 scan") return SCAN;
    if (key === "ifconfig wlan0 down") state.joined = false;
    if (file === "wpa_supplicant") { state.joined = !extra.neverJoins; state.ssid = "Casa Rossi"; }
    if (key === "ifconfig wlan0 ssid Libera up") { state.joined = true; state.ssid = "Libera"; }
    return "";
  };
  const system = createFreebsdSystem({ run, files, wait: async () => {}, stateDir: "/state", ...extra.options });
  return { system, calls, written, state };
}

test("no Wi-Fi radio: not available and nothing is run beyond looking", async () => {
  const calls = [];
  const run = async (file, args) => { calls.push([file, ...args]); if (file === "ifconfig") return "em0 lo0"; throw new Error("none"); };
  const system = createFreebsdSystem({ run });
  assert.equal(await system.wifiAvailable(), false);
  assert.deepEqual((await system.wifiStatus()).available, false);
  assert.deepEqual(await system.wifiScan(), { networks: [], connected: "" });
  await assert.rejects(system.wifiConnect("a", "password1"), /No Wi-Fi adapter/);
});

test("a radio without a wlan interface gets one created on its device", async () => {
  const calls = [];
  const run = async (file, args) => {
    calls.push([file, ...args]);
    if (file === "ifconfig" && args[0] === "-l") return "em0 lo0";
    if (file === "sysctl") return "ath0\n";
    return "";
  };
  const system = createFreebsdSystem({ run, country: "IT" });
  await system.setWifiPower(true);
  assert.deepEqual(calls.slice(-2), [
    ["ifconfig", "wlan0", "create", "wlandev", "ath0", "country", "IT"],
    ["ifconfig", "wlan0", "up"],
  ]);
});

test("scan brings the interface up and marks the connected network first", async () => {
  const { system, state } = wifiHarness();
  state.joined = true;
  const scan = await system.wifiScan();
  assert.equal(scan.connected, "Home");
  assert.deepEqual(scan.networks.map(n => n.ssid), ["Casa Rossi", "Libera"]);
});

test("an open network is joined with ifconfig and gets an address from dhclient", async () => {
  const { system, calls } = wifiHarness();
  await system.wifiConnect("Libera", "");
  assert.ok(calls.some(c => c.join(" ") === "ifconfig wlan0 ssid Libera up"));
  assert.ok(calls.some(c => c.join(" ") === "dhclient wlan0"));
  assert.ok(!calls.some(c => c[0] === "wpa_supplicant"));
});

test("a protected network: password in a 0600 file, never on a command line", async () => {
  const { system, calls, written } = wifiHarness();
  await system.wifiConnect("Casa Rossi", "my secret pass");
  const file = Object.keys(written)[0];
  assert.equal(file, "/state/wpa_supplicant-hyadeos.conf");
  assert.equal(written[file].options.mode, 0o600);
  assert.match(written[file].data, /psk="my secret pass"/);
  const supplicant = calls.find(c => c[0] === "wpa_supplicant");
  assert.ok(supplicant && supplicant.includes("-c") && supplicant.includes(file));
  assert.ok(!calls.flat().some(part => String(part).includes("my secret pass")));
  assert.ok(calls.some(c => c.join(" ") === "dhclient wlan0"));
});

test("a network that is never joined (wrong password) fails cleanly and stops the supplicant", async () => {
  const { system, calls } = wifiHarness({ neverJoins: true });
  await assert.rejects(system.wifiConnect("Casa Rossi", "wrong password"), /check the password/);
  assert.ok(!calls.some(c => c[0] === "dhclient" && c[1] === "wlan0"));
});

test("being joined to ANOTHER network does not count: a wrong password must fail", async () => {
  const { system } = wifiHarness({ neverJoins: true, staleSsid: "Old Network" });
  await assert.rejects(system.wifiConnect("Casa Rossi", "wrong password"), /check the password/);
});

test("a bad password is refused before anything runs", async () => {
  const { system, calls } = wifiHarness();
  await assert.rejects(system.wifiConnect("Casa", "short"), /8 to 63/);
  assert.equal(calls.length, 0);
});
