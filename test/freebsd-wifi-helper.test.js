const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const HELPER = path.join(__dirname, "..", "freebsd", "hyadeos-wifi.sh");

// A pretend FreeBSD radio. State lives in files: whether wlan0 exists, is up, and what it is joined
// to. Every command a stub receives is appended to "log" (arguments included), so the test can see
// exactly what ran and what never showed up on a command line.
function world({ uid = "0", radio = true, created = false, joined = "", settings = null } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wifi-"));
  const state = path.join(dir, "state");
  fs.mkdirSync(state);
  const bin = path.join(dir, "bin");
  fs.mkdirSync(bin);
  const log = path.join(dir, "log");
  fs.writeFileSync(log, "");
  if (created) fs.writeFileSync(path.join(dir, "created"), "");
  if (joined) fs.writeFileSync(path.join(dir, "joined"), joined);
  if (settings) fs.writeFileSync(path.join(state, "wlan.conf"), settings);
  const put = (name, body) => fs.writeFileSync(path.join(bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  const W = dir;
  put("id", `echo ${uid}`);
  put("sleep", "true");
  put("sysctl", radio ? 'echo "ath0"' : "true");
  put("killall", `echo "killall $*" >> ${log}; true`);
  put("dhclient", `echo "dhclient $*" >> ${log}`);
  put("wpa_supplicant", `echo "wpa_supplicant $*" >> ${log}
C=$(echo "$*" | sed 's/.*-c \\([^ ]*\\).*/\\1/')
if grep -q 'psk="goodpassword"' "$C"; then printf 'Casa Rossi' > ${W}/joined; fi
if grep -q 'psk=0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef' "$C"; then printf 'Casa Rossi' > ${W}/joined; fi`);
  put("ifconfig", `echo "ifconfig $*" >> ${log}
case "$*" in
  "-l") if [ -f ${W}/created ]; then echo "em0 lo0 wlan0"; else echo "em0 lo0"; fi ;;
  "wlan0 create "*) touch ${W}/created ;;
  "wlan0 down") rm -f ${W}/up ${W}/joined ;;
  "wlan0 up") touch ${W}/up ;;
  "wlan0 ssid "*" up") touch ${W}/up; printf '%s' "$3" > ${W}/joined ;;
  "wlan0 scan") cat <<'X'
SSID/MESH ID                    BSSID              CHAN RATE    S:N     INT CAPS
Casa Rossi                      aa:bb:cc:00:00:01    6   54M -57:-95  100 EPS  RSN WME
Libera                          aa:bb:cc:00:00:02   11   54M -80:-95  100 ES   WME
X
  ;;
  "wlan0")
    echo "wlan0: flags=8843<UP,BROADCAST,RUNNING> metric 0 mtu 1500"
    if [ -f ${W}/joined ]; then
      n=$(cat ${W}/joined)
      case "$n" in *" "*) echo "	ssid \\"$n\\" channel 6 (2437 MHz 11g)" ;; *) echo "	ssid $n channel 6 (2437 MHz 11g)" ;; esac
      echo "	status: associated"
    else echo "	status: no carrier"; fi ;;
esac`);
  return { dir, state, log, bin };
}

const run = (w, args, input = "") => spawnSync("/bin/sh", [HELPER, ...args], {
  env: { HYADEOS_WIFI_PATH: `${w.bin}:/usr/bin:/bin`, HYADEOS_WIFI_DIR: w.state, HYADEOS_WIFI_LOG: path.join(w.dir, "wpa.log"), HYADEOS_WIFI_WAIT: "3" },
  input, encoding: "utf8",
});
const logged = w => fs.readFileSync(w.log, "utf8").split("\n").filter(Boolean);

test("the helper parses with the system shell", () => {
  assert.equal(spawnSync("/bin/sh", ["-n", HELPER], { encoding: "utf8" }).status, 0);
});

test("version, and refusing to run as anything but root", () => {
  const w = world();
  assert.equal(run(w, ["version"]).stdout.trim(), "1");
  const user = run(world({ uid: "1001" }), ["version"]);
  assert.equal(user.status, 2);
  assert.match(user.stderr, /must run as root/);
});

test("unknown verbs and missing arguments are refused", () => {
  const w = world();
  assert.equal(run(w, ["rm", "-rf", "/"]).status, 2);
  assert.equal(run(w, []).status, 2);
  assert.equal(run(w, ["power"]).status, 2);
  assert.equal(run(w, ["power", "sideways"]).status, 2);
  assert.deepEqual(logged(w), [], "nothing ran");
});

test("no radio: says so, creates nothing", () => {
  const w = world({ radio: false });
  const r = run(w, ["power", "on"]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /No Wi-Fi adapter found/);
  assert.ok(!logged(w).some(l => l.includes("create")));
});

test("power on creates wlan0 on the first radio, with the country from wlan.conf", () => {
  const w = world({ settings: "country=IT\nregdomain=ETSI\n" });
  assert.equal(run(w, ["power", "on"]).status, 0);
  assert.deepEqual(logged(w).filter(l => l.includes("create")), ["ifconfig wlan0 create wlandev ath0 country IT regdomain ETSI"]);
  assert.ok(logged(w).includes("ifconfig wlan0 up"));
});

test("a bad wlan.conf is ignored, not trusted", () => {
  const w = world({ settings: "country=IT; rm -rf /\nregdomain=ET SI$(x)\n" });
  run(w, ["power", "on"]);
  assert.deepEqual(logged(w).filter(l => l.includes("create")), ["ifconfig wlan0 create wlandev ath0"]);
});

test("power off stops the supplicant and takes the interface down", () => {
  const w = world({ created: true });
  assert.equal(run(w, ["power", "off"]).status, 0);
  assert.ok(logged(w).includes("killall wpa_supplicant"));
  assert.ok(logged(w).includes("ifconfig wlan0 down"));
});

test("scan: brings the interface up and prints the raw list", () => {
  const w = world({ created: true });
  const r = run(w, ["scan"]);
  assert.equal(r.status, 0);
  assert.match(r.stdout, /Casa Rossi\s+aa:bb:cc:00:00:01/);
  assert.ok(logged(w).indexOf("ifconfig wlan0 up") < logged(w).indexOf("ifconfig wlan0 scan"));
});

test("an open network: ifconfig ssid, then an address, no supplicant", () => {
  const w = world();
  const r = run(w, ["connect", "Libera"], "\n");
  assert.equal(r.status, 0, r.stderr);
  const l = logged(w);
  assert.ok(l.includes("ifconfig wlan0 ssid Libera up"));
  assert.ok(l.includes("dhclient wlan0"));
  assert.ok(!l.some(x => x.startsWith("wpa_supplicant")));
});

test("a protected network: password in a root-only file (hex SSID), never on a command line", () => {
  const w = world();
  const r = run(w, ["connect", "Casa Rossi"], "goodpassword\n");
  assert.equal(r.status, 0, r.stderr);
  const conf = path.join(w.state, "wpa_supplicant-hyadeos.conf");
  assert.equal(fs.statSync(conf).mode & 0o777, 0o600);
  const text = fs.readFileSync(conf, "utf8");
  assert.match(text, /^\tssid=4361736120526f737369$/m, "Casa Rossi, as hex");
  assert.match(text, /psk="goodpassword"/);
  assert.match(text, /key_mgmt=WPA-PSK/);
  assert.ok(logged(w).some(x => x.startsWith("wpa_supplicant -B -i wlan0 -D bsd -c")));
  assert.ok(!logged(w).join("\n").includes("goodpassword"), "the password is on no command line");
  assert.ok(logged(w).includes("dhclient wlan0"));
});

test("a 64-digit password is used as the raw key, unquoted", () => {
  const w = world();
  const key = "0123456789abcdef".repeat(4);
  const r = run(w, ["connect", "Casa Rossi"], `${key}\n`);
  assert.equal(r.status, 0, r.stderr);
  assert.match(fs.readFileSync(path.join(w.state, "wpa_supplicant-hyadeos.conf"), "utf8"), new RegExp(`psk=${key}\\n`));
});

test("a wrong password fails (exit 3) and never asks for an address", () => {
  const w = world();
  const r = run(w, ["connect", "Casa Rossi"], "badpassword1\n");
  assert.equal(r.status, 3);
  assert.match(r.stderr.trim().split("\n").pop(), /check the password/);
  assert.ok(!logged(w).includes("dhclient wlan0"));
});

test("being joined to ANOTHER network does not count: a wrong password still fails", () => {
  const w = world({ created: true, joined: "Old Network" });
  const r = run(w, ["connect", "Casa Rossi"], "badpassword1\n");
  assert.equal(r.status, 3);
  assert.ok(logged(w).indexOf("ifconfig wlan0 down") >= 0, "the old association is dropped first");
});

test("names with spaces are matched against what ifconfig prints in quotes", () => {
  const w = world({ created: true });
  const r = run(w, ["connect", "Casa Rossi"], "goodpassword\n");
  assert.equal(r.status, 0, r.stderr);
});

test("bad input is refused (exit 2) before anything runs", () => {
  for (const [args, input] of [
    [["connect", "a\nb"], "\n"],
    [["connect", "x".repeat(33)], "\n"],
    [["connect", ""], "\n"],
    [["connect", "Casa"], "short\n"],
    [["connect", "Casa"], "good\tpassword\n"],
  ]) {
    const w = world();
    const r = run(w, args, input);
    assert.equal(r.status, 2, `${JSON.stringify(args)} ${r.stderr}`);
    assert.deepEqual(logged(w), [], "nothing ran");
  }
});
