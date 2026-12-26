
const test = require("node:test");
const assert = require("node:assert/strict");
const { isThirdPartyApp } = require("../lib/app-trust.js");

test("acode-repo-is-trusted", () => {
  assert.equal(isThirdPartyApp({ repoUrl: "https://github.com/mariowOS/acode.git" }), false);
  assert.equal(isThirdPartyApp({ repoUrl: "https://github.com/mariowOS/acode" }), false);
  assert.equal(isThirdPartyApp({ repoUrl: "https://raw.githubusercontent.com/mariowOS/acode/refs/heads/main/icon.png" }), false);
});

test("other-repos-of-the-owner-are-not", () => {
  assert.equal(isThirdPartyApp({ repoUrl: "https://github.com/mariowOS/other.git" }), true);
  assert.equal(isThirdPartyApp({ repoUrl: "https://github.com/mariowOS/acode-evil.git" }), true);
});

test("trusted-owners-and-builtins", () => {
  assert.equal(isThirdPartyApp({ repoUrl: "https://github.com/hyadeOSS/x.git" }), false);
  assert.equal(isThirdPartyApp({ repoUrl: "https://github.com/mariowstech/y" }), false);
  assert.equal(isThirdPartyApp({}), false);
  assert.equal(isThirdPartyApp(null), false);
});

test("dot-segments-cannot-borrow-trust", () => {
  // Review I1: the real path of these is /attacker/evil.git.
  for (const url of [
    "https://github.com/mariowOS/acode/../../attacker/evil.git",
    "https://github.com/mariowOS/acode/%2e%2e/%2e%2e/attacker/evil.git",
    "https://github.com/hyadeOSS/x/../../attacker/evil.git",
    "https://github.com/mariowOS%2facode.git",
    "https://github.com/mariowOS\\acode.git"
  ]) assert.equal(isThirdPartyApp({ repoUrl: url }), true, url);
});

test("foreign-hosts-are-third-party", () => {
  assert.equal(isThirdPartyApp({ repoUrl: "https://evil.com/mariowOS/acode.git" }), true);
  assert.equal(isThirdPartyApp({ repoUrl: "https://github.com.evil.com/mariowOS/acode.git" }), true);
});

test("server.js uses lib/app-trust and keeps the ACode git network routes to admins", () => {
  const server = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "server.js"), "utf8");
  assert.match(server, /require\("\.\/lib\/app-trust"\)/);
  assert.doesNotMatch(server, /function isThirdPartyApp/, "one definition, in lib/app-trust.js");
  assert.match(server, /registerAcodeGitRoutes/);
  assert.match(server, /\\\/api\\\/acode\\\/git\\\/\(fetch\|pull\|push\)/);
});

test("the hyadeOS owners before and after the rename stay trusted", () => {
  for (const owner of ["hyadeoss", "hyadeOSS", "mariowstech"]) assert.equal(isThirdPartyApp({ repoUrl: `https://github.com/${owner}/x.git` }), false, owner);
  assert.equal(isThirdPartyApp({ repoUrl: "https://github.com/hyadeOS/x.git" }), true, "not the team's account");
});
