const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { MESSAGES, codeFor } = require("../lib/kernel-messages");

test("a message gets its code, with the parts that change", () => {
  assert.deepEqual(codeFor("Access denied"), { code: "ACCESS_DENIED" });
  assert.deepEqual(codeFor("Port 4000 is already used by hyadeOS or another sandbox."), { code: "PORT_USED", params: { port: "4000" } });
  assert.equal(codeFor("Something nobody listed"), null);
});

test("every listed message is still one the kernel writes", () => {
  const read = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
  const sources = ["server.js", "lib/users.js", "lib/quick-settings.js", "lib/store-sdk-routes.js"].map(read).join("\n");
  for (const [code, text] of Object.entries(MESSAGES)) {
    const start = text.split("{")[0];
    if (start.length > 8) assert.ok(sources.includes(start) || sources.includes(start.replace(/"/g, '\\"')), `${code}: ${text}`);
  }
});
