// The app people install is built with installer/package.json, a run from source with package.json: the same Electron.
const test = require("node:test");
const assert = require("node:assert/strict");

test("both package.json files name the same Electron", () => {
  const source = require("../package.json").devDependencies.electron.replace(/^[^\d]*/, "");
  assert.equal(source, require("../installer/package.json").devDependencies.electron);
});
