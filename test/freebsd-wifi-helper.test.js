// These run the FreeBSD shell scripts: they need a Unix shell.
const test = process.platform === "win32" ? require("node:test").skip : require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const HELPER = path.join(__dirname, "..", "freebsd", "hyadeos-wifi.sh");

// A pretend FreeBSD radio. State lives in files: whether wlan0 exists, is up, and what it is joined
// to. Every command a stub receives is appended to "log" (arguments included), so the test can see
// exactly what ran and what never showed up on a command line.
function world({ uid = "0", radio = true, created = false, joined = "", settings = null, known = null, scan = null, radioOff = false, ip = false, stuck = false } = {}) {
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
  if (known) fs.writeFileSync(path.join(state, "known"), known, { mode: 0o600 });
  if (radioOff) fs.writeFileSync(path.join(state, "radio-off"), "");
  if (ip) fs.writeFileSync(path.join(dir, "ip"), "");
  if (stuck) fs.writeFileSync(path.join(dir, "stuck"), "");
  if (scan) fs.writeFileSync(path.join(dir, "scan.txt"), scan);
  const put = (name, body) => fs.writeFileSync(path.join(bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  const W = dir;
  put("id", `echo ${uid}`);
  put("sleep", "true");
  put("sysctl", radio ? 'echo "ath0"' : "true");
  put("killall", `echo "killall $*" >> ${log}; true`);
  put("dhclient", `echo "dhclient $*" >> ${log}; touch ${W}/ip`);
  put("wpa_supplicant", `echo "wpa_supplicant $*" >> ${log}
C=$(echo "$*" | sed 's/.*-c \\([^ ]*\\).*/\\1/')
if grep -q 'psk="goodpassword"' "$C"; then printf 'Casa Rossi' > ${W}/joined; fi
if grep -q 'psk=0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef' "$C"; then printf 'Casa Rossi' > ${W}/joined; fi`);
  put("ifconfig", `echo "ifconfig $*" >> ${log}
case "$*" in
  "-l") if [ -f ${W}/created ]; then echo "em0 lo0 wlan0"; else echo "em0 lo0"; fi ;;
  "wlan0 create "*) touch ${W}/created ;;
  "wlan0 destroy") rm -f ${W}/created ${W}/up ${W}/joined ${W}/ip ${W}/stuck ;;
  "wlan0 down") rm -f ${W}/up ${W}/joined ${W}/ip ;;
  "wlan0 up") touch ${W}/up ;;
  "wlan0 ssid "*" up") touch ${W}/up; printf '%s' "$3" > ${W}/joined ;;
  "wlan0 scan") if [ -f ${W}/stuck ]; then echo "SSID/MESH ID                    BSSID              CHAN RATE    S:N     INT CAPS"; elif [ -f ${W}/scan.txt ]; then cat ${W}/scan.txt; else cat <<'X'
SSID/MESH ID                    BSSID              CHAN RATE    S:N     INT CAPS
Casa Rossi                      aa:bb:cc:00:00:01    6   54M -57:-95  100 EPS  RSN WME
Libera                          aa:bb:cc:00:00:02   11   54M -80:-95  100 ES   WME
X
  fi ;;
  "wlan0")
    echo "wlan0: flags=8843<UP,BROADCAST,RUNNING> metric 0 mtu 1500"
    if [ -f ${W}/joined ]; then
      n=$(cat ${W}/joined)
      case "$n" in *" "*) echo "	ssid \\"$n\\" channel 6 (2437 MHz 11g)" ;; *) echo "	ssid $n channel 6 (2437 MHz 11g)" ;; esac
      if [ -f ${W}/ip ]; then echo "	inet 10.0.0.5 netmask 0xffffff00 broadcast 10.0.0.255"; fi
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
  assert.equal(run(w, ["version"]).stdout.trim(), "4");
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

test("power off stops the supplicant, takes the interface down and removes it", () => {
  const w = world({ created: true });
  assert.equal(run(w, ["power", "off"]).status, 0);
  assert.ok(logged(w).includes("killall wpa_supplicant"));
  const l = logged(w);
  assert.ok(l.indexOf("ifconfig wlan0 down") >= 0 && l.indexOf("ifconfig wlan0 down") < l.indexOf("ifconfig wlan0 destroy"));
  assert.ok(!fs.existsSync(path.join(w.dir, "created")), "wlan0 is gone");
});

test("power off with no interface just records the choice", () => {
  const w = world();
  assert.equal(run(w, ["power", "off"]).status, 0);
  assert.ok(fs.existsSync(path.join(w.state, "radio-off")));
  assert.ok(!logged(w).some(l => l.includes("destroy") || l.includes("create")));
});

test("power off then on gives a fresh interface (the scan works again)", () => {
  const w = world({ created: true, settings: "country=IT\nregdomain=ETSI\n" });
  run(w, ["power", "off"]);
  assert.equal(run(w, ["power", "on"]).status, 0);
  const l = logged(w);
  assert.equal(l.filter(x => x.includes("create")).length, 1, "created again after the destroy");
  assert.ok(l.indexOf("ifconfig wlan0 destroy") < l.indexOf("ifconfig wlan0 create wlandev ath0 country IT regdomain ETSI"));
  assert.equal(l[l.length - 1], "ifconfig wlan0 up");
  assert.equal(run(w, ["scan"]).status, 0);
});

test("power on with an interface that is not joined recreates it", () => {
  const w = world({ created: true });
  assert.equal(run(w, ["power", "on"]).status, 0);
  assert.ok(logged(w).includes("ifconfig wlan0 destroy"));
  assert.ok(logged(w).some(l => l.startsWith("ifconfig wlan0 create")));
});

test("power on while already joined leaves the connection alone", () => {
  const w = world({ created: true, joined: "Libera", ip: true });
  assert.equal(run(w, ["power", "on"]).status, 0);
  assert.ok(!logged(w).some(l => l.includes("destroy") || l.includes("create") || l.includes("down")));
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

// ---- remembered networks and automatic reconnect ----------------------------------------------
const SCAN3 = [
  "SSID/MESH ID                    BSSID              CHAN RATE    S:N     INT CAPS",
  "Telefono                        aa:bb:cc:00:00:03    1   54M -45:-95  100 ES   WME",
  "Casa Rossi                      aa:bb:cc:00:00:01    6   54M -70:-95  100 EPS  RSN WME",
  "Vicino                          aa:bb:cc:00:00:04    3   54M -60:-95  100 EPS  RSN WME",
  "",
].join("\n");
const readKnown = w => fs.readFileSync(path.join(w.state, "known"), "utf8");

test("a joined network is remembered: root-only file, newest last, no duplicates", () => {
  const w = world();
  assert.equal(run(w, ["connect", "Casa Rossi"], "goodpassword\n").status, 0);
  assert.equal(run(w, ["connect", "Libera"], "\n").status, 0);
  assert.equal(run(w, ["connect", "Casa Rossi"], "goodpassword\n").status, 0);
  assert.equal(fs.statSync(path.join(w.state, "known")).mode & 0o777, 0o600);
  assert.equal(readKnown(w), "Libera\t\nCasa Rossi\tgoodpassword\n");
  assert.ok(!logged(w).join("\n").includes("goodpassword"), "never on a command line");
});

test("a network that failed to join is NOT remembered", () => {
  const w = world();
  assert.equal(run(w, ["connect", "Casa Rossi"], "badpassword1\n").status, 3);
  assert.ok(!fs.existsSync(path.join(w.state, "known")));
});

test("no remembered network is ever dropped, however many there are", () => {
  const w = world();
  const lines = Array.from({ length: 30 }, (_, i) => `Rete ${i}\t`).join("\n") + "\n";
  fs.writeFileSync(path.join(w.state, "known"), lines);
  assert.equal(run(w, ["connect", "Libera"], "\n").status, 0);
  const kept = readKnown(w).replace(/\n$/, "").split("\n");
  assert.equal(kept.length, 31);
  assert.equal(kept[30], "Libera\t");
  assert.equal(kept[0], "Rete 0\t");
});

test("a radio that finds nothing is rebuilt and scanned again, so the list is not empty for good", () => {
  const w = world({ created: true, stuck: true });
  const r = run(w, ["scan"]);
  assert.equal(r.status, 0);
  assert.match(r.stdout, /Casa Rossi\s+aa:bb:cc:00:00:01/);
  const l = logged(w);
  assert.ok(l.includes("ifconfig wlan0 destroy"), "the interface was not rebuilt");
  assert.ok(l.some(x => x.startsWith("ifconfig wlan0 create wlandev ath0")));
  assert.equal(l.filter(x => x === "ifconfig wlan0 scan").length, 2);
});

test("a scan that already finds networks leaves the interface alone", () => {
  const w = world({ created: true });
  assert.equal(run(w, ["scan"]).status, 0);
  assert.ok(!logged(w).some(l => l.includes("destroy") || l.includes("create")));
});

test("an interface that is joined is never rebuilt, even if the list is empty", () => {
  const w = world({ created: true, joined: "Casa Rossi", ip: true, scan: "SSID/MESH ID  BSSID  CHAN RATE S:N INT CAPS\n" });
  assert.equal(run(w, ["scan"]).status, 0);
  assert.ok(!logged(w).some(l => l.includes("destroy")));
});

test("an interface with a supplicant running is not rebuilt either (a join is under way)", () => {
  const w = world({ created: true, stuck: true });
  fs.writeFileSync(path.join(w.state, "wpa_supplicant-hyadeos.pid"), String(process.pid));
  assert.equal(run(w, ["scan"]).status, 0);
  assert.ok(!logged(w).some(l => l.includes("destroy")));
});

test("reconnect after a start with a stuck radio rebuilds it and joins the remembered network", () => {
  const w = world({ created: true, stuck: true, known: "Libera\t\n" });
  const r = run(w, ["reconnect"]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), "connected Libera");
  assert.ok(logged(w).includes("ifconfig wlan0 destroy"));
});

test("reconnect with nothing remembered, or with the radio switched off, does nothing", () => {
  const none = world({ created: true });
  assert.equal(run(none, ["reconnect"]).stdout.trim(), "nothing-known");
  assert.deepEqual(logged(none).filter(l => !l.startsWith("ifconfig -l")), []);
  const off = world({ created: true, known: "Libera\t\n", radioOff: true });
  assert.equal(run(off, ["reconnect"]).stdout.trim(), "radio-off");
  assert.ok(!logged(off).some(l => l.includes("scan") || l.startsWith("dhclient")));
});

test("reconnect leaves a working connection alone", () => {
  const w = world({ created: true, joined: "Libera", ip: true, known: "Libera\t\n" });
  assert.equal(run(w, ["reconnect"]).stdout.trim(), "already Libera");
  assert.ok(!logged(w).some(l => l.startsWith("dhclient") || l.includes("down")));
});

test("reconnect joins the remembered network with the best signal that is in range", () => {
  const w = world({ created: true, scan: SCAN3, known: "Casa Rossi\tgoodpassword\nTelefono\t\nLontano\t\n" });
  const r = run(w, ["reconnect"]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), "connected Telefono", "Telefono (-45) beats Casa Rossi (-70); Vicino is not remembered");
  assert.ok(logged(w).includes("ifconfig wlan0 ssid Telefono up"));
  assert.ok(!logged(w).some(l => l.includes("Vicino") || l.includes("Lontano")));
});

test("reconnect tries the next remembered network when the first cannot be joined", () => {
  const w = world({ created: true, scan: SCAN3, known: "Casa Rossi\tgoodpassword\nTelefono\tbadpassword1\n" });
  // Telefono is stronger but has a wrong password saved: the supplicant stub never joins it.
  const r = run(w, ["reconnect"]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), "connected Casa Rossi");
});

test("reconnect with no remembered network in range says so, and exits 0", () => {
  const w = world({ created: true, known: "Lontano\t\n" });
  const r = run(w, ["reconnect"]);
  assert.equal(r.status, 0);
  assert.equal(r.stdout.trim(), "none");
  assert.ok(!logged(w).some(l => l.startsWith("dhclient")));
});

test("reconnect fails (exit 3) when remembered networks are in range but none can be joined", () => {
  const w = world({ created: true, scan: SCAN3, known: "Casa Rossi\tbadpassword1\n" });
  const r = run(w, ["reconnect"]);
  assert.equal(r.status, 3);
  assert.match(r.stderr, /Could not join any remembered network/);
});

test("the radio switched off stays off across a reconnect; switching on or joining clears it", () => {
  const w = world({ created: true, known: "Libera\t\n" });
  run(w, ["power", "off"]);
  assert.ok(fs.existsSync(path.join(w.state, "radio-off")));
  assert.equal(run(w, ["reconnect"]).stdout.trim(), "radio-off");
  run(w, ["power", "on"]);
  assert.ok(!fs.existsSync(path.join(w.state, "radio-off")));
  run(w, ["power", "off"]);
  assert.equal(run(w, ["connect", "Libera"], "\n").status, 0);
  assert.ok(!fs.existsSync(path.join(w.state, "radio-off")));
});

test("forget removes one network and keeps the others", () => {
  const w = world({ known: "Libera\t\nCasa Rossi\tgoodpassword\n" });
  assert.equal(run(w, ["forget", "Libera"]).status, 0);
  assert.equal(readKnown(w), "Casa Rossi\tgoodpassword\n");
  assert.equal(run(w, ["forget", "Mai visto"]).status, 0);
  assert.equal(run(w, ["forget", "a\nb"]).status, 2);
  assert.equal(readKnown(w), "Casa Rossi\tgoodpassword\n");
});

test("names with awk or shell special characters are matched literally", () => {
  const w = world({ created: true, known: "a\\nb$x\tgoodpassword\nCasa Rossi\tgoodpassword\n" });
  assert.equal(run(w, ["forget", "a\\nb$x"]).status, 0);
  assert.equal(readKnown(w), "Casa Rossi\tgoodpassword\n");
});

test("list prints the names of the remembered networks and never a password", () => {
  const w = world({ known: "Libera\t\nCasa Rossi\tgoodpassword\n" });
  const r = run(w, ["list"]);
  assert.equal(r.status, 0);
  assert.equal(r.stdout, "Libera\nCasa Rossi\n");
  assert.ok(!r.stdout.includes("goodpassword") && !r.stderr.includes("goodpassword"));
  assert.equal(run(world(), ["list"]).stdout, "", "nothing remembered: nothing printed");
});

test("disconnect leaves the network, keeps it remembered and stops the automatic reconnect", () => {
  const w = world({ created: true, joined: "Casa Rossi", ip: true, known: "Casa Rossi\tgoodpassword\n" });
  assert.equal(run(w, ["disconnect"]).status, 0);
  assert.ok(fs.existsSync(path.join(w.state, "left")));
  assert.equal(readKnown(w), "Casa Rossi\tgoodpassword\n", "still remembered");
  assert.ok(logged(w).some(l => l.startsWith("killall wpa_supplicant")) && logged(w).some(l => l.startsWith("killall dhclient")));
  assert.ok(logged(w).includes("ifconfig wlan0 down"));
  assert.equal(run(w, ["reconnect"]).stdout.trim(), "disconnected");
  assert.ok(!logged(w).some(l => l.startsWith("wpa_supplicant")), "nothing was joined");
});

test("joining a network or switching the radio on clears a disconnect", () => {
  const w = world({ created: true, known: "Libera\t\n" });
  run(w, ["disconnect"]);
  assert.equal(run(w, ["connect", "Libera"], "\n").status, 0);
  assert.ok(!fs.existsSync(path.join(w.state, "left")));
  run(w, ["disconnect"]);
  run(w, ["power", "on"]);
  assert.ok(!fs.existsSync(path.join(w.state, "left")));
});

test("disconnect with no interface just records the choice", () => {
  const w = world();
  assert.equal(run(w, ["disconnect"]).status, 0);
  assert.ok(fs.existsSync(path.join(w.state, "left")));
  assert.ok(!logged(w).some(l => l.startsWith("ifconfig wlan0")));
});
