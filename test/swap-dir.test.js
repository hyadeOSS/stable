const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { swapDir } = require("../lib/swap-dir");

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "hyadeos-swap-"));
const make = (dir, name, text) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, name), text); };
const eperm = () => Object.assign(new Error("EPERM, Permission denied"), { code: "EPERM" });

test("swaps in the new folder and replaces an existing one", () => {
  const root = tmp();
  try {
    make(path.join(root, "app"), "old.txt", "old");
    make(path.join(root, "stage"), "new.txt", "new");
    assert.equal(swapDir(path.join(root, "stage"), path.join(root, "app")), "rename");
    assert.deepEqual(fs.readdirSync(path.join(root, "app")), ["new.txt"]);
    assert.equal(fs.existsSync(path.join(root, "stage")), false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("retries EPERM and then succeeds", () => {
  const root = tmp();
  try {
    make(path.join(root, "stage"), "new.txt", "new");
    let fails = 2;
    const fileSystem = { ...fs, renameSync(a, b) { if (fails-- > 0) throw eperm(); return fs.renameSync(a, b); },
      rmSync: fs.rmSync, cpSync: fs.cpSync };
    assert.equal(swapDir(path.join(root, "stage"), path.join(root, "app"), { fileSystem, wait() {} }), "rename");
    assert.equal(fs.readFileSync(path.join(root, "app", "new.txt"), "utf8"), "new");
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("falls back to copying when rename keeps failing", () => {
  const root = tmp();
  try {
    make(path.join(root, "stage"), "new.txt", "new");
    const fileSystem = { ...fs, renameSync() { throw eperm(); }, rmSync: fs.rmSync, cpSync: fs.cpSync };
    assert.equal(swapDir(path.join(root, "stage"), path.join(root, "app"), { fileSystem, wait() {} }), "copy");
    assert.equal(fs.readFileSync(path.join(root, "app", "new.txt"), "utf8"), "new");
    assert.equal(fs.existsSync(path.join(root, "stage")), false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("gives a clear error when copying fails too, and does not retry other errors", () => {
  const busy = { ...fs, renameSync() { throw eperm(); }, cpSync() { throw eperm(); } };
  assert.throws(() => swapDir("a", "b", { fileSystem: busy, wait() {} }), /close the app and try again/);
  let calls = 0;
  const other = { ...fs, rmSync() {}, renameSync() { calls++; throw Object.assign(new Error("ENOENT"), { code: "ENOENT" }); } };
  assert.throws(() => swapDir("a", "b", { fileSystem: other, wait() {} }), /ENOENT/);
  assert.equal(calls, 1);
});
