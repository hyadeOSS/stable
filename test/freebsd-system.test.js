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
    /function setWifiPower\(on\) \{\n  return networkManager\.setPower/,
    /function setBluetoothPower\(on\) \{\n  if \(freebsdSystem\)/,
    /if \(freebsdSystem\) return freebsdSystem\.setVolume/,
    // Wi-Fi goes through the network manager (one queue), never straight to the system layer
    /createDriverFor\(currentOS, \{ freebsdSystem \}\)/,
    /await networkManager\.connect\(ssid/,
    /await networkManager\.setPower\(/,
    /await networkManager\.scan\(/,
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
const { parseScan, parseInterface, validateWifiInput, findDoas } = require("../lib/system/freebsd");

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

// The kernel runs as a normal user: it reads the state itself and sends every change to the root
// helper (freebsd/hyadeos-wifi.sh) through doas. The helper itself is tested in
// test/freebsd-wifi-helper.test.js.
const H = "/usr/local/libexec/hyadeos-wifi";

function wifiHarness({ root = false, version = "4", radio = true, wlan = true, answers = {}, fail = {} } = {}) {
  const calls = [];
  const run = async (file, args, options = {}) => {
    calls.push({ file, args, options });
    const key = [file, ...args].join(" ");
    if (fail[key]) throw fail[key];
    if (key === "ifconfig -l") return wlan ? "em0 lo0 wlan0" : "em0 lo0";
    if (key === "sysctl -n net.wlan.devices") return radio ? "ath0\n" : "";
    if (key === "ifconfig wlan0") return answers.status ?? "wlan0: flags=8843<UP,BROADCAST,RUNNING> metric 0 mtu 1500\n\tstatus: no carrier\n";
    if (key.endsWith(" version")) return `${version}\n`;
    if (key.endsWith(" scan")) return SCAN;
    if (key.endsWith(" list")) return answers.list ?? "Libera\nCasa Rossi\n";
    if (key.endsWith(" reconnect")) return answers.reconnect ?? "connected Casa Rossi\n";
    return "";
  };
  const system = createFreebsdSystem({ run, isRoot: () => root, doas: "doas" });
  const privileged = () => calls.filter(c => c.file === "doas" || c.file === H);
  return { system, calls, privileged };
}
const failing = (code, stderr, extra = {}) => Object.assign(new Error("Command failed"), { code, stderr, ...extra });

test("no Wi-Fi radio: not available (read only, no privileged call)", async () => {
  const { system, privileged } = wifiHarness({ radio: false, wlan: false });
  assert.equal(await system.wifiAvailable(), false);
  assert.equal((await system.wifiStatus()).available, false);
  assert.equal(privileged().length, 0);
});

test("a radio is found from the interface list or from net.wlan.devices", async () => {
  assert.equal(await wifiHarness({ wlan: true }).system.wifiAvailable(), true);
  assert.equal(await wifiHarness({ wlan: false, radio: true }).system.wifiAvailable(), true);
});

test("every change goes through doas to the one helper, never as a bare ifconfig", async () => {
  const { system, calls } = wifiHarness();
  await system.setWifiPower(true);
  await system.setWifiPower(false);
  const changes = calls.filter(c => ["power", "scan", "connect"].some(v => c.args.includes(v)));
  assert.deepEqual(changes.map(c => [c.file, ...c.args]), [
    ["doas", "-n", H, "power", "on"],
    ["doas", "-n", H, "power", "off"],
  ]);
  assert.ok(!calls.some(c => c.file === "ifconfig" && /up|down|create|ssid/.test(c.args.join(" "))));
});

test("a kernel that runs as root calls the helper directly, without doas", async () => {
  const { system, calls } = wifiHarness({ root: true });
  await system.setWifiPower(true);
  assert.deepEqual(calls.filter(c => c.args.includes("power")).map(c => [c.file, ...c.args]), [[H, "power", "on"]]);
});

test("the helper's version is checked once; a different one asks to run the setup again", async () => {
  const ok = wifiHarness();
  await ok.system.setWifiPower(true);
  await ok.system.setWifiPower(false);
  assert.equal(ok.calls.filter(c => c.args.includes("version")).length, 1);
  const old = wifiHarness({ version: "0" });
  await assert.rejects(old.system.setWifiPower(true), error => error.code === "WIFI_SETUP" && /out of date/.test(error.message));
});

test("doas refusing, or the helper missing, says to run the one-time setup", async () => {
  for (const error of [failing(1, "doas: Operation not permitted\n"), failing("ENOENT", ""), failing(127, "doas: hyadeos-wifi: command not found\n")]) {
    const { system } = wifiHarness({ fail: { [`doas -n ${H} version`]: error } });
    await assert.rejects(system.setWifiPower(true), e => e.code === "WIFI_SETUP" && /setup-wifi\.sh/.test(e.message));
  }
});

test("the helper's own message (last line on stderr) reaches the user without its prefix", async () => {
  const { system } = wifiHarness({ fail: { [`doas -n ${H} connect Casa`]: failing(3, "hyadeos-wifi: Could not join the network: check the password.\n") } });
  await assert.rejects(system.wifiConnect("Casa", "wrongpassword"), error => !error.code && error.message === "Could not join the network: check the password.");
});

test("scan: the helper's output is parsed, the connected network comes first", async () => {
  const status = "wlan0: flags=8843<UP> metric 0 mtu 1500\n\tssid Libera channel 11\n\tstatus: associated\n";
  const { system } = wifiHarness({ answers: { status } });
  const scan = await system.wifiScan();
  assert.equal(scan.connected, "Libera");
  assert.deepEqual(scan.networks.map(n => n.ssid), ["Libera", "Casa Rossi"]);
});

test("a helper call that outlasts its time limit is a timeout, not \"kill EPERM\"", async () => {
  // Node cannot stop the helper (it runs as root through doas): the error it reports is "kill EPERM".
  const eperm = Object.assign(new Error("kill EPERM"), { code: "EPERM", stderr: "" });
  const { system } = wifiHarness({ fail: { [`doas -n ${H} scan`]: eperm } });
  await assert.rejects(system.wifiScan(), error => error.code === "WIFI_TIMEOUT" && /took too long/.test(error.message) && !/EPERM/.test(error.message));
});

test("scan and the other helper calls get a time limit long enough for a radio that has to be rebuilt", async () => {
  const { system, calls } = wifiHarness();
  await system.wifiScan();
  await system.setWifiPower(true);
  const timeouts = calls.filter(c => c.file === "doas" && ["scan", "power"].includes(c.args[2])).map(c => c.options.timeout);
  assert.ok(timeouts.length === 2 && timeouts.every(ms => ms >= 30000), `timeouts: ${timeouts}`);
  assert.ok(calls.find(c => c.args.includes("scan") && c.file === "doas").options.timeout >= 60000);
});

test("connect: the password goes on standard input, never in the arguments", async () => {
  const { system, calls } = wifiHarness();
  await system.wifiConnect("Casa Rossi", "my secret pass");
  const call = calls.find(c => c.args.includes("connect"));
  assert.deepEqual([call.file, ...call.args], ["doas", "-n", H, "connect", "Casa Rossi"]);
  assert.equal(call.options.input, "my secret pass\n");
  assert.ok(!calls.some(c => c.args.join(" ").includes("my secret pass")));
});

test("connect to an open network sends an empty password line", async () => {
  const { system, calls } = wifiHarness();
  await system.wifiConnect("Libera", "");
  assert.equal(calls.find(c => c.args.includes("connect")).options.input, "\n");
});

test("a bad network name or password is refused before anything privileged runs", async () => {
  const { system, privileged } = wifiHarness();
  await assert.rejects(system.wifiConnect("Casa", "short"), /8 to 63/);
  await assert.rejects(system.wifiConnect("a\nb", "password1"), /Invalid network name/);
  assert.equal(privileged().length, 0);
});

test("doas is looked for where the package puts it, since the service PATH has no /usr/local/bin", () => {
  assert.equal(findDoas(p => p === "/usr/local/bin/doas"), "/usr/local/bin/doas");
  assert.equal(findDoas(p => p === "/usr/bin/doas"), "/usr/bin/doas");
  assert.equal(findDoas(() => false), "doas", "last resort: the bare name");
});

test("the call uses the path that was found", async () => {
  const calls = [];
  const run = async (file, args) => { calls.push([file, ...args]); return "4\n"; };
  const system = createFreebsdSystem({ run, isRoot: () => false, doas: "/usr/local/bin/doas" });
  await system.setWifiPower(true);
  assert.deepEqual(calls[0], ["/usr/local/bin/doas", "-n", H, "version"]);
});

test("when doas cannot be started, the log keeps the real reason", async () => {
  const run = async () => { throw failing("ENOENT", "", { message: "spawn doas ENOENT" }); };
  const system = createFreebsdSystem({ run, isRoot: () => false, doas: "doas" });
  await assert.rejects(system.setWifiPower(true), e => e.code === "WIFI_SETUP" && /ENOENT/.test(e.detail));
});

test("auto connect: asks the helper to rejoin a remembered network, with a long timeout", async () => {
  const { system, calls } = wifiHarness({ answers: { reconnect: "connected Casa Rossi\n" } });
  assert.equal(await system.wifiAutoConnect(), "connected Casa Rossi");
  const call = calls.find(c => c.args.includes("reconnect"));
  assert.deepEqual([call.file, ...call.args], ["doas", "-n", H, "reconnect"]);
  assert.ok(call.options.timeout >= 120000);
});

test("auto connect is quiet when there is nothing to do: no radio, or no setup yet", async () => {
  assert.equal(await wifiHarness({ radio: false, wlan: false }).system.wifiAutoConnect(), "no-radio");
  const missing = wifiHarness({ fail: { [`doas -n ${H} version`]: failing(1, "doas: Operation not permitted\n") } });
  assert.equal(await missing.system.wifiAutoConnect(), "no-setup");
  assert.equal(missing.calls.filter(c => c.args.includes("reconnect")).length, 0);
});

test("auto connect reports a real failure (no known network could be joined)", async () => {
  const { system } = wifiHarness({ fail: { [`doas -n ${H} reconnect`]: failing(3, "hyadeos-wifi: Could not join any remembered network.\n") } });
  await assert.rejects(system.wifiAutoConnect(), /Could not join any remembered network/);
});

test("forget sends the name to the helper, after checking it", async () => {
  const { system, calls } = wifiHarness();
  await system.wifiForget("Casa Rossi");
  assert.deepEqual(calls.filter(c => c.args.includes("forget")).map(c => [c.file, ...c.args]), [["doas", "-n", H, "forget", "Casa Rossi"]]);
  await assert.rejects(system.wifiForget("a\nb"), /Invalid network name/);
});

test("saved networks: only names, from the helper", async () => {
  const { system, calls } = wifiHarness();
  assert.deepEqual(await system.wifiSaved(), ["Libera", "Casa Rossi"]);
  assert.ok(calls.some(c => c.args.includes("list")));
  assert.deepEqual(await wifiHarness({ answers: { list: "" } }).system.wifiSaved(), []);
});

test("disconnect asks the helper and answers with the new state", async () => {
  const { system, calls } = wifiHarness();
  const status = await system.wifiDisconnect();
  assert.ok(calls.some(c => c.args.includes("disconnect")));
  assert.equal(status.available, true);
});

test("an adapter plugged in later is found: 'no radio' is only remembered for 15 s, 'a radio' for good", async () => {
  let clock = 1000, present = false;
  const run = async (file, args) => {
    const key = [file, ...args].join(" ");
    if (key === "ifconfig -l") return present ? "em0 wlan0" : "em0";
    if (key === "sysctl -n net.wlan.devices") return present ? "ath0\n" : "";
    return "";
  };
  const system = createFreebsdSystem({ run, isRoot: () => true, now: () => clock });
  assert.equal(await system.wifiAvailable(), false);
  present = true;
  assert.equal(await system.wifiAvailable(), false, "still inside the 15 s");
  clock += 16000;
  assert.equal(await system.wifiAvailable(), true);
  present = false;
  assert.equal(await system.wifiAvailable(), true, "a radio that was seen stays");
  system.refresh();
  assert.equal(await system.wifiAvailable(), false, "refresh() looks again");
});
