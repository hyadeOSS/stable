// Boots a real kernel on a clean copy of system/ (no user data) and walks the first-run
// and login flow over HTTP. Needs system/node_modules (npm install in system/).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

const SYSTEM = path.join(__dirname, "..");
const PORT = 39000 + Math.floor(Math.random() * 1000);
const BASE = `http://127.0.0.1:${PORT}`;
const APPS = `http://127.0.0.1:${PORT + 1}`;
// Never copy the developer's own data into the test install.
const SKIP = [/^node_modules/, /^\.rollback/, /^test[\\/]/, /^desktop[\\/]home/, /\.log$/,
  /^(config\.json|keys\.json|session\.key|\.env|spotify-token\.json|desktop[\\/]notes-db\.json)$/];

let kernel;
let root;
let output = "";

test.before(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "hyadeos-kernel-test-"));
  fs.cpSync(SYSTEM, root, {
    recursive: true,
    filter: source => {
      const relative = path.relative(SYSTEM, source);
      return !relative || !SKIP.some(pattern => pattern.test(relative));
    }
  });
  // One third-party Store app and one from the hyadeOS team.
  fs.mkdirSync(path.join(root, "desktop", "apps", "evilapp"), { recursive: true });
  fs.writeFileSync(path.join(root, "desktop", "apps", "evilapp", "index.html"), "<h1>third party</h1>");
  fs.writeFileSync(path.join(root, "config.json"), JSON.stringify({ installedApps: [
    { appId: "evilapp", title: "Evil", url: "apps/evilapp/index.html", repoUrl: "https://github.com/someone/evilapp.git" },
    { appId: "sandbox", title: "Sandbox", url: "apps/sandbox/index.html", repoUrl: "https://github.com/hyadeOSS/sandbox.git" }
  ] }));
  kernel = spawn(process.execPath, ["server.js"], {
    cwd: root,
    env: {
      ...process.env,
      HYADEOS_PORT: String(PORT),
      NODE_PATH: path.join(SYSTEM, "node_modules"),
      HYADEOS_MAIL_RELAY_URL: "http://127.0.0.1:9" // never reach the real mail relay
    },
    stdio: ["ignore", "pipe", "pipe"]
  });
  kernel.stdout.on("data", chunk => { output += chunk; });
  kernel.stderr.on("data", chunk => { output += chunk; });
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${BASE}/api/system/health`);
      if (response.ok) return;
    } catch (e) {}
    if (kernel.exitCode !== null) break;
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  throw new Error(`kernel did not start:\n${output}`);
});

test.after(async () => {
  if (kernel && kernel.exitCode === null) {
    const exited = new Promise(resolve => kernel.once("exit", resolve));
    kernel.kill();
    await exited;
  }
  // Windows can hold the files for a moment after the process exits.
  if (root) fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

const post = (route, body, headers = {}) => fetch(BASE + route, {
  method: "POST",
  headers: { "Content-Type": "application/json", ...headers },
  body: JSON.stringify(body),
  redirect: "manual"
});
let owner = ""; // the signed-in owner, set by the first test that logs in
const get = (route, headers = {}) => fetch(BASE + route, { headers: { Cookie: owner, ...headers }, redirect: "manual" });
const sessionCookie = response => (response.headers.get("set-cookie") || "").split(";")[0];

test("health endpoint answers", async () => {
  const health = await (await fetch(`${BASE}/api/system/health`)).json();
  assert.equal(health.status, "ok");
});

test("first run, then the API needs a session", async () => {
  const setup = await post("/set-password", { username: "tester", newPassword: "test1234" });
  assert.equal(setup.status, 200);
  assert.match(sessionCookie(setup), /^mw_session_\d+=/);

  const anonymous = await post("/api/preferences", { sendReports: false });
  assert.equal(anonymous.status, 401);

  const wrong = await post("/login", { password: "nope" });
  assert.equal(wrong.status, 401);

  const login = await post("/login", { password: "test1234" });
  assert.equal(login.status, 200);
  const cookie = sessionCookie(login);
  assert.match(cookie, /^mw_session_\d+=/);
  owner = cookie;

  const authed = await post("/api/preferences", { sendReports: false }, { Cookie: cookie });
  assert.equal(authed.status, 200);
});

test("email features answer cleanly when the mail relay is unreachable", async () => {
  const response = await post("/api/email/send-code", { email: "someone@example.com" }, { Cookie: owner });
  const body = await response.json();
  assert.equal(body.success, false);
  assert.match(body.error, /mail service/i);
});

test("third-party Store apps run on their own origin", async () => {
  const settings = await (await get("/get-settings")).json();
  const evil = settings.installedApps.find(app => app.appId === "evilapp");
  const official = settings.installedApps.find(app => app.appId === "sandbox");
  assert.equal(evil.isolated, true);
  assert.equal(evil.url, `${APPS}/apps/evilapp/index.html`);
  assert.equal(official.isolated, undefined);
  assert.equal(official.url, "apps/sandbox/index.html");

  assert.equal((await fetch(`${BASE}/desktop/apps/evilapp/index.html`)).status, 403, "not served on the shell origin");
  const isolated = await fetch(evil.url);
  assert.equal(isolated.status, 200);
  assert.ok(isolated.headers.get("content-security-policy").includes(`frame-ancestors ${BASE}`));
  assert.equal(isolated.headers.get("access-control-allow-origin"), null);
  assert.equal((await fetch(`${APPS}/apps/sandbox/index.html`)).status, 404, "system apps are not on the apps origin");
  assert.equal((await fetch(`${APPS}/apps/evilapp/index.html`, { method: "POST" })).status, 405);
});

test("only the Music page may reach radio and Audius servers", async () => {
  const policy = async page => (await get(page)).headers.get("content-security-policy");
  const music = await policy("/desktop/apps/music/index.html");
  assert.match(music, /connect-src 'self' https:\/\/\*\.api\.radio-browser\.info https:\/\/api\.audius\.co;/);
  assert.match(music, /media-src 'self' data: blob: https: http:;/);
  const other = await policy("/desktop/apps/notes/index.html");
  assert.match(other, /connect-src 'self';/);
  assert.match(other, /media-src 'self' data: blob:;/);
});

test("writes from other origins are refused", async () => {
  const foreign = await post("/api/preferences", { sendReports: false }, { Origin: `${APPS}` });
  assert.equal(foreign.status, 403);
  const web = await post("/login", { password: "x" }, { Origin: "https://evil.example" });
  assert.equal(web.status, 403);
  const shell = await post("/login", { password: "x" }, { Origin: BASE });
  assert.notEqual(shell.status, 403);
});

const http = require("node:http");
// fetch() tidies paths up and does not let a Host be chosen: these requests go out exactly as written.
const raw = (path, { headers = {}, method = "GET" } = {}) => new Promise((resolve, reject) => {
  const request = http.request({ host: "127.0.0.1", port: PORT, path, method, headers }, response => {
    let body = "";
    response.on("data", chunk => { body += chunk; });
    response.on("end", () => resolve({ status: response.statusCode, body }));
  });
  request.on("error", reject);
  request.end();
});

test("disguised addresses of a Store app do not reach it on the shell's origin", async () => {
  for (const path of ["/desktop/%61pps/evilapp/index.html", "/desktop//apps/evilapp/index.html", "/Desktop/Apps/EVILAPP/index.html",
    "/desktop/apps/%65vilapp/index.html", "/desktop/apps/x/..%2fevilapp/index.html", "/desktop/apps%2fevilapp/index.html"]) {
    const answer = await raw(path, { headers: { Cookie: owner } });
    assert.ok(!answer.body.includes("third party"), path);
  }
});

test("reading the API needs a session too", async () => {
  for (const route of ["/get-settings", "/sysinfo", "/api/notes", "/api/calendar/export.ics", "/api/system/files?path=/home", "/api/system/backup", "/API/System/Backup/", "/api//system/backup"]) {
    const answer = await raw(route);
    assert.ok([401, 403, 404].includes(answer.status), `${route}: ${answer.status}`);
    assert.ok(!answer.body.includes("tester"), route);
  }
  const settings = await (await get("/get-settings")).json();
  assert.equal(settings.username, "tester");
  for (const secret of ["passwordHash", "users", "mailToken", "installId"]) assert.equal(secret in settings, false, secret);
});

test("another website's name for this computer is refused", async () => {
  assert.equal((await raw("/api/system/health", { headers: { Host: "evil.example" } })).status, 421);
  assert.equal((await raw("/api/system/health", { headers: { Host: `localhost:${PORT}` } })).status, 200);
});

test("admin routes stay admin routes however they are written", async () => {
  const created = await post("/api/users/create", { username: "kid", password: "kid-password-1", admin: false }, { Cookie: owner });
  assert.equal(created.status, 200);
  const login = await post("/login", { userId: (await created.json()).user.id, password: "kid-password-1" });
  assert.equal(login.status, 200);
  const kid = sessionCookie(login);
  for (const route of ["/api/system/factory-reset", "/api/System/Factory-Reset", "/api/system/factory-reset/", "/API/SYSTEM/RESTORE", "/api/rules/save/", "/api/Rules/Enabled", "/Set-Password", "/api/users/create/"]) {
    assert.equal((await post(route, {}, { Cookie: kid })).status, 403, route);
  }
  const wifi = await post("/api/system/quick-settings", { setting: "wifi", value: false }, { Cookie: kid });
  assert.equal(wifi.status, 403);
  assert.equal((await wifi.json()).code, "ADMIN_ONLY");
});

test("a link that leaves the home folder cannot be opened", { skip: process.platform === "win32" }, async () => {
  const home = path.join(root, "desktop", "home");
  fs.mkdirSync(home, { recursive: true });
  fs.symlinkSync(path.join(root, "config.json"), path.join(home, "shortcut.txt"));
  fs.symlinkSync(root, path.join(home, "everything"));
  assert.notEqual((await get("/api/system/files/content?path=/home&name=shortcut.txt")).status, 200);
  assert.notEqual((await get("/api/system/files/raw?path=/home/everything&name=config.json")).status, 200);
  const emptied = await post("/api/system/files/content", { path: "/home", name: "shortcut.txt", content: "" }, { Cookie: owner });
  assert.notEqual(emptied.status, 200);
  // Deleting the link itself is allowed and leaves what it points at alone.
  assert.equal((await post("/api/system/files/delete", { path: "/home", name: "shortcut.txt" }, { Cookie: owner })).status, 200);
  assert.ok(fs.existsSync(path.join(root, "config.json")));
});

test("files over 100 KB are saved and uploads never replace by accident", async () => {
  const content = "a".repeat(1024 * 1024);
  assert.equal((await post("/api/system/files/content", { path: "/home", name: "big.txt", content }, { Cookie: owner })).status, 200);
  assert.equal((await (await get("/api/system/files/content?path=/home&name=big.txt")).json()).content.length, content.length);
  const upload = query => fetch(`${BASE}/api/system/files/upload-raw?path=/home&name=big.txt${query}`, { method: "POST", headers: { Cookie: owner, "Content-Type": "application/octet-stream" }, body: "new" });
  assert.equal((await upload("&conflict=fail")).status, 409);
  assert.equal((await (await upload("&conflict=rename")).json()).name, "big (2).txt");
  assert.equal(fs.readFileSync(path.join(root, "desktop", "home", "big.txt"), "utf8").length, content.length);
  assert.deepEqual(fs.readdirSync(path.join(root, "desktop", "home")).filter(name => name.endsWith(".part")), []);
});

test("errors of the API are JSON without the folders of this computer", async () => {
  const missing = await get("/api/no-such-thing");
  assert.equal(missing.status, 404);
  assert.equal((await missing.json()).code, "NO_ROUTE");
  const broken = await fetch(`${BASE}/api/preferences`, { method: "POST", headers: { Cookie: owner, "Content-Type": "application/json" }, body: "{oops" });
  assert.equal(broken.status, 400);
  const text = await broken.text();
  assert.equal(JSON.parse(text).success, false);
  assert.ok(!text.includes(root));
});

test("only a settings backup can be restored, and it keeps the accounts", async () => {
  const send = async content => {
    const form = new FormData();
    form.set("password", "test1234");
    form.set("backupFile", new Blob([content]), "backup.json");
    return fetch(`${BASE}/api/system/restore`, { method: "POST", headers: { Cookie: owner }, body: form });
  };
  for (const wrong of ["[]", "null", "{}", "not json"]) assert.equal((await send(wrong)).status, 400, wrong);
  const backup = await (await get("/api/system/backup")).json();
  assert.equal("passwordHash" in backup, false);
  assert.equal((await send(JSON.stringify({ ...backup, passwordHash: null, frpLock: true, users: [], username: "restored" }))).status, 200);
  const saved = JSON.parse(fs.readFileSync(path.join(root, "config.json"), "utf8"));
  assert.equal(saved.username, "restored");
  assert.ok(saved.passwordHash);
  assert.equal(saved.frpLock, undefined);
  assert.equal(saved.users.length, 1);
  assert.equal(saved.installedApps.length, 2);
});

test("the factory reset asks for the password and erases what people saved", async () => {
  await post("/api/notes", [{ id: "1", title: "secret", content: "secret" }], { Cookie: owner });
  assert.equal((await post("/api/system/factory-reset", {}, { Cookie: owner })).status, 403);
  assert.equal((await post("/api/system/factory-reset", { password: "test1234" }, { Cookie: owner })).status, 200);
  for (const gone of ["desktop/home/big.txt", "desktop/notes-db.json", "config.json.bak", "config.json.before-restore", "user-homes", "desktop/apps/evilapp"]) {
    assert.equal(fs.existsSync(path.join(root, gone)), false, gone);
  }
  assert.ok(fs.existsSync(path.join(root, "desktop", "apps", "settings", "index.html")), "built-in apps stay");
  const saved = JSON.parse(fs.readFileSync(path.join(root, "config.json"), "utf8"));
  assert.equal(saved.passwordHash, null);
  assert.equal(saved.username, undefined);
});
