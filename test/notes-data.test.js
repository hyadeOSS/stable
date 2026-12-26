// Notes: a list that could not be loaded is never replaced, and each account sees its own copy.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const page = fs.readFileSync(path.join(__dirname, "..", "desktop/apps/notes/index.html"), "utf8");
const source = page.slice(page.indexOf("let saveTimer = null;"), page.indexOf("/* ───────────────────────── Note list"));

// The page's own loading and saving code, with a fake server, storage and screen.
function open({ user, server, local = {} }) {
  const posts = [];
  const store = { ...local };
  const context = vm.createContext({
    console, setTimeout: () => 1, clearTimeout: () => {}, TypeError, JSON, Date,
    localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; }, removeItem: k => { delete store[k]; } },
    document: { addEventListener() {}, visibilityState: "visible" },
    addEventListener() {},
    hyadeOSUser: user, hyadeOSUserKey: key => (user.owner ? key : `${key}@${user.id}`),
    hyadeOSI18n: { t: (key, text) => text, kernel: (data, text) => text },
    $: () => ({}),
    sanitizeHtml: html => html, plainText: html => html, TRASH_DAYS: 30,
    fetch: async (url, options = {}) => {
      if (options.method === "POST") { posts.push(JSON.parse(options.body)); return { ok: true, status: 200 }; }
      if (server === null) throw new TypeError("offline");
      if (typeof server === "number") return { ok: false, status: server, json: async () => ({}) };
      return { ok: true, status: 200, json: async () => server };
    }
  });
  context.window = context;
  vm.runInContext(`let notes = [], notesLoaded = false, showTrash = false, currentId = null; const visibleNotes = () => notes;\n${source}
    this.api = { loadNotes, saveNow, scheduleSave, get notes() { return notes; }, set notes(v) { notes = v; }, get loaded() { return notesLoaded; } };`, context);
  return { api: context.api, posts, store };
}
const owner = { id: "owner", owner: true };
const anna = { id: "anna", owner: false };
const guest = { id: "guest", owner: false, guest: true };
const copy = text => JSON.stringify([{ id: "1", content: text }]);

test("a failed load never lets the saved notes be replaced", async () => {
  for (const server of [null, 500, 401]) {
    const { api, posts, store } = open({ user: owner, server, local: { multiNotes: copy("old copy") } });
    await api.loadNotes();
    assert.equal(api.loaded, false);
    assert.equal(api.notes[0].content, "old copy", "the copy can still be read");
    api.notes = [];
    api.scheduleSave();
    await api.saveNow();
    await api.saveNow({ keepalive: true });
    assert.equal(posts.length, 0);
    assert.equal(store.multiNotes, copy("old copy"));
  }
});

test("after a good load the notes are saved", async () => {
  const { api, posts } = open({ user: owner, server: [{ id: "1", content: "hello" }] });
  await api.loadNotes();
  await api.saveNow();
  assert.equal(posts[0][0].content, "hello");
});

test("other accounts never see the owner's copy", async () => {
  for (const user of [anna, guest]) for (const server of [[], null]) {
    const { api } = open({ user, server, local: { multiNotes: copy("private") } });
    await api.loadNotes();
    assert.equal(api.notes.length, 0);
  }
});

test("an empty account does not get its old copy back, and the guest leaves none", async () => {
  const a = open({ user: anna, server: [], local: { "multiNotes@anna": copy("deleted") } });
  await a.api.loadNotes();
  assert.equal(a.api.notes.length, 0);
  const g = open({ user: guest, server: [{ id: "1", content: "guest note" }] });
  await g.api.loadNotes();
  g.api.scheduleSave();
  assert.deepEqual(Object.keys(g.store), []);
});

test("the page loads the account before anything else uses it", () => {
  assert.ok(page.indexOf("/api/users/me.js") > 0 && page.indexOf("/api/users/me.js") < page.indexOf("multiNotes"));
});
