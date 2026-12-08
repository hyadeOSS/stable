const test = require("node:test");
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
  put("etc/gettytab", "default:\\\n\t:cb:ce:ck:lc:fd#1000:im=\\r\\n%s/%m (%h) (%t)\\r\\n\\r\\n:sp#1200:\n\nPc|Pc console:\\\n\t:np:sp#115200:\n");
  put("etc/ttys", 'console\tnone\tunknown\toff\tsecure\nttyv0\t"/usr/libexec/getty Pc"\txterm\ton\tsecure\nttyv1\t"/usr/libexec/getty Pc"\txterm\ton\tsecure\n');
  put("home/davide/.profile", "# my profile\nexport EDITOR=vi\n");
  put("home/davide/.xinitrc", "exec openbox\n");
  return root;
}
const run = (root, ...args) => spawnSync("sh", [SCRIPT, ...args], { env: { ...process.env, HYADEOS_ROOT: root }, encoding: "utf8" });
const read = (root, rel) => fs.readFileSync(path.join(root, rel), "utf8");
const snapshot = root => Object.fromEntries(["boot/loader.conf", "etc/gettytab", "etc/ttys", "home/davide/.profile", "home/davide/.xinitrc"].map(f => [f, read(root, f)]));

test("setup: loader, automatic login on ttyv0 only, X after login, xinitrc", () => {
  const root = fakeRoot();
  const r = run(root, "davide");
  assert.equal(r.status, 0, r.stderr);
  const loader = read(root, "boot/loader.conf");
  assert.match(loader, /^beastie_disable="YES"$/m);
  assert.match(loader, /^autoboot_delay="1"$/m);
  assert.match(loader, /^boot_mute="YES"$/m);
  assert.doesNotMatch(loader, /autoboot_delay="10"/);
  assert.match(loader, /kern\.geom\.label/, "other settings kept");
  assert.match(read(root, "etc/gettytab"), /^hyadeoslogin:\\\n\t:al=davide:tc=Pc:$/m);
  const ttys = read(root, "etc/ttys");
  assert.match(ttys, /^ttyv0\t"\/usr\/libexec\/getty hyadeoslogin"\txterm\ton\tsecure$/m);
  assert.match(ttys, /^ttyv1\t"\/usr\/libexec\/getty Pc"/m, "the other consoles keep the normal login");
  const profile = read(root, "home/davide/.profile");
  assert.match(profile, /export EDITOR=vi/);
  assert.match(profile, /"\$\(tty\)" = "\/dev\/ttyv0"/);
  assert.match(profile, /exec startx/);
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

test("--undo puts every file back exactly as it was", () => {
  const root = fakeRoot();
  const before = snapshot(root);
  run(root, "davide");
  run(root, "davide"); // twice: the first backup must survive
  const r = run(root, "--undo", "davide");
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(snapshot(root), before);
});

test("a different port goes into the xinitrc; no user is a usage error", () => {
  const root = fakeRoot();
  const r = spawnSync("sh", [SCRIPT, "davide"], { env: { ...process.env, HYADEOS_ROOT: root, HYADEOS_PORT: "3100" }, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.match(read(root, "home/davide/.xinitrc"), /127\.0\.0\.1:3100/);
  assert.equal(run(root).status, 2);
});
