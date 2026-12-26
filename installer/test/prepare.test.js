// What goes into the installer: the system's own files, never those of the person who builds it.
const test = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { prepare, privateFiles } = require("../scripts/prepare.js");

test("only the files git tracks are bundled, and a tracked personal file stops the build", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hyadeos-prepare-test-"));
  const repository = path.join(dir, "repo"), destination = path.join(dir, "out");
  const write = (name, text = "x") => { const file = path.join(repository, name); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
  const git = (...args) => execFileSync("git", args, { cwd: repository, stdio: "ignore" });
  try {
    const system = ["server.js", "launcher.js", "preload.js", "boot.html", "package.json", "node_modules/express/package.json", "desktop/page.html"];
    for (const name of [...system, "test/a.test.js", "installer/main.js", ".github/x.yml"]) write(name);
    git("init"); git("add", "-A");
    for (const name of ["config.json", "session.key", "keys.json", ".env", "desktop/home/letter.txt", "user-homes/u1/a.txt", "desktop/assets/avatar.user.png"]) write(name);
    assert.equal(prepare(repository, destination), system.length);
    const bundled = fs.readdirSync(destination, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile()).length;
    assert.equal(bundled, system.length);
    git("add", "-f", "session.key");
    assert.throws(() => prepare(repository, destination), /personal files must not go into the installer: session\.key/);
  } finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
});

test("personal files are recognised by name", () => {
  const personal = ["config.json", ".env", "spotify-token.json", "user-homes", "user-homes/u1/x", "desktop\\home\\x", "desktop/assets/wallpaper.user.png", "desktop/notes-db.json"];
  assert.deepEqual(privateFiles("", [...personal, "desktop/homepage.html", "desktop/apps/users.html", ".env.example", "node_modules/x/config.json"]), personal.map(name => name.replace(/\\/g, "/")));
});
