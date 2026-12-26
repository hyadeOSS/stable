// run.js against a stand-in kernel: restarts, and going back when an update does not start.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

function install(t, server) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hyadeos-run-test-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  fs.mkdirSync(path.join(root, "lib"));
  for (const file of ["run.js", "lib/env.js", "lib/rollback.js"]) fs.copyFileSync(path.join(__dirname, "..", file), path.join(root, file));
  fs.writeFileSync(path.join(root, "version.json"), JSON.stringify({ version: "1.0.0" }));
  fs.writeFileSync(path.join(root, "server.js"), server);
  return root;
}

const run = root => new Promise(resolve => {
  const child = spawn(process.execPath, ["run.js"], { cwd: root, env: { ...process.env, HYADEOS_PORT: "1" }, stdio: ["ignore", "pipe", "pipe"] });
  let output = "";
  child.stdout.on("data", chunk => { output += chunk; });
  child.stderr.on("data", chunk => { output += chunk; });
  child.on("exit", code => resolve({ code, output }));
});

// Appends one line per start, then exits with the code listed for that start.
const exits = codes => `const fs = require("fs");
fs.appendFileSync("starts.log", process.env.HYADEOS_SUPERVISED + "\\n");
process.exit(${JSON.stringify(codes)}[fs.readFileSync("starts.log", "utf8").trim().split("\\n").length - 1]);`;

test("a reboot starts the kernel again, a shutdown ends the supervisor", async t => {
  const root = install(t, exits([22, 1, 20]));
  const result = await run(root);
  assert.equal(result.code, 0, result.output);
  assert.equal(fs.readFileSync(path.join(root, "starts.log"), "utf8"), "1\n1\n1\n");
});

test("an update that never starts is undone", async t => {
  const rollback = require("../lib/rollback");
  const root = install(t, "process.exit(0);");
  rollback.createRollbackPoint(root, [{ relativePath: "server.js" }, { relativePath: "version.json" }], {
    fromVersion: "1.0.0", toVersion: "1.0.1", isProtected: () => false
  });
  fs.writeFileSync(path.join(root, "server.js"), "process.exit(1);");
  const result = await run(root);
  assert.equal(result.code, 0, result.output);
  assert.match(result.output, /restored 1\.0\.0/);
});
