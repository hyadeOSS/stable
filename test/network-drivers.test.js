// The Linux, Windows and macOS Wi-Fi drivers: the parsers are fed with the text the real tools print, and the
// drivers run against a fake "run" that records the command and its argument list (no shell, no real commands).
const test = require("node:test");
const assert = require("node:assert/strict");
const { NetworkError, createNetworkManager, validateNetworkInput } = require("../lib/network/manager");
const { createRunner, ipv4Of } = require("../lib/network/drivers/run");
const linux = require("../lib/network/drivers/linux");
const darwin = require("../lib/network/drivers/darwin");
const win32 = require("../lib/network/drivers/win32");
const { createDriverFor } = require("../lib/network/drivers");

// ---- run.js -------------------------------------------------------------------------------------------
test("a command that is too slow is a WIFI_TIMEOUT, a missing one is WIFI_SETUP, and the tool's own text is kept", async () => {
  const fake = outcome => (command, args, options, callback) => { setImmediate(() => callback(...outcome)); return { stdin: { end() {} } }; };
  const slow = createRunner({ execFile: fake([Object.assign(new Error("x"), { killed: true }), "", ""]) });
  await assert.rejects(slow("nmcli"), { code: "WIFI_TIMEOUT" });
  const missing = createRunner({ execFile: fake([Object.assign(new Error("x"), { code: "ENOENT" }), "", ""]) });
  await assert.rejects(missing("nmcli"), { code: "WIFI_SETUP" });
  const failed = createRunner({ execFile: fake([Object.assign(new Error("exit 4"), { code: 4 }), "", "Error: no luck\n"]) });
  await assert.rejects(failed("nmcli"), error => error.detail === "Error: no luck" && error.message === "Error: no luck");
  const ok = createRunner({ execFile: fake([null, "fine", ""]) });
  assert.equal((await ok("nmcli")).stdout, "fine");
});

test("ipv4Of takes the first outside IPv4 address of a matching interface", () => {
  const interfaces = {
    lo: [{ family: "IPv4", address: "127.0.0.1", internal: true }],
    wlan0: [{ family: "IPv6", address: "fe80::1", internal: false }, { family: "IPv4", address: "192.168.1.7", internal: false }],
  };
  assert.equal(ipv4Of(interfaces, name => name === "wlan0"), "192.168.1.7");
  assert.equal(ipv4Of(interfaces, name => name === "en0"), "");
});

// ---- Linux (nmcli) -------------------------------------------------------------------------------------
test("linux: nmcli's terse output keeps a ':' or a '\\' inside a name", () => {
  assert.deepEqual(linux.splitTerse("Café\\: guests:78:WPA2:*"), ["Café: guests", "78", "WPA2", "*"]);
  assert.deepEqual(linux.splitTerse("a\\\\b:1"), ["a\\b", "1"]);
  assert.deepEqual(linux.splitTerse("::"), ["", "", ""]);
});

test("linux: the scan list drops hidden networks, merges repeats, puts the joined one first", () => {
  const text = [
    "HomeNet:62:WPA2:",
    "HomeNet:88:WPA2:",
    "Café\\: guests:40:WPA1 WPA2:*",
    ":55:WPA2:",
    "OpenCafe:71:--:",
    "",
  ].join("\n");
  assert.deepEqual(linux.parseScan(text), [
    { ssid: "Café: guests", signal: 40, secured: true, connected: true },
    { ssid: "HomeNet", signal: 88, secured: true, connected: false },
    { ssid: "OpenCafe", signal: 71, secured: false, connected: false },
  ]);
});

test("linux: devices and remembered networks", () => {
  const devices = linux.parseDevices("eth0:ethernet:connected:Wired connection 1\nwlp2s0:wifi:connected:HomeNet\nlo:loopback:unmanaged:\n");
  assert.deepEqual(devices.find(d => d.type === "wifi"), { device: "wlp2s0", type: "wifi", state: "connected", connection: "HomeNet" });
  assert.deepEqual(linux.parseSaved("Wired connection 1:802-3-ethernet\nHomeNet:802-11-wireless\nCafé\\: guests:802-11-wireless\nHomeNet:802-11-wireless\n"), ["HomeNet", "Café: guests"]);
});

test("linux: what nmcli says on a failed join becomes a code", () => {
  const fail = detail => linux.connectError(Object.assign(new Error(detail), { detail }));
  assert.equal(fail("Error: Connection activation failed: (7) Secrets were required, but not provided.").code, "BAD_PASSWORD");
  assert.equal(fail("Error: No network with SSID 'Nowhere' found.").message, "That network is not in range.");
  assert.equal(fail("Error: Device 'wlan9' not found.").code, "NO_RADIO");
  const timeout = Object.assign(new Error("slow"), { code: "WIFI_TIMEOUT" });
  assert.equal(linux.connectError(timeout), timeout);
});

