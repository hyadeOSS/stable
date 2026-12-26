// config.json, written so that a power cut or a crash in the middle of a save can never leave half a file.
//
//  - writeFileAtomic: the new text goes to a temporary file in the same folder, is flushed to the disk, and
//    only then replaces the old file in one step (rename). A reader sees the old file or the new one.
//  - Before it replaces config.json, the file that was there is kept as config.json.bak.
//  - readConfigFile: if config.json cannot be read (cut in the middle by an older version, bad edit), the last
//    good copy (.bak) is used instead of stopping the whole system from starting; the broken file is kept
//    next to it as config.json.broken so nothing is lost.
"use strict";

const fs = require("node:fs");
const path = require("node:path");

function writeFileAtomic(file, text, { mode = 0o600 } = {}) {
  const temporary = `${file}.${process.pid}.tmp`;
  let fd = null;
  try {
    fs.rmSync(temporary, { force: true });
    fd = fs.openSync(temporary, "wx", mode); // a new file of ours, never one (or a link) that somebody left there
    fs.writeFileSync(fd, text); // (writeSync may write only a part on a full disk, without an error)
    try { fs.fsyncSync(fd); } catch (_) { /* a file system without fsync: the rename still keeps the file whole */ }
    fs.closeSync(fd);
    fd = null;
    fs.renameSync(temporary, file);
  } catch (error) {
    if (fd !== null) { try { fs.closeSync(fd); } catch (_) { /* already closed */ } }
    try { fs.rmSync(temporary, { force: true }); } catch (_) { /* nothing to remove */ }
    throw error;
  }
}

function parseObject(text) {
  const value = JSON.parse(text);
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("config is not an object");
  return value;
}

// -> { data, from: "file" | "backup" | "none" }. Never throws: a system that cannot read its settings starts with
// the defaults rather than not at all (the caller merges `data` over its defaults).
function readConfigFile(file, { log = () => {} } = {}) {
  const backup = file + ".bak";
  if (!fs.existsSync(file) && !fs.existsSync(backup)) return { data: {}, from: "none" };
  try {
    return { data: parseObject(fs.readFileSync(file, "utf8")), from: "file" };
  } catch (error) {
    log(`config: ${path.basename(file)} cannot be read (${error.message})`);
  }
  try { fs.copyFileSync(file, file + ".broken"); } catch (_) { /* keep going */ }
  try {
    const data = parseObject(fs.readFileSync(backup, "utf8"));
    log(`config: using ${path.basename(backup)} instead; the broken file was kept as ${path.basename(file)}.broken`);
    return { data, from: "backup" };
  } catch (_) {
    log("config: no usable backup either; starting with the defaults");
    return { data: {}, from: "none" };
  }
}

function saveConfigFile(file, config) {
  const text = JSON.stringify(config, null, 2);
  // Keep the last good file before replacing it (only when it is readable: never overwrite a good backup with junk).
  try {
    const current = fs.readFileSync(file, "utf8");
    parseObject(current);
    writeFileAtomic(file + ".bak", current);
  } catch (_) { /* no file yet, or it was already broken: no backup to make */ }
  writeFileAtomic(file, text);
}

module.exports = { writeFileAtomic, readConfigFile, saveConfigFile };
