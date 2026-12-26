// These run the FreeBSD shell scripts: they need a Unix shell.
const test = process.platform === "win32" ? require("node:test").skip : require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const SCRIPT = path.join(__dirname, "..", "freebsd", "setup-kiosk.sh");

// A copy of the files the script edits, like a stock FreeBSD install.
function fakeRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "kiosk-"));
  const put = (rel, text) => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };
  put("boot/loader.conf", 'kern.geom.label.disk_ident.enable="0"\nautoboot_delay="10"\n');
  put("etc/rc.conf", 'hostname="laptop"\nsshd_enable="YES"\n');
  put("etc/gettytab", "default:\\\n\t:cb:ce:ck:lc:fd#1000:im=\\r\\n%s/%m (%h) (%t)\\r\\n\\r\\n:sp#1200:\n\nPc|Pc console:\\\n\t:np:sp#115200:\n");
  put("etc/ttys", 'console\tnone\tunknown\toff\tsecure\nttyv0\t"/usr/libexec/getty Pc"\txterm\ton\tsecure\nttyv1\t"/usr/libexec/getty Pc"\txterm\ton\tsecure\n');
  put("home/davide/.profile", "# my profile\nexport EDITOR=vi\n");
  put("home/davide/.xinitrc", "exec openbox\n");
  return root;
}
const run = (root, ...args) => spawnSync("sh", [SCRIPT, ...args], { env: { ...process.env, HYADEOS_ROOT: root }, encoding: "utf8" });
const read = (root, rel) => fs.readFileSync(path.join(root, rel), "utf8");
const snapshot = root => Object.fromEntries(["boot/loader.conf", "etc/rc.conf", "etc/gettytab", "etc/ttys", "home/davide/.profile", "home/davide/.xinitrc"].map(f => [f, read(root, f)]));

test("setup: loader, automatic login on ttyv0 only, X after login, xinitrc", () => {
  const root = fakeRoot();
  const r = run(root, "davide");
  assert.equal(r.status, 0, r.stderr);
  const loader = read(root, "boot/loader.conf");
  assert.match(loader, /^beastie_disable="YES"$/m);
  assert.match(loader, /^autoboot_delay="0"$/m);
  assert.match(loader, /^boot_mute="YES"$/m);
  assert.match(loader, /^loader_logo="none"$/m);
  assert.match(loader, /^verbose_loading="NO"$/m);
  assert.match(loader, /^splash="\/boot\/images\/hyadeos-splash\.png"$/m);
  assert.match(loader, /^shutdown_splash="\/boot\/images\/hyadeos-splash\.png"$/m);
  assert.deepEqual(fs.readFileSync(path.join(root, "boot/images/hyadeos-splash.png")), fs.readFileSync(path.join(__dirname, "..", "freebsd", "boot-splash.png")));
  assert.match(read(root, "etc/rc.conf"), /^rc_startmsgs="NO"$/m);
  assert.match(read(root, "etc/rc.conf"), /^sshd_enable="YES"$/m, "other rc.conf settings kept");
  assert.match(read(root, "home/davide/.hushlogin"), /hyadeos-kiosk/);
  assert.doesNotMatch(loader, /autoboot_delay="10"/);
  assert.match(loader, /kern\.geom\.label/, "other settings kept");
  assert.match(read(root, "etc/gettytab"), /^hyadeoslogin:\\\n\t:im=:al=davide:tc=Pc:$/m, "no FreeBSD banner before the automatic login");
  const ttys = read(root, "etc/ttys");
  assert.match(ttys, /^ttyv0\t"\/usr\/libexec\/getty hyadeoslogin"\txterm\ton\tsecure$/m);
  assert.match(ttys, /^ttyv1\t"\/usr\/libexec\/getty Pc"/m, "the other consoles keep the normal login");
  const profile = read(root, "home/davide/.profile");
  assert.match(profile, /export EDITOR=vi/);
  assert.match(profile, /"\$\(tty\)" = "\/dev\/ttyv0"/);
  assert.match(profile, /^\tclear$/m);
  assert.match(profile, /exec startx > "\$HOME\/\.startx\.log" 2>&1/, "X messages never reach the console");
  const xinit = read(root, "home/davide/.xinitrc");
  assert.match(xinit, /fetch -q -o \/dev\/null http:\/\/127\.0\.0\.1:3000\/api\/system\/health/);
  assert.match(xinit, /^exec surf -F "http:\/\/127\.0\.0\.1:3000\/boot\?anim=pulse&min=3000"$/m, "URL quoted: an unquoted & would send surf to the background");
  assert.match(xinit, /^openbox &$/m);
  fs.accessSync(path.join(root, "home/davide/.xinitrc"), fs.constants.X_OK);
});

test("setup twice changes nothing more (idempotent)", () => {
  const root = fakeRoot();
  run(root, "davide");
  const once = snapshot(root);
  const r = run(root, "davide");
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(snapshot(root), once);
  assert.equal((read(root, "home/davide/.profile").match(/hyadeos-kiosk/g) || []).length, 1);
  assert.equal((read(root, "etc/gettytab").match(/^hyadeoslogin:/gm) || []).length, 1);
});

