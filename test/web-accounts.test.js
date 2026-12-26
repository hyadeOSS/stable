// Websites in hyadeOS: one session per account, and no permission without a yes (lib/web-accounts.js).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const web = require("../lib/web-accounts");

const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), "hyadeos-web-test-"));

test("the owner keeps the session used so far, everyone else has their own, the guest's is never on disk", () => {
  assert.equal(web.partitionFor("owner"), "persist:hyadeoss-browser");
  assert.equal(web.partitionFor("u0a1b2c"), "persist:hyadeoss-browser-u0a1b2c");
  assert.equal(web.partitionFor("guest"), "hyadeoss-browser-guest");
  for (const bad of [null, undefined, "", "../x", "u1/..", "U1", { id: "owner" }]) assert.equal(web.cleanAccount(bad), null);
});

test("a page opens only in the session of the account that is signed in", () => {
  const owner = web.partitionFor("owner"), mine = web.partitionFor("u1"), url = "https://example.org/";
  assert.ok(web.viewAllowed(owner, url, "owner"));
  assert.ok(web.viewAllowed("", url, "owner"), "Messaging keeps the desktop's own session for the owner");
  assert.ok(web.viewAllowed(mine, url, "u1"));
  for (const [partition, account] of [[owner, "u1"], [owner, "guest"], [mine, "owner"], ["", "u1"], ["", "guest"], ["persist:other", "owner"], [owner, null], ["", null]]) {
    assert.equal(web.viewAllowed(partition, url, account), false, `${partition || "(none)"} as ${account}`);
  }
  assert.ok(web.viewAllowed("", "about:blank", null), "the empty Messaging view in the page itself");
  assert.equal(web.pageAllowed(url, "guest"), false, "and that view cannot be sent to a website afterwards");
  assert.equal(web.pageAllowed(url, null), false);
  assert.ok(web.pageAllowed("about:blank", "guest"));
  assert.ok(web.pageAllowed(url, "owner"));
});

test("the accounts with web data are read from the folder names", () => {
  assert.deepEqual(web.accountsFromFolders(["hyadeoss-browser", "hyadeoss-browser-u1a", "something-else", "hyadeoss-browser-../x"]), ["owner", "u1a"]);
});

function gateFor({ answerable = true, limitMs } = {}) {
  const asked = [], dir = tempDir(), file = path.join(dir, "site-permissions.json");
  const store = web.createPermissionStore(file);
  const gate = web.createPermissionGate({ store, limitMs, ask: question => { asked.push(question); return answerable; } });
  const request = (view, permission, details = {}) => {
    const result = { value: undefined };
    gate.request(view, permission, { requestingUrl: "https://site.example/page", ...details }, allow => { result.value = allow; });
    return result;
  };
  return { asked, file, store, gate, request, done: () => fs.rmSync(dir, { recursive: true, force: true }) };
}
const tab = { id: 7, account: "owner", trusted: false };
const camera = { mediaTypes: ["video", "audio"] };

test("a website gets nothing by itself: camera and the like are asked, unknown things are refused, fullscreen is free", () => {
  const { asked, gate, request, done } = gateFor();
  try {
    assert.equal(request(tab, "fullscreen").value, true);
    for (const refused of ["midi", "hid", "usb", "display-capture", "idle-detection", "unknown", "something-new"]) assert.equal(request(tab, refused).value, false, refused);
    assert.equal(request(tab, "media", { mediaTypes: [] }).value, false, "a request that does not say what it wants");
    assert.equal(asked.length, 0);
    const pending = request(tab, "media", camera), again = request(tab, "media", camera);
    assert.equal(pending.value, undefined, "waits for the person");
    assert.deepEqual(asked, [{ id: 1, origin: "https://site.example", permission: "camera-microphone" }], "the same question is asked once");
    assert.equal(gate.check(tab, "media", "https://site.example", { mediaType: "video" }), false);
    assert.ok(gate.answer(1, true, false));
    assert.equal(pending.value, true);
    assert.equal(again.value, true);
    assert.equal(gate.answer(1, false, false), false, "a question is answered once");
  } finally { done(); }
});

