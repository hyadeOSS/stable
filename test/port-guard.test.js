// The kernel's port is taken (EADDRINUSE): who holds it, and when it is safe to stop it.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const net = require("net");
const path = require("path");
const guard = require("../lib/port-guard");

const quiet = { log() {}, warn() {}, error() {} };

test("Windows netstat output: only listeners on that exact port", () => {
  const out = [
    "  Proto  Local Address          Foreign Address        State           PID",
    "  TCP    127.0.0.1:3000         0.0.0.0:0              LISTENING       4120",
    "  TCP    127.0.0.1:3000         127.0.0.1:55012        ESTABLISHED     4120",
    "  TCP    127.0.0.1:30001        0.0.0.0:0              LISTENING       999",
    "  TCP    0.0.0.0:13000          0.0.0.0:0              LISTENING       998",
    "  TCP    [::]:3000              [::]:0                 LISTENING       777"
  ].join("\r\n");
  assert.deepEqual(guard.parseListeningPids(out, 3000, "win32").sort((a, b) => a - b), [777, 4120]);
});

test("lsof output: one PID per line, noise ignored", () => {
  assert.deepEqual(guard.parseListeningPids("1234\n5678\n\nx\n", 3000, "linux"), [1234, 5678]);
  assert.deepEqual(guard.parseListeningPids("", 3000, "linux"), []);
});

test("isPortFree sees a real listener", async () => {
  const server = net.createServer();
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  assert.equal(await guard.isPortFree(port), false);
  await new Promise(resolve => server.close(resolve));
  assert.equal(await guard.isPortFree(port), true);
});

function scenario({ free = [false, true], health, pids = [4120], killed = [] } = {}) {
  let call = 0;
  return {
    killed,
    options: {
      port: 3000, ownPids: [1], log: quiet,
      isFree: async () => free[Math.min(call++, free.length - 1)],
      requestHealth: async () => { if (health instanceof Error) throw health; return health; },
      findPids: async () => pids,
      kill: async pid => { killed.push(pid); },
      wait: async () => true
    }
  };
}

test("a free port needs nothing", async () => {
  const s = scenario({ free: [true] });
  assert.deepEqual(await guard.ensurePortFree(s.options), { free: true });
  assert.deepEqual(s.killed, []);
});

test("an orphaned hyadeOS kernel is stopped", async () => {
  const s = scenario({ health: { status: "ok", instanceId: "abc" } });
  assert.deepEqual(await guard.ensurePortFree(s.options), { free: true });
  assert.deepEqual(s.killed, [4120]);
});

test("another program is never killed", async () => {
  const s = scenario({ health: new Error("not http") });
  const result = await guard.ensurePortFree(s.options);
  assert.equal(result.free, false);
  assert.equal(result.foreign, true);
  assert.deepEqual(s.killed, []);
  const other = scenario({ health: { hello: "world" } }); // answers HTTP but is not a kernel
  assert.equal((await guard.ensurePortFree(other.options)).foreign, true);
  assert.deepEqual(other.killed, []);
});

test("this launcher's own process is never killed", async () => {
  const s = scenario({ health: { status: "ok", instanceId: "abc" }, pids: [1] });
  const result = await guard.ensurePortFree(s.options);
  assert.equal(result.free, false);
  assert.deepEqual(s.killed, []);
});

test("an old kernel that will not stop is reported, not hidden", async () => {
  const s = scenario({ health: { status: "ok", instanceId: "abc" } });
  s.options.wait = async () => false;
  const result = await guard.ensurePortFree(s.options);
  assert.equal(result.free, false);
  assert.equal(result.foreign, false);
});

test("the launcher wires the lock, the port check and the tree kill", () => {
  const source = fs.readFileSync(path.join(__dirname, "..", "launcher.js"), "utf8");
  assert.match(source, /requestSingleInstanceLock\(\)/);
  assert.match(source, /second-instance/);
  assert.match(source, /portGuard\.ensurePortFree/);
  assert.match(source, /releaseSingleInstanceLock\(\)\s*;[^\n]*\n\s*app\.relaunch\(\)/); // a relaunch must not be turned away
  assert.doesNotMatch(source, /backendProcess\.kill\(\)/);
});