test("a machine set up by the older script is brought up to date, once", () => {
  const root = fakeRoot();
  run(root, "davide");
  // what the previous version wrote
  const g = path.join(root, "etc/gettytab"), pr = path.join(root, "home/davide/.profile");
  fs.writeFileSync(g, read(root, "etc/gettytab").replace(":im=:al=", ":al="));
  fs.writeFileSync(pr, read(root, "home/davide/.profile").replace(/\tclear\n/, "").replace(/ > "\$HOME\/\.startx\.log" 2>&1/, ""));
  run(root, "davide");
  const once = snapshot(root);
  assert.match(once["etc/gettytab"], /:im=:al=davide:/);
  assert.match(once["home/davide/.profile"], /startx\.log/);
  run(root, "davide");
  assert.deepEqual(snapshot(root), once);
  assert.equal((once["etc/gettytab"].match(/:im=:/g) || []).length, 1, "never doubled");
});

test("the loader wait can be changed, -1 means it cannot be interrupted", () => {
  const root = fakeRoot();
  const r = spawnSync("sh", [SCRIPT, "davide"], { env: { ...process.env, HYADEOS_ROOT: root, HYADEOS_BOOT_DELAY: "-1" }, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.match(read(root, "boot/loader.conf"), /^autoboot_delay="-1"$/m);
});

test("--undo puts every file back exactly as it was", () => {
  const root = fakeRoot();
  const before = snapshot(root);
  run(root, "davide");
  run(root, "davide"); // twice: the first backup must survive
  const r = run(root, "--undo", "davide");
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(snapshot(root), before);
  assert.equal(fs.existsSync(path.join(root, "home/davide/.hushlogin")), false, "the .hushlogin the script made is removed");
  assert.equal(fs.existsSync(path.join(root, "boot/images/hyadeos-splash.png")), false, "the star picture is removed");
});

test("--undo keeps a .hushlogin the user had before", () => {
  const root = fakeRoot();
  fs.writeFileSync(path.join(root, "home/davide/.hushlogin"), "");
  run(root, "davide");
  run(root, "--undo", "davide");
  assert.equal(read(root, "home/davide/.hushlogin"), "");
});

test("a different port goes into the xinitrc; no user is a usage error", () => {
  const root = fakeRoot();
  const r = spawnSync("sh", [SCRIPT, "davide"], { env: { ...process.env, HYADEOS_ROOT: root, HYADEOS_PORT: "3100" }, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.match(read(root, "home/davide/.xinitrc"), /127\.0\.0\.1:3100/);
  assert.equal(run(root).status, 2);
});

test("the boot picture is a 240x200 RGBA PNG, like FreeBSD's own freebsd-logo-rev.png", () => {
  const png = fs.readFileSync(path.join(__dirname, "..", "freebsd", "boot-splash.png"));
  assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.equal(png.readUInt32BE(16), 240);
  assert.equal(png.readUInt32BE(20), 200);
  assert.equal(png[24], 8, "8 bits per channel");
  assert.equal(png[25], 6, "colour type 6 = RGBA");
  assert.equal(png[28], 0, "not interlaced");
  assert.ok(png.length < 20000);
});

test("swap: a machine with none gets a 2 GB swap file in fstab; --undo removes it", () => {
  const root = fakeRoot();
  fs.writeFileSync(path.join(root, "etc/fstab"), "# Device\tMountpoint\tFStype\tOptions\tDump\tPass#\n/dev/ada0p2\t/\tufs\trw\t1\t1\n");
  const r = run(root, "davide");
  assert.equal(r.status, 0, r.stderr);
  assert.match(read(root, "etc/fstab"), /^md99\tnone\tswap\tsw,file=\/usr\/swap0,late\t0\t0$/m);
  run(root, "davide");
  assert.equal((read(root, "etc/fstab").match(/swap0/g) || []).length, 1, "not added twice");
  run(root, "--undo", "davide");
  assert.doesNotMatch(read(root, "etc/fstab"), /swap/);
  assert.equal(fs.existsSync(path.join(root, "etc/hyadeos-swap")), false);
});

test("swap: an existing swap partition, or HYADEOS_SWAP=0, is left alone", () => {
  const root = fakeRoot();
  const fstab = "/dev/ada0p2\t/\tufs\trw\t1\t1\n/dev/ada0p3\tnone\tswap\tsw\t0\t0\n";
  fs.writeFileSync(path.join(root, "etc/fstab"), fstab);
  assert.equal(run(root, "davide").status, 0);
  assert.equal(read(root, "etc/fstab"), fstab);
  const root2 = fakeRoot();
  const r = spawnSync("sh", [SCRIPT, "davide"], { env: { ...process.env, HYADEOS_ROOT: root2, HYADEOS_SWAP: "0" }, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(fs.existsSync(path.join(root2, "etc/fstab")) ? read(root2, "etc/fstab") : "", /swap/);
});

test("the .profile stops restarting X after 3 starts in 2 minutes", () => {
  const root = fakeRoot();
  run(root, "davide");
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "kiosk-home-"));
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), "kiosk-bin-"));
  const stub = (name, body) => { fs.writeFileSync(path.join(bin, name), "#!/bin/sh\n" + body + "\n", { mode: 0o755 }); };
  stub("tty", "echo /dev/ttyv0");
  stub("clear", "true");
  stub("startx", 'echo start >> "$HOME/starts"; exit 1');
  const login = () => spawnSync("sh", ["-c", ". " + path.join(root, "home/davide/.profile")], { env: { PATH: bin + ":" + process.env.PATH, HOME: home }, encoding: "utf8" });
  for (let i = 0; i < 3; i++) assert.doesNotMatch(login().stdout, /not restarting/);
  const fourth = login();
  assert.match(fourth.stdout, /not restarting/);
  assert.match(fourth.stdout, /Xorg\.0\.log/);
  assert.equal(read(home, "starts").trim().split("\n").length, 3, "X was started three times, not four");
  assert.equal(fs.existsSync(path.join(home, ".startx.tries")), false, "after the stop the counter starts again");
});