test("linux: a password with shell characters travels as one argument, nothing goes through a shell", async () => {
  const calls = [];
  const run = async (command, args) => { calls.push([command, args]); return { stdout: "", stderr: "" }; };
  const driver = linux.createLinuxDriver({ run });
  const password = `p$a;ss&"'|<>\`x`;
  await driver.connect("My Net", password, { onPhase() {} });
  assert.equal(calls[0][0], "nmcli");
  assert.deepEqual(calls[0][1], ["--wait", "30", "device", "wifi", "connect", "My Net", "password", password]);
  await driver.forget("My Net");
  assert.deepEqual(calls[1][1], ["connection", "delete", "id", "My Net"]);
});

test("linux: status reads the device state and the address from the interfaces", async () => {
  const run = async (command, args) => {
    if (args[0] === "radio") return { stdout: "enabled\n", stderr: "" };
    return { stdout: "wlp2s0:wifi:connected:HomeNet\n", stderr: "" };
  };
  const driver = linux.createLinuxDriver({ run, networkInterfaces: () => ({ wlp2s0: [{ family: "IPv4", address: "10.0.0.5", internal: false }] }) });
  assert.deepEqual(await driver.status(), { up: true, associated: true, ssid: "HomeNet", ip: "10.0.0.5" });
  assert.equal(await driver.available(), true);
});

test("linux: no nmcli means no adapter, not a crash", async () => {
  const run = async () => { throw Object.assign(new Error("nmcli is not installed."), { code: "WIFI_SETUP" }); };
  assert.equal(await linux.createLinuxDriver({ run }).available(), false);
});

// ---- macOS (networksetup) ------------------------------------------------------------------------------
const PORTS = `Hardware Port: Ethernet
Device: en0
Ethernet Address: aa:bb:cc:dd:ee:00

Hardware Port: Wi-Fi
Device: en1
Ethernet Address: aa:bb:cc:dd:ee:01

Hardware Port: Thunderbolt Bridge
Device: bridge0
`;

test("macos: the Wi-Fi interface is looked up, it is not always en0", () => {
  assert.equal(darwin.parseWifiDevice(PORTS), "en1");
  assert.equal(darwin.parseWifiDevice("Hardware Port: Ethernet\nDevice: en0\n"), "");
});

test("macos: the airport scan, with names that hold spaces", () => {
  const text = `                            SSID BSSID             RSSI CHANNEL HT CC SECURITY (auth/unicast/group)
                        Café Net 3c:84:6a:12:ab:cd -61  6       Y  IT WPA2(PSK/AES/AES)
                         HomeNet 3c:84:6a:12:ab:ce -45  11      Y  IT WPA2(PSK/AES/AES)
                         HomeNet 3c:84:6a:12:ab:cf -70  1       Y  IT WPA2(PSK/AES/AES)
                        OpenCafe 3c:84:6a:12:ab:d0 -80  3       N  IT NONE
`;
  assert.deepEqual(darwin.parseScan(text), [
    { ssid: "HomeNet", signal: 100, secured: true, connected: false },
    { ssid: "Café Net", signal: 78, secured: true, connected: false },
    { ssid: "OpenCafe", signal: 40, secured: false, connected: false },
  ]);
});

test("macos: current and remembered networks", () => {
  assert.equal(darwin.parseCurrent("Current Wi-Fi Network: Café Net\n"), "Café Net");
  assert.equal(darwin.parseCurrent("You are not associated with an AirPort network.\n"), "");
  assert.deepEqual(darwin.parseSaved("Preferred networks on en1:\n\tHomeNet\n\tCafé Net\n"), ["HomeNet", "Café Net"]);
});

test("macos: networksetup says it failed and still exits 0: the text is read", () => {
  assert.equal(darwin.joinError("Failed to join network HomeNet.\nError: -3900 The operation couldn’t be completed.").code, "BAD_PASSWORD");
  assert.equal(darwin.joinError("Could not find network Nowhere.").code, "FAILED");
  assert.equal(darwin.joinError(""), null);
});

test("macos: scans need the old airport tool, and joining still works without it", async () => {
  const calls = [];
  const run = async (command, args) => { calls.push([command, args]); return { stdout: command === "networksetup" && args[0] === "-listallhardwareports" ? PORTS : "", stderr: "" }; };
  const driver = darwin.createDarwinDriver({ run, exists: () => false });
  await assert.rejects(driver.scan(), { code: "UNSUPPORTED" });
  await driver.connect("HomeNet", "secret pass");
  assert.deepEqual(calls[calls.length - 1], ["networksetup", ["-setairportnetwork", "en1", "HomeNet", "secret pass"]]);
  const failing = darwin.createDarwinDriver({ run: async (c, a) => ({ stdout: a[0] === "-listallhardwareports" ? PORTS : "Failed to join network HomeNet.\nError: -3900", stderr: "" }), exists: () => false });
  await assert.rejects(failing.connect("HomeNet", "wrong"), { code: "BAD_PASSWORD" });
});