test("an answer that is not remembered ends with the page; a remembered one is for that account and site only", () => {
  const { gate, request, file, asked, done } = gateFor();
  try {
    request(tab, "notifications"); gate.answer(1, false, false);
    assert.equal(request(tab, "notifications").value, false, "a page cannot keep asking");
    gate.leave(tab.id);
    const later = request(tab, "notifications");
    assert.equal(later.value, undefined);
    gate.answer(2, true, true);
    gate.leave(tab.id);
    assert.equal(request(tab, "notifications").value, true);
    assert.equal(request({ ...tab, account: "u1" }, "notifications").value, undefined, "another account is asked");
    assert.equal(request(tab, "notifications", { requestingUrl: "https://other.example/" }).value, undefined, "another site is asked");
    assert.equal(web.createPermissionStore(file).get("owner", "https://site.example", "notifications"), true, "kept on disk");
    assert.equal(asked.length, 4);
    gate.refuseAll();
  } finally { done(); }
});

test("starting another program is asked every time, and names what", () => {
  const { gate, request, asked, done } = gateFor();
  try {
    request(tab, "openExternal", { externalURL: "mailto:a@b.example" });
    assert.equal(asked[0].target, "mailto");
    gate.answer(1, true, true);
    assert.equal(request(tab, "openExternal", { externalURL: "ms-settings:x" }).value, undefined);
    gate.refuseAll();
  } finally { done(); }
});

test("nobody to ask, no answer in time, or a tab that is closed: refused", async () => {
  const silent = gateFor({ answerable: false }), slow = gateFor({ limitMs: 20 });
  try {
    assert.equal(silent.request(tab, "geolocation").value, false);
    const late = slow.request(tab, "geolocation");
    await new Promise(resolve => setTimeout(resolve, 60));
    assert.equal(late.value, false);
    const closed = slow.request(tab, "clipboard-read");
    slow.gate.leave(tab.id);
    assert.equal(closed.value, false);
    assert.equal(slow.request({ ...tab, account: null }, "geolocation").value, false, "no account signed in");
    assert.equal(slow.request(tab, "geolocation", { requestingUrl: "file:///x" }).value, false);
    assert.equal(slow.request({ ...tab, trusted: true }, "media", camera).value, true, "the desktop's own apps");
  } finally { silent.done(); slow.done(); }
});

test("the guest's answers are never written to disk", () => {
  const { store, file, done } = gateFor();
  try {
    store.set("guest", "https://site.example", "camera", true);
    store.set("owner", "https://site.example", "camera", false);
    assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), { owner: { "https://site.example": { camera: false } } });
    store.clear();
    assert.equal(store.get("owner", "https://site.example", "camera"), undefined);
    assert.equal(fs.existsSync(file), false);
  } finally { done(); }
});

test("a downloaded ZIP is unpacked inside its folder, or not at all", () => {
  const { unpackZip } = require("../lib/unpack-zip");
  const { createZip } = require("../lib/zip");
  const dir = tempDir(), target = path.join(dir, "extension");
  try {
    assert.equal(unpackZip(createZip([{ name: "manifest.json", data: "{}" }, { name: "js/a.js", data: "1" }]), target), 2);
    assert.equal(fs.readFileSync(path.join(target, "js", "a.js"), "utf8"), "1");
    for (const name of ["../out.txt", "a/../../out.txt", "/out.txt", "..\\out.txt", "C:/out.txt", "a.txt:b"]) {
      assert.throws(() => unpackZip(createZip([{ name: "ok.txt", data: "1" }, { name, data: "x" }]), path.join(dir, "bad")), /Unsafe name/, name);
    }
    assert.deepEqual(fs.readdirSync(dir), ["extension"], "nothing else was written");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
