// These run the FreeBSD shell scripts: they need a Unix shell.
const test = process.platform === "win32" ? require("node:test").skip : require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const SCRIPT = path.join(__dirname, "..", "freebsd", "install-to-disk.sh");

// A pretend FreeBSD: the commands the script only READS from are stubs in a private PATH.
// Running from a stick on da0 (ZFS pool "zroot" on a gpt label), an internal SSD on ada0,
// an empty card reader on da1. Nothing here can change a disk: every changing command is
// only printed by --dry-run, and none of them exist in the stub directory.
function world(over = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "install-"));
  const put = (name, body) => { fs.writeFileSync(path.join(dir, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 }); };
  const cfg = {
    uname: "FreeBSD", uid: "0", rootDs: "zroot/ROOT/default", disks: "da0 ada0 da1 cd0",
    poolDev: "/dev/gpt/zfs0", mounts: "", pools: "zroot", used: 3000000000,
    sizes: { da0: 31000000000, ada0: 240057409536, da1: 0 }, swaps: "", glabel: "gpt/zfs0 N/A da0p3",
    ...over,
  };
  put("uname", `echo ${cfg.uname}`);
  put("id", `echo ${cfg.uid}`);
  put("sysctl", `case "$*" in "-n kern.disks") echo "${cfg.disks}";; "-n machdep.bootmethod") echo BIOS;; esac`);
  put("mount", `echo "${cfg.rootDs} on / (zfs, local)"; echo "devfs on /dev (devfs)"; printf '%b' "${cfg.mounts}"`);
  put("zpool", `case "$1" in
  status) echo "  pool: zroot"; echo "	NAME   STATE"; echo "	zroot  ONLINE"; echo "	  ${cfg.poolDev}  ONLINE";;
  list) case "$*" in *allocated*) echo ${cfg.used};; *) for p in ${cfg.pools}; do echo $p; done;; esac;;
esac`);
  put("glabel", `echo "Name Status Components"; echo "${cfg.glabel}"`);
  put("diskinfo", Object.entries(cfg.sizes).map(([d, b]) => `[ "$1" = ${d} ] && echo "${d} 512 ${b} 1 0 0"`).join("\n") + "\ntrue");
  put("geom", `echo "   descr: Kingston SA400S37240G"`);
  put("gpart", `case "$1" in show) echo "=>  40  1000  $3  GPT  (232G)"; echo "    40  1000  1  ntfs  (500K)";; esac`);
  put("swapinfo", `echo "Device 1K-blocks Used Avail Capacity"; for s in ${cfg.swaps}; do echo "$s 1 0 1 0%"; done; true`);
  return dir;
}
const run = (dir, args, { input = "", env = {} } = {}) => spawnSync("/bin/sh", [SCRIPT, ...args], {
  env: { PATH: `${dir}:/usr/bin:/bin`, ...env }, input, encoding: "utf8",
});
const lines = text => text.split("\n").filter(l => l.startsWith("+ ")).map(l => l.slice(2));

test("the script parses with the system shell", () => {
  const r = spawnSync("/bin/sh", ["-n", SCRIPT], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
});

test("--list: the stick it runs from (a gpt label on da0) and empty disks are never offered", () => {
  const r = run(world(), ["--list"]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /ada0  240 GB  Kingston/);
  assert.doesNotMatch(r.stdout, /\n\s+da0 /, "the boot disk is not a target");
  assert.doesNotMatch(r.stdout, /da1/, "an empty card reader is not a target");
  assert.doesNotMatch(r.stdout, /cd0/);
});

test("a disk with a mounted file system is not offered either", () => {
  const r = run(world({ mounts: "/dev/ada0p2 on /data (ufs, local)\\n" }), ["--list"]);
  assert.match(r.stdout, /No disk to install on/);
});

test("refuses the disk it runs from, with a clear reason, and runs nothing", () => {
  const r = run(world(), ["--dry-run", "--disk", "da0"]);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /da0 is the disk the system runs from/);
  assert.equal(lines(r.stdout).length, 0);
});

test("the boot disk is found even when the pool device is a plain partition", () => {
  const r = run(world({ poolDev: "/dev/da0p3" }), ["--dry-run", "--disk", "da0"]);
  assert.match(r.stderr, /runs from/);
});

test("refuses a disk that is not a disk", () => {
  const r = run(world(), ["--dry-run", "--disk", "sda"]);
  assert.match(r.stderr, /not a disk this can install on/);
});

test("--yes without --disk will not pick a disk to erase", () => {
  const r = run(world(), ["--yes"]);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /--yes needs --disk/);
});

test("not root, not FreeBSD, UFS root, same pool name, pool name taken: all refused", () => {
  assert.match(run(world({ uid: "1001" }), ["--list"]).stderr, /as root/);
  assert.match(run(world({ uname: "Linux" }), ["--list"]).stderr, /FreeBSD only/);
  assert.match(run(world({ rootDs: "/dev/ada0p2" }), ["--list"]).stderr, /not on ZFS/);
  assert.match(run(world(), ["--list", "--pool", "zroot"]).stderr, /cannot be called 'zroot'/);
  assert.match(run(world({ pools: "zroot hyadeos" }), ["--list"]).stderr, /already imported/);
  assert.match(run(world(), ["--list", "--pool", "1bad"]).stderr, /pool name/);
  assert.match(run(world(), ["--list", "--swap", "lots"]).stderr, /bad --swap/);
});