test("macos: the manager joins without being able to scan (no password question it cannot answer)", async () => {
  const driver = darwin.createDarwinDriver({
    run: async (command, args) => ({ stdout: args[0] === "-listallhardwareports" ? PORTS : args[0] === "-getairportpower" ? "Wi-Fi Power (en1): On" : "Current Wi-Fi Network: HomeNet", stderr: "" }),
    exists: () => false, networkInterfaces: () => ({ en1: [{ family: "IPv4", address: "10.1.1.9", internal: false }] }),
  });
  const manager = createNetworkManager({ driver });
  const snapshot = await manager.connect("HomeNet", "");
  assert.equal(snapshot.ssid, "HomeNet");
  assert.equal(snapshot.ip, "10.1.1.9");
});

// ---- Windows (netsh + the helper script) --------------------------------------------------------------
const INTERFACES = `
There is 1 interface on the system:

    Name                   : Wi-Fi
    Description            : Intel(R) Wi-Fi 6 AX201 160MHz
    State                  : connected
    SSID                   : Café Net
    BSSID                  : 3c:84:6a:12:ab:cd
    Network type           : Infrastructure
    Signal                 : 91%
`;

test("windows: netsh state, SSID line only (not BSSID)", () => {
  assert.deepEqual(win32.parseInterfaces(INTERFACES), { ssid: "Café Net", associated: true, hasAdapter: true });
  assert.deepEqual(win32.parseInterfaces(INTERFACES.replace("connected", "disconnected")), { ssid: "", associated: false, hasAdapter: true });
  assert.equal(win32.parseInterfaces("").hasAdapter, false);
});

test("windows: remembered networks", () => {
  const text = `\r\nProfiles on interface Wi-Fi:\r\n\r\nGroup policy profiles (read only)\r\n---------------------------------\r\n    <None>\r\n\r\nUser profiles\r\n-------------\r\n    All User Profile     : HomeNet\r\n    All User Profile     : Café Net\r\n`;
  assert.deepEqual(win32.parseProfiles(text), ["HomeNet", "Café Net"]);
});

test("windows: the status word of the Runtime becomes a code", () => {
  assert.equal(win32.joinError("InvalidCredential").code, "BAD_PASSWORD");
  assert.equal(win32.joinError("NetworkNotAvailable").message, "That network is not in range.");
  assert.equal(win32.joinError("Timeout").code, "TIMEOUT");
  assert.equal(win32.joinError("AccessDenied").code, "FAILED");
});

test("windows: the password goes in the environment, never on the command line", async () => {
  const calls = [];
  const run = async (command, args, options = {}) => {
    calls.push({ command, args, env: options.env });
    return { stdout: command === "powershell.exe" ? JSON.stringify({ success: true }) : "    All User Profile     : Other\r\n", stderr: "" };
  };
  const driver = win32.createWin32Driver({ run });
  await driver.connect("HomeNet", "p$ss;word");
  const call = calls.find(c => c.command === "powershell.exe");
  assert.ok(call.args.includes("-Ssid") && call.args.includes("HomeNet"));
  assert.ok(!call.args.some(a => a.includes("p$ss;word")));
  assert.equal(call.env.HYADEOS_WIFI_PASSWORD, "p$ss;word");
});

test("windows: a remembered network is joined by name with netsh, without the password", async () => {
  const calls = [];
  const run = async (command, args) => { calls.push([command, args]); return { stdout: "    All User Profile     : HomeNet\r\n", stderr: "" }; };
  await win32.createWin32Driver({ run }).connect("HomeNet", "");
  assert.deepEqual(calls[calls.length - 1], ["netsh", ["wlan", "connect", "name=HomeNet"]]);
});

test("windows: a wrong password from the helper is a BAD_PASSWORD", async () => {
  const run = async () => ({ stdout: JSON.stringify({ success: false, status: "InvalidCredential" }), stderr: "" });
  await assert.rejects(win32.createWin32Driver({ run }).connect("HomeNet", "nope"), { code: "BAD_PASSWORD" });
});

// ---- the manager's input checks and the driver choice --------------------------------------------------
test("the manager refuses a name or password the radio would not take, before any driver runs", async () => {
  let touched = false;
  const driver = { available: async () => { touched = true; return true; }, status: async () => ({}), scan: async () => ({ networks: [] }), connect: async () => { touched = true; } };
  const manager = createNetworkManager({ driver });
  for (const [ssid, password] of [["", ""], ["x".repeat(33), ""], ["é".repeat(17), ""], ["bad\nname", ""], ["a\u0000b", ""], ["ok", "p".repeat(129)], ["ok", "a\nb"], ["ok", 5]]) {
    await assert.rejects(manager.connect(ssid, password), error => error instanceof NetworkError && error.code === "INVALID", JSON.stringify([ssid.length, password]));
  }
  await assert.rejects(manager.forget("bad\nname"), { code: "INVALID" });
  assert.equal(touched, false);
  assert.doesNotThrow(() => validateNetworkInput("é".repeat(16), "p".repeat(128)));
});

test("each system gets its own driver", () => {
  assert.equal(createDriverFor("linux").name, "linux");
  assert.equal(createDriverFor("win32").name, "win32");
  assert.equal(createDriverFor("darwin").name, "darwin");
  assert.equal(createDriverFor("freebsd", { freebsdSystem: null }).name, "freebsd"); // no system layer: the empty driver
  assert.equal(createDriverFor("plan9").name, "plan9");
});
