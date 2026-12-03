"use strict";
// Replaces a folder with a freshly prepared one. On Windows a scanner, Explorer or the app
// itself can hold a file of the old folder for a moment, so removing/renaming fails with
// EPERM/EBUSY/EACCES. Retry briefly, then fall back to copying over the old folder.
const fs = require("fs");

const BUSY = new Set(["EPERM", "EBUSY", "EACCES", "ENOTEMPTY"]);
const sleep = ms => { const end = Date.now() + ms; while (Date.now() < end) { /* brief sync wait */ } };

function swapDir(stagePath, targetPath, { fileSystem = fs, attempts = 8, delayMs = 250, wait = sleep } = {}) {
  let lastError = null;
  for (let i = 0; i < attempts; i++) {
    try {
      fileSystem.rmSync(targetPath, { recursive: true, force: true });
      fileSystem.renameSync(stagePath, targetPath);
      return "rename";
    } catch (error) {
      lastError = error;
      if (!BUSY.has(error.code)) throw error;
      if (i < attempts - 1) wait(delayMs);
    }
  }
  try {
    fileSystem.cpSync(stagePath, targetPath, { recursive: true, force: true });
  } catch (copyError) {
    const error = new Error(`could not replace the app folder (${lastError.message}); close the app and try again`);
    error.code = lastError.code;
    throw error;
  }
  try { fileSystem.rmSync(stagePath, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch (e) { /* leftover stage is harmless */ }
  return "copy";
}

module.exports = { swapDir };
