// Whether a path really stays inside a folder, symbolic links included. path.resolve() only tidies the text: a
// link inside the folder can still lead anywhere on the computer.
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { isInside } = require("./store-sources");

// `target` may not exist yet (a file about to be written): then its nearest existing folder is what counts.
// A link that leads nowhere is refused, because writing to it would create the file at its other end.
function realInside(root, target) {
  const base = path.resolve(root);
  let current = path.resolve(target);
  if (!isInside(base, current)) return false;
  let realBase;
  try { realBase = fs.realpathSync(base); } catch { return true; } // the folder is not there yet, so nothing is in it
  for (;;) {
    try { return isInside(realBase, fs.realpathSync(current)); }
    catch (error) {
      if (error.code !== "ENOENT" && error.code !== "ENOTDIR") return false;
      if (fs.lstatSync(current, { throwIfNoEntry: false })) return false;
    }
    current = path.dirname(current);
  }
}

module.exports = { realInside };