test("a disk too small for the system is refused", () => {
  const r = run(world({ used: 30000000000, sizes: { da0: 31000000000, ada0: 32000000000, da1: 0 } }), ["--dry-run", "--disk", "ada0"]);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /too small/);
});

test("without --yes the disk name must be typed: anything else changes nothing", () => {
  const dir = world();
  const wrong = run(dir, ["--disk", "ada0"], { input: "yes\n" });
  assert.notEqual(wrong.status, 0);
  assert.match(wrong.stderr, /not confirmed, nothing changed/);
  assert.equal(lines(wrong.stdout).length, 0);
  const none = run(dir, ["--disk", "ada0"], { input: "" });
  assert.notEqual(none.status, 0);
});

test("dry run: the whole plan, in order, for ada0 only, never touching the stick", () => {
  const dir = world();
  const fstab = path.join(dir, "fstab");
  fs.writeFileSync(fstab, "# Device Mountpoint FStype Options Dump Pass#\n/dev/ada0p2\tnone\tswap\tsw\t0\t0\ntmpfs\t/tmp\ttmpfs\trw\t0\t0\n/dev/gpt/efiboot0\t/boot/efi\tmsdosfs\trw\t2\t2\n");
  const r = run(dir, ["--dry-run", "--disk", "ada0"], { env: { HYADEOS_FSTAB: fstab } });
  assert.equal(r.status, 0, r.stderr);
  const steps = lines(r.stdout).map(l => l.replace(/\s+/g, " "));
  const at = needle => { const i = steps.findIndex(l => l.includes(needle)); assert.ok(i >= 0, `missing step: ${needle}\n${steps.join("\n")}`); return i; };
  const order = [
    "gpart destroy -F ada0", "gpart create -s gpt ada0",
    "gpart add -t freebsd-boot -b 40 -s 512k -l hboot ada0",
    "gpart add -t efi -b 2048 -s 260m -l hesp ada0",
    "gpart add -t freebsd-swap -a 1m -s 4g -l hswap ada0",
    "gpart add -t freebsd-zfs -a 1m -l hzfs ada0",
    "newfs_msdos -F 32", "EFI/BOOT/BOOTX64.EFI",
    "zpool create -f -o altroot=/mnt -o ashift=12 -O compression=lz4 -O atime=off -m none hyadeos /dev/gpt/hzfs",
    "zfs snapshot -r zroot@hyadeos-install-", "zfs send -R zroot@hyadeos-install-",
    "zpool set bootfs=hyadeos/ROOT/default hyadeos", "zfs mount hyadeos/ROOT/default",
    "gpart bootcode -b /boot/pmbr -p /boot/gptzfsboot -i", "zpool export hyadeos",
  ].map(at);
  assert.deepEqual(order, [...order].sort((a, b) => a - b), "steps are in the right order");
  assert.ok(!r.stdout.match(/gpart (create|destroy|add|bootcode)[^\n]* da0/), "never partitions the stick");
  assert.ok(!r.stdout.match(/zpool (create|destroy)[^\n]* zroot/), "never touches the running pool");
  // fstab: the old swap and the old ESP line go, the rest stays, the new swap comes in
  assert.match(r.stdout, /^ {4}tmpfs\t\/tmp\t/m);
  assert.match(r.stdout, /^ {4}\/dev\/gpt\/hswap\tnone\tswap\tsw\t0\t0$/m);
  assert.doesNotMatch(r.stdout, /ada0p2/);
  assert.doesNotMatch(r.stdout, /efiboot0/);
  assert.match(r.stdout, /Dry run finished: nothing was changed/);
});

test("swap on the target disk is switched off first (the trap of the Acer install)", () => {
  const r = run(world({ swaps: "/dev/ada0p2 /dev/gpt/zswap" }), ["--dry-run", "--disk", "ada0"]);
  const steps = lines(r.stdout);
  assert.ok(steps.includes("swapoff /dev/ada0p2"));
  assert.ok(!steps.some(l => l.startsWith("swapoff") && l.includes("zswap")), "the stick's own swap is left alone");
  assert.ok(steps.findIndex(l => l.startsWith("swapoff")) < steps.findIndex(l => l.startsWith("gpart destroy")));
});

test("--swap 0 makes no swap partition and leaves no swap line; --pool renames the pool", () => {
  const dir = world();
  const fstab = path.join(dir, "fstab");
  fs.writeFileSync(fstab, "/dev/ada0p2\tnone\tswap\tsw\t0\t0\n");
  const r = run(dir, ["--dry-run", "--disk", "ada0", "--swap", "0", "--pool", "casa"], { env: { HYADEOS_FSTAB: fstab } });
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(r.stdout, /freebsd-swap/);
  assert.doesNotMatch(r.stdout, /hswap/);
  assert.match(r.stdout, /zpool set bootfs=casa\/ROOT\/default casa/);
});
