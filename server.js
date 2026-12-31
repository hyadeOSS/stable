// hyadeOS builder note: This file is part of the runtime that powers the OS. It defines how the desktop, login flow, or app behavior is built for contributors.

// hyadeOS Backend (kernel/server.js) - (C) 2026 mariowstech and the hyadeOS team 
// Licensed under the Apache License, Version 2.0; you can use this file if you give credits to the original creators and you may not use this file except in compliance with the License. 
// Obtain a copy of the License at http://www.apache.org/licenses/LICENSE-2.0. 

const { envVar, envPair } = require("./lib/env");
const { LEGACY_TWM_FILE, isListedDesktop } = require("./lib/legacy-names");
const { readConfigFile, saveConfigFile, writeFileAtomic } = require("./lib/config-store");
const { validateQuickSetting, parseVolume } = require("./lib/quick-settings");
const { wiredInterfaces } = require("./lib/network/interfaces");
const { createBluetoothState, saysConnected } = require("./lib/bluetooth-state");
const bluetoothState = createBluetoothState({ platform: process.platform });
const express = require("express");
const bodyParser = require("body-parser");
const bcrypt = require("bcrypt");
const fs = require("fs");
const path = require("path");
const { pipeline } = require("stream/promises");
const os = require("os");
const crypto = require("crypto");
const multer = require("multer");
const cron = require('node-cron');
const childProcess = require('child_process');
// Never flash a console window on Windows for helper commands (netsh, git, powershell...).
const exec = (command, options, callback) => {
  if (typeof options === 'function') { callback = options; options = {}; }
  return childProcess.exec(command, { windowsHide: true, ...(options || {}) }, callback);
};
const spawn = (command, args, options) => {
  if (!Array.isArray(args)) { options = args; args = []; }
  return childProcess.spawn(command, args, { windowsHide: true, ...(options || {}) });
};

// shutdown, rfkill and others live in the "sbin" folders, which many systems leave out of a normal user's PATH.
if (process.platform !== "win32") {
  const known = (process.env.PATH || "").split(":").filter(Boolean);
  process.env.PATH = [...known, ...["/usr/local/sbin", "/usr/sbin", "/sbin"].filter(dir => !known.includes(dir))].join(":");
}

// Load local overrides (e.g. HYADEOS_MAIL_RELAY_URL) from system/.env without overriding real env vars.
(function loadEnvFile() {
  const envPath = path.join(__dirname, ".env");
  if (!fs.existsSync(envPath)) return;
  fs.readFileSync(envPath, "utf8").split(/\r?\n/).forEach(line => {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!match || process.env[match[1]] !== undefined) return;
    process.env[match[1]] = match[2].replace(/^(["'])(.*)\1$/, "$2");
  });
})();

// This is the brain of hyadeOS when it is running in development mode.
// The backend owns the config file, login flow, desktop routes, and the app store.
// If you are building on top of the OS, this is the file to understand first.
const app = express();
// For every file sent by its full path: hyadeOS may live in a folder whose name starts with a dot (~/.local/...),
// which Express would otherwise answer with "not found".
// A new object each time: Express writes its own settings into it.
const anyFolder = () => ({ dotfiles: "allow" });

// Only this computer's own names (localhost, an address, or a name listed in HYADEOS_ALLOWED_HOSTS) reach the
// kernel: first of all checks, on both ports. See lib/request-guard.js.
const { routeOf, isAllowedHost, readNeedsSession, desktopFileProblem, isForeignFetch } = require("./lib/request-guard");
const ALLOWED_HOSTS = [envVar("BIND_HOST"), ...String(envVar("ALLOWED_HOSTS") || "").split(/[\s,]+/)].filter(Boolean);
const checkHost = (req, res, next) => isAllowedHost(req.headers.host, ALLOWED_HOSTS) ? next() : res.status(421).send("hyadeOS does not answer to this address.");
app.use(checkHost);
app.use(require("./lib/kernel-messages").codedErrors);

// SECURITY (D-01): defence-in-depth Content-Security-Policy + hardening headers.
// The desktop and every app are served from this origin and loaded as same-origin
// iframes, so one policy set here covers them all. This is LAYER 1: it does NOT yet
// forbid inline scripts/handlers ('unsafe-inline' stays, because the whole UI is
// built on inline code — removing it is a separate, larger refactor together with
// sanitising the innerHTML sinks). What it DOES buy right now:
//   - connect-src 'self'  -> a successful XSS cannot exfiltrate data to a remote
//                            server or beacon out; every app already talks only to
//                            same-origin /api/* routes (the backend proxies outward).
//   - script-src pinned   -> no stage-2 payload can be pulled from an attacker CDN;
//                            only self + the CDN the OS genuinely uses are allowed.
//   - object-src 'none', base-uri 'self', frame-ancestors 'self' -> kill <object>/
//                            <embed>, <base> hijacking and clickjacking/re-framing.
// The in-OS browser runs in a <webview> (its own browsing context), so external
// sites it visits are unaffected by this header.
//
// Third-party Store apps are the exception: they are served from a SEPARATE origin
// (APPS_ORIGIN, see "THIRD-PARTY APP ISOLATION" below) so they cannot reach this one.
const APPS_HOST = envVar("BIND_HOST") || "127.0.0.1";
const APPS_PORT = Number(envVar("APPS_PORT") || Number(envVar("PORT") || 3000) + 1);
const APPS_ORIGIN = `http://${APPS_HOST}:${APPS_PORT}`;
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  // 'unsafe-eval' is required by the Monaco editor (ACode); 'unsafe-inline' by the
  // OS's inline handlers/scripts. cdnjs serves Monaco + JSZip.
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://cdnjs.cloudflare.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdnjs.cloudflare.com",
  "font-src 'self' data: https://fonts.gstatic.com https://cdnjs.cloudflare.com",
  "img-src 'self' data: blob: https:",
  "media-src 'self' data: blob:",
  "connect-src 'self'",
  // External iframes the shell embeds (homepage, chat widgets) are https only; the
  // browser app itself uses a <webview>, not an iframe, so it is not constrained here.
  `frame-src 'self' https: ${APPS_ORIGIN}`,
  // Monaco (ACode) spins up its language worker from a data: URL. 'blob:' covers the
  // common pattern; 'data:' is needed for this Monaco build. (Hosting Monaco from the
  // bundled local copy in desktop/assets/vendor/monaco would let this drop to 'self'.)
  "worker-src 'self' blob: data:",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'self'"
].join("; ");
// The Sandbox app's whole job is showing another hyadeOS in an iframe: local guests on
// their own 127.0.0.1 port, or a remote PC over plain http. Only that page gets http: frames.
const SANDBOX_APP_CSP = CONTENT_SECURITY_POLICY.replace(/frame-src [^;]*/, `frame-src 'self' https: http: ${APPS_ORIGIN}`);
// When this kernel is itself a guest inside a host's Sandbox app, the host has to be
// allowed to frame it (the host passes its own origins in HYADEOS_SANDBOX_PARENT).
const SANDBOX_PARENT = String(envVar("SANDBOX_PARENT") || "")
  .split(/\s+/).filter(origin => /^https?:\/\/[\w.-]+(:\d+)?$/.test(origin)).join(" ");
const BASE_CSP = SANDBOX_PARENT
  ? CONTENT_SECURITY_POLICY.replace("frame-ancestors 'self'", `frame-ancestors 'self' ${SANDBOX_PARENT}`)
  : CONTENT_SECURITY_POLICY;
// The Music app plays internet radio and Audius: only that page may reach the two directories and play audio from
// other sites (stations each have their own server, some of them plain http).
const MUSIC_APP_CSP = BASE_CSP
  .replace("media-src 'self' data: blob:", "media-src 'self' data: blob: https: http:")
  .replace("connect-src 'self'", "connect-src 'self' https://*.api.radio-browser.info https://api.audius.co");
app.use((req, res, next) => {
  const isSandboxApp = req.path === "/desktop/apps/sandbox/" || req.path === "/desktop/apps/sandbox/index.html";
  const isMusicApp = req.path === "/desktop/apps/music/" || req.path === "/desktop/apps/music/index.html";
  const csp = isSandboxApp ? SANDBOX_APP_CSP : isMusicApp ? MUSIC_APP_CSP : BASE_CSP;
  res.setHeader("Content-Security-Policy", require("./lib/web-proxy").isProxyPath(req.path) ? require("./lib/web-proxy").proxyCsp(csp) : csp);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  // X-Frame-Options can't name another origin; frame-ancestors above does the job for guests.
  if (!SANDBOX_PARENT) res.setHeader("X-Frame-Options", "SAMEORIGIN");
  next();
});

const PORT = Number(envVar("PORT") || 3000);
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
  throw new Error('HYADEOS_PORT must be a valid TCP port');
}
const currentOS = process.platform;
// FreeBSD has its own small set of system calls; Linux, Windows and macOS keep the code below.
const freebsdSystem = currentOS === "freebsd" ? require("./lib/system/freebsd").createFreebsdSystem() : null;
// Everything that touches the Wi-Fi radio goes through one queue (lib/network), with one driver per system.
const networkManager = require("./lib/network/manager").createNetworkManager({
  driver: require("./lib/network/drivers").createDriverFor(currentOS, { freebsdSystem }),
  log: message => console.error(message),
});
const SERVER_EXIT_CODES = Object.freeze({ SHUTDOWN: 20, UPDATE_RESTART: 21, KERNEL_REBOOT: 22, INSTALL_UPDATE: 23 });
const BACKEND_INSTANCE_ID = envVar("BACKEND_INSTANCE_ID") || null;
let httpServer = null;
let serverExitStarted = false;
const SOTA_VERSION_URL = envVar("SOTA_VERSION_URL") ||
  "https://api.github.com/repos/hyadeOSS/SOTA/contents/version.json?ref=main";
const SOTA_COMPONENTS = new Set([
  "calculator", "explorer", "feedback", "help", "music", "notes", "settings",
  "store", "terminal", "desktop"
]);

// Pure version & URL-validation helpers live in ./lib/validation.js so they can be
// unit-tested without booting the server (see system/test/validation.test.js).
// Semantics unchanged:
//  - isNewerVersion: the updater only ever offers a strictly NEWER build (no silent
//    downgrade); unparseable versions fall back to "different means newer".
//  - isAllowedRepoUrl (SECURITY A-07 adjacent): store apps clone/pull/update ONLY from
//    https github.com / raw.githubusercontent.com repo URLs — never a local path, a
//    non-https transport, or an "ext::"/option-injection URL.
const {
  parseVersion,
  comparePrerelease,
  compareVersions,
  isNewerVersion,
  updateOffer,
  rolloutBucket,
  getRawGithubUrl,
  isAllowedRepoUrl,
  normalizeRepoUrl,
  getRepoRawUrls
} = require("./lib/validation");

// A random id for this install, kept in config.json. Only used to place the install in a
// staged rollout (see updateOffer); it never leaves the computer.
function getInstallId() {
  if (typeof config.installId !== "string" || !/^[0-9a-f]{32}$/.test(config.installId)) {
    config.installId = crypto.randomBytes(16).toString("hex");
    saveConfig();
  }
  return config.installId;
}

const { createRollbackPoint, readRollbackPoint, removeEmptyParents, SYSTEM_FILES_NAME } = require("./lib/rollback");
const { createMailClient } = require("./lib/mail");
const { createSessions, createPasswordGuard, passwordProblem } = require("./lib/session");
const { createUsers, OWNER_ID, withinHours } = require("./lib/users");
const { createZip, readZip } = require("./lib/zip");
const { swapDir } = require("./lib/swap-dir");
const { realInside } = require("./lib/safe-path");
const { releaseZipUrl, downloadReleaseZip, stageReleaseZip } = require("./lib/release-zip");

function readStagedVersion(stagePath) {
  try { return JSON.parse(fs.readFileSync(path.join(stagePath, "version.json"), "utf8")).version || null; }
  catch (e) { return null; }
}

// Read a repo's declared version from its version.json (the app author's own file).
async function fetchRepoVersion(repoUrl) {
  for (const url of getRepoRawUrls(repoUrl, "version.json")) {
    try {
      const r = await fetch(url);
      if (!r.ok) continue;
      const data = JSON.parse(await r.text());
      if (data && typeof data.version === "string") return data.version;
    } catch (e) { /* try next branch */ }
  }
  return null;
}

// Read the version.json an installed app shipped with (local copy).
function readInstalledAppVersion(appId) {
  try {
    const p = path.join(__dirname, "desktop", "apps", appId, "version.json");
    const data = JSON.parse(fs.readFileSync(p, "utf8"));
    return (data && typeof data.version === "string") ? data.version : null;
  } catch (e) { return null; }
}

// --- UPDATE AUTHENTICITY (A-07) ---
// The system updater clones the official repo over HTTPS. That protects the download in
// transit but not against a compromised source: whoever controls the repository controls
// both the code and any plain hash list. Real authenticity needs a signature checked
// against a key that ships with the device.
//
// Opt-in by presence of update-pubkey.pem (created by tools/release-keys.js). When it is
// present, the updater REFUSES any release whose release-manifest.json is not signed by
// the matching private key or whose files do not match it (lib/update-checks.js).
// When it is absent, updates proceed unsigned and a warning is logged.
const updatePubKeyFile = path.join(__dirname, "update-pubkey.pem");
function getUpdatePublicKey() {
  try { return fs.readFileSync(updatePubKeyFile, "utf8"); } catch (e) { return null; }
}

// --- FILESYSTEM INTEGRITY / VERIFIED BOOT (tamper detection) ---
// The recovery screen offers "verify filesystem integrity". This backs it with a real
// check: a signed manifest (system/integrity-manifest.json, map of path -> sha256)
// records the hashes of the files that make up a stock build. We re-hash those files
// and report any that were modified, replaced or removed. This is the hyadeOS analog
// of Android verified boot: if a locked system (flashing NOT unlocked) has been
// tampered with, the UI should refuse and prompt the user to reflash clean stock.
//
// Opt-in by presence of the manifest; its own signature is verified against
// update-pubkey.pem so a tamperer cannot simply rewrite the manifest to match.
const integrityManifestFile = path.join(__dirname, "integrity-manifest.json");
function sha256File(absPath) {
  return crypto.createHash("sha256").update(fs.readFileSync(absPath)).digest("hex");
}

function verifyFilesystemIntegrity() {
  let raw;
  try { raw = fs.readFileSync(integrityManifestFile); }
  catch (e) { return { available: false, reason: "No integrity manifest on this build." }; }

  // The manifest must itself be authentic, or tamper detection is pointless.
  const pubKey = getUpdatePublicKey();
  let signatureVerified = false;
  if (pubKey) {
    try {
      const sig = Buffer.from(fs.readFileSync(integrityManifestFile + ".sig", "utf8").trim(), "base64");
      signatureVerified = crypto.verify(null, raw, pubKey, sig);
    } catch (e) { signatureVerified = false; }
    if (!signatureVerified) {
      return { available: true, signed: true, signatureVerified: false, tampered: true,
        reason: "The integrity manifest itself is missing a valid signature.", modified: [], missing: [] };
    }
  }

  let manifest;
  try { manifest = JSON.parse(raw.toString()); } catch (e) { return { available: false, reason: "Manifest is not valid JSON." }; }
  const files = (manifest && manifest.files) || {};
  const modified = [], missing = [];
  for (const [rel, expected] of Object.entries(files)) {
    // Keep the manifest inside the install tree; never let it point elsewhere.
    const abs = path.resolve(__dirname, rel);
    if (abs !== __dirname && !abs.startsWith(__dirname + path.sep)) { modified.push(rel); continue; }
    try {
      if (sha256File(abs) !== expected) modified.push(rel);
    } catch (e) { missing.push(rel); }
  }
  const tampered = modified.length > 0 || missing.length > 0;
  return {
    available: true,
    signed: !!pubKey,
    signatureVerified: pubKey ? signatureVerified : undefined,
    tampered,
    modified,
    missing,
    // Verified-boot behaviour: a tampered, still-locked system should be sent to recovery.
    locked: !config.allowFlashing,
    recommendReflash: tampered && !config.allowFlashing
  };
}

function exitAfterServerClose(exitCode) {
  if (serverExitStarted) return;
  serverExitStarted = true;

  if (!httpServer) {
    process.exit(exitCode);
    return;
  }

  const forceExitTimer = setTimeout(() => process.exit(exitCode), 1500);
  httpServer.close(() => {
    clearTimeout(forceExitTimer);
    process.exit(exitCode);
  });
  setTimeout(() => httpServer.closeAllConnections(), 250);
}

function hasValidShutdownToken(req) {
  const expected = envVar("SHUTDOWN_TOKEN");
  if (!expected) return false;

  const supplied = req.get('authorization') || '';
  const expectedBuffer = Buffer.from(`Bearer ${expected}`);
  const suppliedBuffer = Buffer.from(supplied);
  return suppliedBuffer.length === expectedBuffer.length &&
    crypto.timingSafeEqual(suppliedBuffer, expectedBuffer);
}

function getRawGithubEulaUrls(repoUrl) {
  if (!repoUrl) return [];
  const cleanUrl = repoUrl.replace(/\.git$/, '');
  const match = cleanUrl.match(/github\.com\/([^/]+\/[^/]+)/);
  if (!match) return [];
  const files = ['EULA.txt', 'LICENSE', 'LICENSE.txt', 'EULA', 'eula.txt', 'license.txt'];
  const branches = ['main', 'master'];
  let urls = [];
  for (let b of branches) {
    for (let f of files) {
      urls.push(`https://raw.githubusercontent.com/${match[1]}/${b}/${f}`);
    }
  }
  return urls;
}

// --- CONFIGURATION & MAILER ---
// This config object is the OS state file in a nutshell.
// It stores the current user, password hash, quick controls, and a few recovery flags.
// Everything that needs to survive a restart is written back into config.json here.
// Whatever a saved, restored or erased configuration lacks: every route can count on these being there.
function withDefaults(saved) {
  const next = { passwordHash: null, ...saved };
  if (!next.updateChannel) next.updateChannel = "stable";
  for (const list of ["users", "rules", "calendarEvents"]) if (!Array.isArray(next[list])) next[list] = [];
  if (typeof next.rulesEnabled !== "boolean") next.rulesEnabled = true;
  if (!next.storeSources || typeof next.storeSources !== "object") next.storeSources = { insiders: false };
  next.quickSettings = {
    wifi: true, bluetooth: true, dnd: false, powerMode: "Balanced",
    connectedWifi: "Wi-Fi", connectedBt: "Bluetooth", volume: 50, isEthernet: false,
    ...(next.quickSettings && typeof next.quickSettings === "object" ? next.quickSettings : {})
  };
  return next;
}

const configFile = path.join(__dirname, "config.json");
// lib/config-store.js: a config.json that cannot be read falls back to the last good copy instead of stopping the start.
let config = withDefaults(readConfigFile(configFile, { log: message => console.error(message) }).data);

// Emails go through the hyadeOS mail relay (lib/mail.js): no mail password on the device.
const mail = createMailClient({
  relayUrl: envVar("MAIL_RELAY_URL") || "https://mariowos-mail.mariowos.workers.dev",
  errorLogFile: path.join(__dirname, "mail-error.log")
});

// The one place config.json is written (atomically, with a backup of the last good file): see lib/config-store.js.
function saveConfig() {
  saveConfigFile(configFile, config);
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
function isValidEmail(email) {
  return typeof email === "string" && email.length <= 254 && EMAIL_RE.test(email.trim());
}

// One-time codes are generated, stored and checked by the mail relay.
const sendCodeEmail = (purpose, email) => mail.sendCode(purpose, email, config.username);
const checkCode = (purpose, email, code) => mail.checkCode(purpose, email, code);

// --- SESSION AUTHENTICATION (A-02) --- see lib/session.js
// SHA-256 of session keys that were once published in the GitHub repositories. Anyone
// could sign a session with them, so a device still using one gets a fresh key (its
// user simply logs in again).
const LEAKED_SESSION_KEY_HASHES = new Set([
  "2feed71c3d843835e71c2a9963de5c671cd0ed0ab4da984466210bf7e2f0b9b2",
  "ca0c8e0db7b314351b619d8a0dabda50328f7f6f63ff56769fbe751dc770816a"
]);
const { issueSession, clearSession, endSession, renewSession, hasValidSession, readSession, signAppToken, verifyAppToken } = createSessions({
  keyFile: path.join(__dirname, "session.key"),
  leakedKeyHashes: LEAKED_SESSION_KEY_HASHES,
  // Kernels on other ports (Sandbox guests) share this host's cookies: each one gets its own name.
  cookieName: PORT === 3000 ? "mw_session" : `mw_session_${PORT}`,
  fingerprintOf: uid => users.find(uid || OWNER_ID)?.passwordHash,
  secureCookie: envVar("SECURE_COOKIE") === "1"
});
const { comparePassword, lockSeconds: passwordLockSeconds } = createPasswordGuard((candidate, hash) => bcrypt.compare(candidate, hash));
const users = createUsers({ baseDir: __dirname, getConfig: () => config, saveConfig });

const lockedAnswer = seconds => ({ success: false, code: "PASSWORD_LOCKED", params: { seconds }, error: `Too many wrong password attempts. Try again in ${seconds} seconds.` });
// Checks an account's password for a route. Answers the request itself (and returns false) when it is not right.
// Without a password there is nothing to confirm: a fresh install goes on.
async function confirmPassword(res, candidate, account = users.find(OWNER_ID)) {
  if (!account.passwordHash) return true;
  if (typeof candidate !== "string" || !candidate) {
    res.status(403).json({ success: false, code: "PASSWORD_REQUIRED", error: "Enter the account password to confirm." });
    return false;
  }
  if (passwordLockSeconds(account.id) === 0) {
    if (await comparePassword(candidate, account.passwordHash, account.id)) return true;
    if (passwordLockSeconds(account.id) === 0) {
      res.status(403).json({ success: false, code: "WRONG_PASSWORD", error: "Incorrect password." });
      return false;
    }
  }
  res.status(429).json(lockedAnswer(passwordLockSeconds(account.id)));
  return false;
}

// Standard (non-admin) accounts: whatever installs software, runs commands or changes the
// system for everyone belongs to administrators. Enforced here, whatever the UI shows.
const ADMIN_ONLY_ROUTES = [
  /^\/api\/store\/(install|uninstall|do-upgrade|publish|eula|auto-update|app-permissions|sideload|sources)\b/,
  /^\/api\/acode\/git\/(fetch|pull|push)\b/, // they use this computer's git credentials
  /^\/api\/remote\/exec\b/, /^\/api\/sandbox\//, /^\/api\/recovery\//, /^\/api\/terminal\//,
  /^\/api\/system\/(factory-reset|reset-settings|reset-desktop|restore|backup|boot-logo|update-channel|keyring|ota-download|install-staged-update|sota-update|health-report)\b/,
  /^\/api\/users\/(create|update|delete|reset-password|guest|limits)\b/,
  /^\/api\/rules\/(save|enabled)\b/,
  /^\/api\/network\/(connect|disconnect|power|forget)\b/,
  /^\/(save-settings|clear-settings|set-password|clear-password|upload-wallpaper|upload-live-wallpaper)$/,
  /^\/api\/wallpaper\/live\/remove$/, /^\/api\/preferences$/, /^\/api\/email\//, /^\/api\/legal\/accept$/
];
// Reading is fine, except where the read itself acts or hands out secrets.
const ADMIN_ONLY_READS = /^\/api\/(system\/(backup|keyring|ota-download|sota-update|health-report)\b|terminal\/)/;
function requireAdminFor(req, res, next) {
  const route = routeOf(req.path); // the patterns above are lower case, with no final slash
  if (req.user?.admin || !ADMIN_ONLY_ROUTES.some(pattern => pattern.test(route))) return next();
  if ((req.method === "GET" || req.method === "HEAD") && !ADMIN_ONLY_READS.test(route)) return next();
  res.status(403).json({ success: false, code: "ADMIN_ONLY", error: "Only an administrator can do this." });
}

// Routes that must stay reachable WITHOUT a session: the login/recovery flow itself,
// health checks, and the Electron shell's own token-authenticated power controls.
const PREAUTH_POST = new Set([
  "/login", "/set-password", "/forgot-password", "/reset-password",
  "/api/system/frp-unlock",
  "/api/system/shutdown", "/api/system/reboot"
]);

function requireSession(req, res, next) {
  // Fresh install / no password yet: nothing to protect, let setup proceed.
  if (!config.passwordHash || req.method === "OPTIONS") return next();
  if (hasValidSession(req)) { renewSession(req, res); return next(); }
  // Pages and pictures are public; what the API answers is somebody's data (see readNeedsSession for the few exceptions).
  if (req.method === "GET" || req.method === "HEAD") { if (!readNeedsSession(req.path)) return next(); }
  else if (PREAUTH_POST.has(routeOf(req.path))) return next();
  return res.status(401).json({ success: false, code: "SIGN_IN", error: "Authentication required. Please log in again." });
}

// --- PER-APP ENDPOINT PERMISSIONS (transparent capability model) ---
// Goal: let only the app that owns an endpoint call it (e.g. only the Terminal app
// may call the terminal/exec routes). This is the HONEST version of that idea:
//  - The rules live in a plain, readable file (system/app-permissions.json), not an
//    obfuscated blob. Obscurity is not a security boundary; hiding the rules would
//    only make auditing harder without stopping anyone.
//  - It is OFF by default (`enforced: false`) so it never breaks apps until the
//    desktop shell is wired to mint and send per-app tokens (see /api/app/token).
//  - HONEST LIMITATION: apps run as same-origin iframes, so this gives
//    least-privilege-by-convention and accountability, NOT hard isolation against a
//    malicious same-origin app. Real isolation would require per-app origins
//    (separate partitions / cross-origin frames) — a larger frontend change.
const appPermissionsFile = path.join(__dirname, "app-permissions.json");
function loadAppPermissions() {
  try {
    const data = JSON.parse(fs.readFileSync(appPermissionsFile, "utf8"));
    return { enforced: !!data.enforced, rules: Array.isArray(data.rules) ? data.rules : [] };
  } catch (e) { return { enforced: false, rules: [] }; }
}

function enforceAppPermissions(req, res, next) {
  const perms = loadAppPermissions();
  if (!perms.enforced) return next();
  const rule = perms.rules.find(r => typeof r.prefix === "string" && routeOf(req.path).startsWith(r.prefix.toLowerCase()));
  if (!rule) return next(); // endpoint not restricted to a specific app
  const payload = verifyAppToken(req.get("x-app-token"));
  if (!payload || !Array.isArray(rule.apps) || !rule.apps.includes(payload.appId)) {
    return res.status(403).json({ success: false, error: "This app is not allowed to use this endpoint." });
  }
  next();
}

// --- THIRD-PARTY APP ISOLATION ---
// Store apps from developers other than the hyadeOS team run on their own origin
// (APPS_ORIGIN, a second port), not as same-origin iframes of the shell. The browser
// then keeps them away from the shell's DOM, cookies and storage, and:
//  - they cannot READ this API: no CORS headers are ever sent to them;
//  - they cannot WRITE to it: every state-changing request carrying a foreign Origin
//    is refused below (this also stops any other web page from posting here);
//  - they cannot sneak back onto this origin: their files are not served here.
const { isThirdPartyApp } = require("./lib/app-trust"); // trusted owners and repos live there
const thirdPartyAppIds = () => new Set((config.installedApps || []).filter(isThirdPartyApp).map(installed => installed.appId));

const SHELL_ORIGINS = new Set([`http://127.0.0.1:${PORT}`, `http://localhost:${PORT}`, `http://${APPS_HOST}:${PORT}`]);
function rejectForeignWrites(req, res, next) {
  if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") return next();
  const origin = req.get("origin");
  // No Origin: a non-browser client on this machine (the launcher, curl). Same origin: the shell.
  if (!origin || SHELL_ORIGINS.has(origin)) return next();
  return res.status(403).json({ success: false, error: "Requests from other origins are not allowed." });
}
app.use(rejectForeignWrites);

app.use(bodyParser.urlencoded({ extended: true }));
// Notes can hold pasted images, so their route gets its own larger body limit (below).
const jsonParser = express.json();
const OWN_BODY_PARSER = new Set(["/api/system/notes", "/api/system/files/content", "/api/system/files/upload-raw", "/api/users/restore"]);
app.use((req, res, next) => OWN_BODY_PARSER.has(routeOf(req.path)) ? next() : jsonParser(req, res, next));
app.use((req, res, next) => { req.body ??= {}; next(); }); // no body: the routes answer "missing ..." instead of failing
app.use(requireSession);
app.use(users.middleware(readSession, clearSession));
app.use(requireAdminFor);
// One check for everything served from desktop/, on the path the file server will really open: the home folders and
// the notes are read through the API as their owner, Store apps have their own origin, and an app an administrator
// blocked for this account stays closed whatever the desktop shows.
const BLOCKABLE_WINDOWS = { popup1: "settings", popup3: "help", popup4: "music", popup5: "notes", popup7: "store", popup9: "calculator",
  popup10: "explorer", popup11: "calendar", popup12: "pictures", popup13: "videoplayer" };
app.use("/desktop", (req, res, next) => {
  const blocked = new Set((req.user?.limits?.blockedApps || []).map(id => BLOCKABLE_WINDOWS[id] || id));
  const problem = desktopFileProblem(req.path, { isolated: thirdPartyAppIds(), blocked });
  if (!problem) return next();
  const texts = { isolated: "This app runs in its own sandbox.", blocked: "An administrator blocked this app for your account." };
  res.status(problem.status).send(texts[problem.reason] || "Not found.");
});
app.use(enforceAppPermissions);
// Store SDK: app manifests (hyadeos.json) and the permissions granted to each installed app.
const { registerStoreSdkRoutes, resolveGrantedPermissions } = require("./lib/store-sdk-routes");
registerStoreSdkRoutes(app, { getConfig: () => config, saveConfig, appsDir: path.join(__dirname, "desktop/apps") });

require("./spotify").registerSpotifyRoutes(app, {
  getConfig: () => config, saveConfig, hasValidSession, port: PORT
});
const requireAuthJson = (req, res, next) => (!config.passwordHash || hasValidSession(req))
  ? next() : res.status(401).json({ success: false, code: "SIGN_IN", error: "Authentication required. Please log in again." });
require("./lib/terminal-net").registerTerminalNetRoutes(app, { requireAuth: requireAuthJson, resolveHomeEntry });
// Git for ACode projects: one project folder in ~/ACode at a time (see lib/acode-git.js).
require("./lib/acode-git").registerAcodeGitRoutes(app, { requireAuth: requireAuthJson, resolveVirtualPath: (...args) => resolveVirtualPath(...args) });
// Web pages without Electron's <webview> (FreeBSD shell): the Scramjet proxy. Off on every other system.
const webProxy = require("./lib/web-proxy");
const WEB_PROXY_ON = webProxy.enabled();
if (WEB_PROXY_ON) {
  webProxy.configureWisp();
  webProxy.registerWebProxyRoutes(app, { requireAuth: requireAuthJson, pagePath: path.join(__dirname, "desktop", "sj-test.html"), hubPath: path.join(__dirname, "desktop", "sj-hub.html") });
}
require("./lib/network/routes").registerNetworkRoutes(app, { manager: networkManager, requireAuth: requireAuthJson });
require("./media-session").registerMediaSessionRoutes(app, { requireAuth: requireAuthJson });
require("./bluetooth-watch").registerBluetoothWatchRoutes(app, { requireAuth: requireAuthJson });
require("./online-services").registerOnlineServiceRoutes(app, { getConfig: () => config, saveConfig, requireAuth: requireAuthJson });
// Random photo behind the Browser's new tab page (no login: that page runs in the browser's own session).
require("./lib/browser-wallpaper").registerBrowserWallpaperRoute(app);

app.get('/api/system/health', (req, res) => {
  res.set('Cache-Control', 'no-store');
  // `updating`: the launcher must not restart the shell while an update is being applied.
  res.json({ status: 'ok', instanceId: BACKEND_INSTANCE_ID, updating: systemUpdateInProgress });
});

// --- SYSTEM HEALTH (Settings › General › System health) ---
// One read-only report: version and update state, memory, disk, and the recent problems
// from the log, each tagged with a `kind` the page explains in plain words.
const HEALTH_LOG_FILE = path.join(__dirname, "hyadeos.log");
const HEALTH_PROBLEMS = [
  ["file-in-use", /\bEPERM\b|\bEBUSY\b|resource busy|operation not permitted/i],
  ["restart-needed", /No handler registered/i],
  ["offline", /ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|fetch failed|getaddrinfo/i],
  ["port-in-use", /EADDRINUSE/i],
  ["missing-file", /\bENOENT\b|Cannot find module/i],
  ["keys", /^\[keys\]/i],
  ["update", /update|rollback/i]
];
function recentLogProblems(limit = 12) {
  let text = "";
  try {
    const stat = fs.statSync(HEALTH_LOG_FILE);
    const start = Math.max(0, stat.size - 256 * 1024);
    const fd = fs.openSync(HEALTH_LOG_FILE, "r");
    const buffer = Buffer.alloc(stat.size - start);
    fs.readSync(fd, buffer, 0, buffer.length, start);
    fs.closeSync(fd);
    text = buffer.toString("utf8");
  } catch { return { available: false, problems: [] }; }
  const problems = [];
  for (const line of text.split(/\r?\n/)) {
    const clean = line.trim();
    if (!clean || !/error|fail|warn|EPERM|ENOENT|EADDRINUSE|ECONN|ETIMEDOUT|No handler/i.test(clean) || /^\s*at\s/.test(clean)) continue;
    const kind = (HEALTH_PROBLEMS.find(([, pattern]) => pattern.test(clean)) || ["other"])[0];
    const last = problems[problems.length - 1];
    if (last && last.text === clean.slice(0, 300)) { last.count++; continue; }
    problems.push({ kind, text: clean.slice(0, 300), count: 1 });
  }
  return { available: true, problems: problems.slice(-limit).reverse() };
}
app.get("/api/system/health-report", (req, res) => {
  let version = null;
  try { version = JSON.parse(fs.readFileSync(path.join(__dirname, "version.json"), "utf8")).version; } catch {}
  let disk = null;
  try { const s = fs.statfsSync(__dirname); disk = { free: s.bavail * s.bsize, total: s.blocks * s.bsize }; } catch {}
  const rollback = readRollbackPoint(__dirname);
  res.set("Cache-Control", "no-store");
  res.json({
    version, channel: getUpdateChannel(), platform: `${os.type()} ${os.release()}`, node: process.version,
    uptime: Math.round(process.uptime()), systemUptime: Math.round(os.uptime()),
    memory: { kernel: process.memoryUsage().rss, free: os.freemem(), total: os.totalmem() },
    disk,
    lastUpdate: rollback ? { from: rollback.fromVersion || null, to: rollback.toVersion || null, at: rollback.createdAt || null, rolledBack: !!rollback.rolledBack } : null,
    apps: Array.isArray(config.installedApps) ? config.installedApps.length : 0,
    log: recentLogProblems()
  });
});

// The installed version and its notes, for the desktop's "what's new" cards after an update.
app.get('/api/system/version', (req, res) => {
  try {
    const { version, changelog } = JSON.parse(fs.readFileSync(path.join(__dirname, 'version.json'), 'utf8'));
    res.json({ version: String(version || ''), changelog: String(changelog || '') });
  } catch { res.status(404).json({ version: null }); }
});

app.get('/api/system/boot-assets', (req, res) => {
  const bootModeFile = path.join(__dirname, 'boot-mode.json');
  const bootMode = fs.existsSync(bootModeFile)
    ? JSON.parse(fs.readFileSync(bootModeFile, 'utf8'))
    : { verbose: false };
  if (typeof bootMode.verbose !== 'boolean') throw new Error('Invalid verbose boot setting');

  const iconDirectory = path.join(__dirname, 'desktop', 'assets', 'icons');
  const icons = fs.readdirSync(iconDirectory, { withFileTypes: true })
    .filter(entry => entry.isFile() && /\.(avif|gif|jpe?g|png|svg|webp)$/i.test(entry.name))
    .map(entry => `/desktop/assets/icons/${encodeURIComponent(entry.name)}`);
  const optionalAssets = [
    '/desktop/assets/wallpaper.factory.png',
    '/desktop/assets/wallpaper.user.png',
    '/desktop/assets/avatar.png',
    '/desktop/assets/avatar.user.png'
  ];
  const customBootLogoPath = path.join(__dirname, 'desktop', 'assets', 'bootlogo.user.png');
  const bootLogo = fs.existsSync(customBootLogoPath)
    ? '/desktop/assets/bootlogo.user.png'
    : '/desktop/assets/icons/stars.svg';

  res.set('Cache-Control', 'no-store');
  res.json({ requiredWallpaper: '/desktop/assets/wallpaper.factory.png', icons, optionalAssets, bootLogo, verbose: bootMode.verbose });
});

// Power off / restart the COMPUTER itself. Only where the kernel has real FreeBSD power commands
// (the closed FreeBSD system, no Electron/Tauri shell to ask). A login is required (requireSession
// covers every POST) and foreign origins are already refused for writes.
app.get('/api/system/power', async (req, res) => {
  const supported = !!freebsdSystem;
  res.json({ supported, allowed: supported ? await freebsdSystem.canPower() : false });
});
app.post('/api/system/power', async (req, res) => {
  const action = req.body && req.body.action;
  if (!freebsdSystem) return res.status(501).json({ success: false, unsupported: true, error: 'Computer power controls are not available on this system.' });
  if (action !== 'shutdown' && action !== 'reboot') return res.status(400).json({ success: false, error: 'Unknown action.' });
  if (!(await freebsdSystem.canPower())) {
    return res.status(403).json({ success: false, error: 'This account may not turn the computer off. Add the user to the "operator" group.' });
  }
  res.status(202).json({ success: true });
  setTimeout(() => { freebsdSystem.power(action).catch(error => console.error('Power action failed:', error.message)); }, 200);
});

app.post('/api/system/shutdown', (req, res) => {
  if (envVar("MANAGED_BACKEND") !== '1' || !hasValidShutdownToken(req)) {
    return res.status(403).json({ success: false, error: 'Shutdown is only available to the trusted Electron shell' });
  }

  res.status(202).json({ success: true });
  setTimeout(() => exitAfterServerClose(SERVER_EXIT_CODES.SHUTDOWN), 100);
});

app.post('/api/system/reboot', (req, res) => {
  if (envVar("MANAGED_BACKEND") !== '1' || !hasValidShutdownToken(req)) {
    return res.status(403).json({ success: false, error: 'Kernel reboot is only available to the trusted Electron shell' });
  }

  res.status(202).json({ success: true });
  setTimeout(() => exitAfterServerClose(SERVER_EXIT_CODES.KERNEL_REBOOT), 100);
});

app.get('/boot', (req, res) => {
  // Shells that only know this address (the FreeBSD kiosk) get the animation and the language chosen in Settings.
  const query = new URLSearchParams(req.url.split('?')[1] || '');
  const chosen = { anim: BOOT_ANIMATIONS.includes(config.bootAnimation) && config.bootAnimation, lang: isAvailableLanguage(config.language) && config.language };
  const missing = Object.entries(chosen).filter(([key, value]) => value && !query.has(key));
  if (missing.length) {
    for (const [key, value] of missing) query.set(key, value);
    return res.redirect(`/boot?${query}`);
  }
  res.sendFile(path.join(__dirname, 'boot.html'), anyFolder());
});

function serveUploadedImage(filePath, imageName) {
  return (req, res, next) => {
    let descriptor;
    let signature;
    try {
      descriptor = fs.openSync(filePath, 'r');
      signature = Buffer.alloc(8);
      fs.readSync(descriptor, signature, 0, signature.length, 0);
    } catch (error) {
      if (error.code === 'ENOENT') return next();
      return next(error);
    } finally {
      if (descriptor !== undefined) fs.closeSync(descriptor);
    }

    const isPng = signature.equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    const isJpeg = signature[0] === 0xff && signature[1] === 0xd8 && signature[2] === 0xff;
    if (!isPng && !isJpeg) return res.status(415).send(`The saved ${imageName} is not a supported PNG or JPEG image.`);

    res.sendFile(filePath, {
      dotfiles: "allow",
      headers: {
        'Cache-Control': 'no-store',
        'Content-Type': isJpeg ? 'image/jpeg' : 'image/png'
      }
    }, error => {
      if (error) next(error);
    });
  };
}

app.get('/desktop/assets/avatar.user.png', serveUploadedImage(
  path.join(__dirname, 'desktop', 'assets', 'avatar.user.png'),
  'profile picture'
));

app.get('/desktop/assets/bootlogo.user.png', serveUploadedImage(
  path.join(__dirname, 'desktop', 'assets', 'bootlogo.user.png'),
  'boot logo'
));

// A language is available when it is listed in locales/languages.json and has its
// locales/<code>.json (English is built into the pages and needs no file).
const LOCALES_DIR = path.join(__dirname, "desktop", "assets", "locales");
function isAvailableLanguage(code) {
  if (code === "auto" || code === "en") return true;
  if (typeof code !== "string" || !/^[a-z]{2,3}(-[a-z0-9]{2,4})?$/.test(code)) return false;
  return Object.hasOwn(readLanguages(), code) && fs.existsSync(path.join(LOCALES_DIR, `${code}.json`));
}
function readLanguages() {
  try { return { en: "English", ...JSON.parse(fs.readFileSync(path.join(LOCALES_DIR, "languages.json"), "utf8")) }; }
  catch { return { en: "English" }; }
}
// "auto" follows the computer: Electron sends its language as Accept-Language.
function resolveLanguage(preference, acceptLanguage) {
  if (preference !== "auto") return preference && preference !== "en" && isAvailableLanguage(preference) ? preference : "en";
  for (const part of String(acceptLanguage || "").toLowerCase().split(",")) {
    const tag = part.split(";")[0].trim();
    for (const code of [tag, tag.split("-")[0]]) if (code && code !== "auto" && isAvailableLanguage(code)) return code;
  }
  return "en";
}
// The page's language and translations as a script, so they are ready before the
// page's own scripts run (see desktop/assets/i18n.js).
app.get("/desktop/assets/i18n-data.js", (req, res) => {
  const preference = config.language || "en";
  const language = resolveLanguage(preference, req.get("accept-language"));
  let dictionary = {};
  if (language !== "en") {
    try { dictionary = JSON.parse(fs.readFileSync(path.join(LOCALES_DIR, `${language}.json`), "utf8")); } catch {}
  }
  const data = JSON.stringify({ preference, language, languages: readLanguages(), dictionary }).replace(/</g, "\\u003c");
  res.set({ "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "no-store" });
  res.send(`window.__hyadeOSI18nData = ${data};\n`);
});

// Static files are the actual desktop shell. The login screen, settings pages, and app folders
// are served as normal web assets from the filesystem, which keeps the OS feel web-based and easy to tweak.
// (The home folder and the notes also live under desktop/: the check after requireAdminFor keeps them out of here.)
app.use("/desktop", express.static(path.join(__dirname, "desktop")));
app.use("/loginui", express.static(path.join(__dirname, "loginui")));
app.use("/lockscreen", express.static(path.join(__dirname, "lockscreen")));

app.get('/desktop/apps/settings/assets/you.html', (req, res, next) => {
  next();
});

// SECURITY (M-04): every upload caps its file size so a client cannot exhaust disk or
// memory. Image uploads also restrict the MIME type. Shared cap for images:
const IMAGE_UPLOAD_LIMIT = { fileSize: 8 * 1024 * 1024 };

// Kept in memory and written only when it arrived whole: a picture that is refused never replaces the current one.
const imageUpload = multer({
  limits: IMAGE_UPLOAD_LIMIT,
  storage: multer.memoryStorage(),
  fileFilter: (req, file, cb) => cb(null, ["image/png", "image/jpeg"].includes(file.mimetype))
});
function saveUploadedImage(target, message) {
  return (req, res) => {
    if (!req.file) return res.status(400).json({ success: false, code: "NEED_IMAGE", error: "Choose a PNG or JPEG image." });
    const file = target(req);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    writeFileAtomic(file, req.file.buffer);
    res.json({ success: true, message });
  };
}
// Each account has its own picture (the owner's is desktop/assets/avatar.user.png).
app.post("/upload-avatar", imageUpload.single("avatar"), saveUploadedImage(req => users.avatarOf(users.find(req.user?.id)), "Avatar uploaded successfully!"));

app.post("/reset-avatar", (req, res) => {
  const avatarPath = users.avatarOf(users.find(req.user?.id));
  if (fs.existsSync(avatarPath)) { fs.unlinkSync(avatarPath); }
  res.json({ success: true, message: "Avatar reset!" });
});

// Live wallpaper (Settings › Wallpaper & Style › Live): one video or animated GIF, kept as
// desktop/assets/wallpaper.live.user.<ext>. Saved under a temporary name first, so a
// failed upload never removes the wallpaper already in use.
const LIVE_WALLPAPER_TYPES = { "video/mp4": "mp4", "video/webm": "webm", "image/gif": "gif" };
const LIVE_WALLPAPER_PATTERN = /^wallpaper\.live\.user\.(mp4|webm|gif)$/;
const liveWallpaperUpload = multer({
  limits: { fileSize: 200 * 1024 * 1024 },
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, path.join(__dirname, "desktop/assets")),
    filename: (req, file, cb) => cb(null, `wallpaper.live.upload-${process.pid}.${LIVE_WALLPAPER_TYPES[file.mimetype]}`)
  }),
  fileFilter: (req, file, cb) => cb(null, Object.hasOwn(LIVE_WALLPAPER_TYPES, file.mimetype))
});
function liveWallpaperFiles() {
  try { return fs.readdirSync(path.join(__dirname, "desktop/assets")).filter(file => LIVE_WALLPAPER_PATTERN.test(file)); }
  catch { return []; }
}
function removeLiveWallpaper() {
  for (const file of liveWallpaperFiles()) fs.rmSync(path.join(__dirname, "desktop/assets", file), { force: true });
}

const bootLogoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(null, ["image/png", "image/jpeg"].includes(file.mimetype))
});

const linuxVolume = require("./lib/volume").createLinuxVolume();
// The volume lives here, once: the slider sends this and nothing else, the answer says what really happened.
// A value that is not a number from 0 to 100 is refused; a system that cannot set the volume says so (501), and a
// failing command is reported (500) without saving a level the speakers are not at.
app.post("/api/system/set-volume", async (req, res) => {
  const volNum = parseVolume(req.body && req.body.volume);
  if (volNum === null) return res.status(400).json({ success: false, error: "volume must be a number from 0 to 100." });
  if (currentOS === "win32") {
    return res.status(501).json({ success: false, unsupported: true, error: "Setting the volume is not available on Windows yet." });
  }
  try {
    if (freebsdSystem) await freebsdSystem.setVolume(volNum);
    else if (currentOS === "linux") await linuxVolume.set(volNum);
    else if (currentOS === "darwin") await runFile("osascript", ["-e", `set volume output volume ${volNum}`]);
    else return res.status(501).json({ success: false, unsupported: true, error: "Setting the volume is not available on this system." });
  } catch (error) {
    console.error("Volume error:", error.message);
    if (error.code === "NO_VOLUME") return res.status(501).json({ success: false, unsupported: true, code: error.code, error: error.message });
    return res.status(500).json({ success: false, error: error.message });
  }
  config.quickSettings.volume = volNum;
  saveConfig();
  res.json({ success: true, volume: volNum });
});

app.get("/api/system/desktops", (req, res) => {
  try {
    const desktopDir = path.join(__dirname, "desktop");
    const files = fs.readdirSync(desktopDir);
    // A secondary desktop installed before the rename (com.hyadeoss.twm.html) is still listed (lib/legacy-names.js).
    const desktops = files.filter(isListedDesktop);
    res.json({ success: true, desktops });
  } catch (err) {
    res.json({ success: false, desktops: ["com.hyadeos.desktop.html"] });
  }
});

let dailyEmailTask = null;
async function sendDiscordFlagsEmail() {
  if (!config.email || !config.verified || !mail.configured) return;
  if (!config.mailToken) {
    console.warn("[mail] daily report skipped: verify your email again in Settings to enable it.");
    return;
  }
  const result = await mail.sendDailyReport({ email: config.email, token: config.mailToken, username: config.username });
  if (result.ok) {
    config.lastSent = Date.now();
    saveConfig();
  } else {
    console.error("Failed to send daily email:", result.error);
  }
}

function scheduleDailyEmail() {
  if (dailyEmailTask) dailyEmailTask.stop();
  if (config.email && config.sendReports) {
    dailyEmailTask = cron.schedule('0 9 * * *', async () => await sendDiscordFlagsEmail(), { timezone: "Europe/Rome" });
  }
}
scheduleDailyEmail();


// --- QUICK SETTINGS & HARDWARE TOGGLES ---
// This is the Control Center layer. The desktop asks the backend what the system is doing
// with Wi‑Fi, Bluetooth, volume, Ethernet, and power mode, then renders that state to the user.
// Where Wi-Fi and Bluetooth have no code behind them (FreeBSD for now) the panel must say so
// instead of showing them "On": the saved state is left alone, only the answer changes.
// FreeBSD has real Wi-Fi now (lib/system/freebsd.js); Bluetooth and airplane mode still do not.
async function withUnavailableRadios(quickSettings) {
  const net = await networkManager.status();
  const wifi = net.available;
  const merged = {
    ...quickSettings,
    wifi: !!(wifi && net.radio),
    connectedWifi: net.connected || null,
  };
  // Windows has no way here to set the volume (there used to be an `echo` in its place): say so.
  let noVolume = currentOS === "win32";
  if (currentOS === "linux") {
    const level = await linuxVolume.read();
    noVolume = level === null;
    if (level !== null) merged.volume = level;
  }
  if (!freebsdSystem) {
    // The Bluetooth radio as it really is, not as it was saved; not known: the saved state stays.
    const noBluetooth = await hasBluetooth() === false;
    const bluetooth = noBluetooth ? false : await bluetoothState.read().catch(() => null);
    if (typeof bluetooth === "boolean") merged.bluetooth = bluetooth;
    return { ...merged, unavailable: { ...(quickSettings.unavailable || {}), wifi: !wifi, volume: noVolume, bluetooth: noBluetooth } };
  }
  return { ...merged, bluetooth: false, airplane: false, unavailable: { wifi: !wifi, bluetooth: true, airplane: true, volume: noVolume } };
}

// false: no Bluetooth adapter here; true: there is one; null: not known. On Windows the answer comes from
// PowerShell, too slow to ask each time: it is read in the background and refreshed every few minutes.
const windowsBluetooth = { value: null, at: 0 };
async function hasBluetooth() {
  if (currentOS === "linux") return bluetoothState.hasAdapter();
  if (currentOS !== "win32") return null;
  if (Date.now() - windowsBluetooth.at > 5 * 60 * 1000) {
    windowsBluetooth.at = Date.now();
    runWindowsRadios(["-Action", "status"]).then(result => { windowsBluetooth.value = typeof result.bluetooth === "boolean"; }, () => {});
  }
  return windowsBluetooth.value;
}

app.get("/api/system/quick-settings", (req, res) => {
  const isEthernet = wiredInterfaces(os.networkInterfaces(), currentOS).length > 0;

  // Reading changes nothing: the answer is built on a copy, the saved settings stay as they are.
  const quick = { ...config.quickSettings, isEthernet };
  if (quick.connectedBt === "Wireless Headphones") quick.connectedBt = "On";

  // The Wi-Fi state comes from the network manager's memory (refreshed at most every 3 s), not from a command
  // run for every request.
  withUnavailableRadios(quick).then(result => res.json(result), () => res.json(quick));
});

// Windows: Wi-Fi and Bluetooth go through lib/windows-radios.ps1, which needs no admin rights.
function runWindowsRadios(args, env = {}) {
  const script = path.join(__dirname, "lib", "windows-radios.ps1");
  return new Promise((resolve, reject) => {
    childProcess.execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", script, ...args],
      { windowsHide: true, timeout: 30000, env: { ...process.env, ...env } }, (err, stdout) => {
        if (err) return reject(err);
        try {
          const result = JSON.parse(stdout);
          return result.success ? resolve(result) : reject(new Error(result.error || "Radio command failed"));
        } catch (parseError) { reject(parseError); }
      });
  });
}

function runCommand(cmd) {
  return new Promise((resolve, reject) => exec(cmd, err => (err ? reject(err) : resolve())));
}

// A program with its arguments, no shell, with a time limit.
function runFile(file, args) {
  return new Promise((resolve, reject) => childProcess.execFile(file, args, { timeout: 8000, windowsHide: true }, err => (err ? reject(err) : resolve())));
}

function setWifiPower(on) {
  return networkManager.setPower(!!on);
}

function setBluetoothPower(on) {
  if (freebsdSystem) return Promise.reject(new Error(freebsdSystem.unavailable));
  if (currentOS === "win32") return runWindowsRadios(["-Action", "set", "-Kind", "Bluetooth", "-On", on ? "1" : "0"]);
  if (currentOS === "darwin") return runCommand(`blueutil -p ${on ? '1' : '0'}`);
  return runCommand(`rfkill ${on ? 'unblock' : 'block'} bluetooth`);
}

// Airplane mode turns every radio off and remembers how they were, to put them back after.
async function setAirplaneMode(on) {
  const qs = config.quickSettings;
  if (on) {
    qs.radiosBeforeAirplane = { wifi: qs.wifi !== false, bluetooth: qs.bluetooth !== false };
    await Promise.allSettled([setWifiPower(false), setBluetoothPower(false)]);
    qs.wifi = false;
    qs.bluetooth = false;
    return;
  }
  const before = qs.radiosBeforeAirplane || { wifi: true, bluetooth: true };
  await Promise.allSettled([setWifiPower(before.wifi), setBluetoothPower(before.bluetooth)]);
  qs.wifi = before.wifi;
  qs.bluetooth = before.bluetooth;
  delete qs.radiosBeforeAirplane;
}

app.post("/api/system/quick-settings", async (req, res) => {
  const checked = validateQuickSetting(req.body && req.body.setting, req.body && req.body.value);
  if (!checked.ok) return res.status(400).json({ success: false, error: checked.error });
  const setting = req.body.setting;
  const value = checked.value;
  // The network belongs to everyone on this computer, as in /api/network.
  if (["wifi", "airplane"].includes(setting) && !req.user?.admin) {
    return res.status(403).json({ success: false, code: "ADMIN_ONLY", error: "Only an administrator can do this.", quickSettings: await withUnavailableRadios(config.quickSettings) });
  }

  if (setting === "wifi") {
    try {
      await networkManager.setPower(!!value);
    } catch (error) {
      console.error("Wi-Fi power error:", error.message, error.detail || "");
      const none = error.code === "NO_RADIO";
      return res.status(none ? 501 : 500).json({ success: false, unsupported: none || undefined, code: error.code, key: error.key, error: error.message, reason: error.message, quickSettings: await withUnavailableRadios(config.quickSettings) });
    }
    config.quickSettings.wifi = !!value;
    saveConfig();
    return res.json({ success: true, quickSettings: await withUnavailableRadios(config.quickSettings) });
  }
  if (freebsdSystem && ["bluetooth", "airplane"].includes(setting)) {
    return res.status(501).json({ success: false, unsupported: true, error: freebsdSystem.unavailable, quickSettings: await withUnavailableRadios(config.quickSettings) });
  }

  // --- HARDWARE POWER TOGGLES ---
  // The saved state only changes once the hardware did, so the panel can't show a state it isn't in.
  const hardware = { wifi: setWifiPower, bluetooth: setBluetoothPower, airplane: setAirplaneMode }[setting];
  if (hardware) {
    try {
      await hardware(Boolean(value));
    } catch (error) {
      console.error(`${setting} toggle error:`, error.message);
      return res.status(500).json({ success: false, error: error.message, quickSettings: config.quickSettings });
    }
  }

  config.quickSettings[setting] = value;
  if (setting === "bluetooth" || setting === "airplane") bluetoothState.forget();
  saveConfig();
  res.json({ success: true, quickSettings: await withUnavailableRadios(config.quickSettings) });
});

// Whether this machine has a battery at all (asked once: a plugged-in desktop and a fully charged laptop look the
// same to the page), and its level and charging state now, for browsers that do not tell the page.
let batteryPresence = null;
const readOutput = (file, args, timeout = 15000) => new Promise(resolve =>
  childProcess.execFile(file, args, { windowsHide: true, timeout }, (err, stdout) => resolve(err ? "" : String(stdout))));
const linuxBatteries = () => { try { return fs.readdirSync("/sys/class/power_supply").filter(name => name.startsWith("BAT")); } catch { return []; } };
async function detectBattery() {
  if (freebsdSystem) return freebsdSystem.hasBattery();
  if (currentOS === "linux") return linuxBatteries().length > 0;
  if (currentOS === "darwin") return (await readOutput("pmset", ["-g", "batt"])).includes("InternalBattery");
  if (currentOS === "win32") return parseInt(await readOutput("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "(Get-CimInstance Win32_Battery | Measure-Object).Count"]), 10) > 0;
  return false;
}
async function readBattery() {
  if (freebsdSystem) return freebsdSystem.batteryState();
  if (currentOS === "linux") {
    const read = name => fs.readFileSync(path.join("/sys/class/power_supply", linuxBatteries()[0], name), "utf8").trim();
    try { return { level: Math.min(100, Number(read("capacity"))), charging: !/^discharging$/i.test(read("status")) }; } catch { /* below */ }
  }
  if (currentOS === "darwin") {
    const text = await readOutput("pmset", ["-g", "batt"]);
    const level = text.match(/(\d+)%/);
    if (level) return { level: Number(level[1]), charging: /'AC Power'/.test(text) };
  }
  if (currentOS === "win32") {
    const [level, status] = (await readOutput("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "$b = Get-CimInstance Win32_Battery | Select-Object -First 1; \"$($b.EstimatedChargeRemaining) $($b.BatteryStatus)\""])).trim().split(" ").map(Number);
    if (Number.isFinite(level) && level > 0) return { level: Math.min(100, level), charging: ![1, 4, 5].includes(status) };
  }
  return { level: null, charging: null };
}
app.get("/api/system/battery", async (req, res) => {
  batteryPresence ??= detectBattery();
  const present = await batteryPresence;
  res.json({ success: true, present, ...(present ? await readBattery() : { level: null, charging: null }) });
});


// --- CROSS-PLATFORM NETWORK & BLUETOOTH SCANNERS ---
// These routes are the OS compatibility layer. hyadeOS tries to detect what hardware is present
// on the host machine and then exposes a consistent Wi‑Fi/Bluetooth API to the desktop UI.
app.get("/api/system/ethernet-stats", (req, res) => {
  const ethIfaces = wiredInterfaces(os.networkInterfaces(), currentOS).map(({ name, ip }) => ({ name, ip, status: 'Connected' }));
  res.json({ success: true, interfaces: ethIfaces });
});

// 1. WI-FI SCANNING
app.get("/api/system/networks", async (req, res) => {
  try {
    const scan = await networkManager.scan({ force: req.query.force === "1" });
    if (!scan.available) return res.json({ success: true, networks: [], unavailable: true });
    return res.json({ success: true, networks: scan.networks, wifi: true, stale: scan.stale, scannedAt: scan.scannedAt });
  } catch (error) {
    console.error("Wi-Fi scan error:", error.message, error.detail || "");
    if (error.code === "NO_RADIO") return res.json({ success: true, networks: [], unavailable: true });
    // The scan FAILED: say so (code, key, message) instead of an empty list that looks like "no networks".
    // `success` stays true and `networks` empty only for the clients written before this field existed.
    return res.json({ success: true, networks: [], failed: true, code: error.code, key: error.key, reason: error.message });
  }
});

// 2. WI-FI CONNECTION: POST /api/network/connect (lib/network/routes.js)

// 3. BLUETOOTH DEVICES
app.get("/api/system/bt-devices", async (req, res) => {
  const unavailable = { success: true, devices: [], unavailable: true };
  if (freebsdSystem || await hasBluetooth() === false) return res.json(unavailable);
  try {
    if (currentOS === "linux") {
      const devices = await bluetoothState.devices();
      return res.json({ success: true, devices: devices.map(device => ({ ...device, type: /head|airpods|buds/i.test(device.name) ? "headset" : "bluetooth" })) });
    }
    if (currentOS === "win32") {
      // The driver's "OK" only means paired: ask Windows what is connected right now.
      const devices = [].concat((await runWindowsRadios(["-Action", "bluetooth"])).devices || []);
      config.quickSettings.connectedBt = (devices.find(device => device.connected) || {}).name || null;
      return res.json({ success: true, devices });
    }
    if (currentOS === "darwin") {
      const lines = (await readOutput("blueutil", ["--paired"], 5000)).split("\n").filter(line => line.trim());
      return res.json({ success: true, devices: lines.map(line => ({
        name: (line.match(/"([^"]+)"/) || [])[1] || "BT Device", mac: (line.match(/address:\s*([0-9a-f-]+)/i) || [])[1] || "",
        type: "bluetooth", connected: saysConnected(line)
      })) });
    }
  } catch (error) { console.error("Bluetooth devices error:", error.message); }
  res.json({ success: true, devices: [] });
});

// 4. BLUETOOTH CONNECTION
app.post("/api/system/connect-bt", async (req, res) => {
  const { mac, name } = req.body;
  const target = mac || name;
  if (!target) return res.status(400).json({ success: false, error: "Missing target" });
  // SECURITY (A-04): only something that looks like an address ever reaches the command.
  if (typeof target !== "string" || !/^[0-9A-Fa-f:-]{1,32}$/.test(target) || target.startsWith("-")) {
    return res.status(400).json({ success: false, error: "Invalid Bluetooth target." });
  }
  // Windows has no public way to connect an audio device from an app: say so, never pretend.
  if (!["linux", "darwin"].includes(currentOS)) return res.status(501).json({ success: false, unsupported: true });
  try {
    const connected = await bluetoothState.toggle(target);
    config.quickSettings.connectedBt = connected && typeof name === "string" ? name.slice(0, 100) : null;
    config.quickSettings.bluetooth = true;
    saveConfig();
    res.json({ success: true, connected, connectedBt: config.quickSettings.connectedBt });
  } catch (error) {
    console.error("Bluetooth connection error:", error.message);
    res.status(500).json({ success: false, code: "BT_FAILED", error: "The Bluetooth device did not answer. Check that it is on and near this computer." });
  }
});

// --- BACKUP & RESTORE ---
// This section protects user config and makes it easy to save and restore a machine state.
// In practice, it is one of the most important pieces for anyone building a custom hyadeOS image.
const backupUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024 } }); // M-04

app.get("/api/system/backup", requireAuthJson, (req, res) => {
  // Passwords, accounts, tokens and what identifies this computer are not settings: they never leave in a backup.
  const { passwordHash, users: accounts, mailToken, installId, frpLock, allowFlashing, ...settings } = config;
  res.json({ hyadeOSSettings: 1, ...settings });
});

// What a settings backup may bring back, each value checked as when it is set by hand. Everything else stays as it
// is on this computer: accounts, the verified email, the installed apps (the file does not contain them), the locks.
function readSettingsBackup(imported) {
  if (!imported || typeof imported !== "object" || Array.isArray(imported)) return null;
  if (!["hyadeOSSettings", "quickSettings", "username", "installedApps", "rules", "calendarEvents"].some(key => key in imported)) return null;
  const next = cleanPreferences(imported);
  const isObject = value => !!value && typeof value === "object" && !Array.isArray(value);
  if (typeof imported.username === "string" && imported.username.trim() && imported.username.length <= 50) next.username = imported.username.trim();
  if (["stable", "beta", "insiders"].includes(imported.updateChannel)) next.updateChannel = imported.updateChannel;
  for (const key of ["rulesEnabled", "autoUpdateApps", "guestEnabled"]) if (typeof imported[key] === "boolean") next[key] = imported[key];
  if (isObject(imported.storeSources)) next.storeSources = { insiders: imported.storeSources.insiders === true };
  if (isObject(imported.network)) next.network = { internetCheck: imported.network.internetCheck !== false };
  if (isObject(imported.desktopStyle)) next.desktopStyle = cleanDesktopStyle(imported.desktopStyle);
  if (Array.isArray(imported.rules)) next.rules = imported.rules.filter(isObject);
  if (Array.isArray(imported.calendarEvents)) {
    next.calendarEvents = imported.calendarEvents.filter(isObject).map(saved => {
      const { event } = cleanEvent(saved);
      return event && { ...event, id: typeof saved.id === "string" ? saved.id.slice(0, 64) : crypto.randomUUID(), ...(typeof saved.uid === "string" ? { uid: saved.uid } : {}), ...(typeof saved.created === "string" ? { created: saved.created } : {}) };
    }).filter(Boolean);
  }
  if (isObject(imported.quickSettings)) {
    next.quickSettings = { ...config.quickSettings };
    for (const [setting, value] of Object.entries(imported.quickSettings)) if (validateQuickSetting(setting, value).ok) next.quickSettings[setting] = value;
  }
  return next;
}

app.post("/api/system/restore", backupUpload.single("backupFile"), async (req, res) => {
  if (!req.file) return res.status(400).json({ success: false, error: "No file uploaded" });
  // SECURITY (D-02): a restore replaces rules, calendar and preferences, so it asks for the password again.
  if (!(await confirmPassword(res, req.body?.password))) return;
  let restored = null;
  try { restored = readSettingsBackup(JSON.parse(req.file.buffer.toString("utf8"))); } catch (e) { /* not JSON */ }
  if (!restored) return res.status(400).json({ success: false, code: "NOT_A_BACKUP", error: "This file is not a hyadeOS settings backup. Nothing was changed." });
  try { fs.copyFileSync(configFile, configFile + ".before-restore"); } catch (e) { if (e.code !== "ENOENT") throw e; }
  config = withDefaults({ ...config, ...restored });
  saveConfig();
  scheduleDailyEmail();
  res.json({ success: true, message: "Backup restored. The previous settings are in config.json.before-restore." });
});

// --- RECOVERY & FRP ENGINE ---
// This is the safety net for the system. If a user loses access or the system is wiped,
// the recovery flow can lock the OS and allow a controlled reset or password re-entry.
app.use("/recovery", express.static(path.join(__dirname, "recovery")));

// 1. Intercept Boot for FRP Lock
// Update your root route ("/") to check for FRP first
app.get("/", (req, res) => {
  if (config.frpLock) {
    return res.sendFile(path.join(__dirname, "desktop/frp.html"), anyFolder());
  }
  res.sendFile(path.join(__dirname, !config.passwordHash ? "desktop/welcome.html" : "loginui/com.hyadeos.loginui.html"), anyFolder());
});

// 2. Recovery Factory Reset (Triggers FRP)
// Verified-boot check backing the recovery "verify filesystem integrity" screen.
// Read-only; reports which stock files were modified/removed and whether the system
// should be sent to a clean reflash.
app.get("/api/recovery/verify-integrity", (req, res) => {
  try {
    res.json({ success: true, ...verifyFilesystemIntegrity() });
  } catch (e) {
    res.status(500).json({ success: false, error: e.message });
  }
});

// Deliberate, authenticated "unlock" of custom flashing (the Android OEM-unlock analog).
// Requires the account password so only the local logged-in user can flip it — it can
// no longer be toggled by a plain request (that was C-03). The unlocked state is meant
// to be surfaced to the user by the UI as a standing "integrity not guaranteed" warning.
app.post("/api/recovery/set-flashing", async (req, res) => {
  const { password, enabled } = req.body || {};
  if (typeof enabled !== "boolean") return res.status(400).json({ success: false, error: "`enabled` must be boolean." });
  if (!config.passwordHash) return res.status(403).json({ success: false, error: "Set an account password first." });
  const ok = await comparePassword(password, config.passwordHash);
  if (!ok) return res.status(403).json({ success: false, error: "Incorrect password." });
  config.allowFlashing = enabled;
  saveConfig();
  res.json({ success: true, allowFlashing: enabled,
    note: enabled
      ? "Custom flashing unlocked. Unsigned builds can now be installed deliberately; the system is no longer integrity-guaranteed."
      : "Custom flashing locked. Only verified stock updates will be accepted." });
});

// Erases what belongs to the people who used this computer: files, notes, accounts, apps, pictures, logs. The one
// list for the factory reset and for Recovery. `kept` is what the configuration starts again with.
async function eraseUserData(kept) {
  const errors = [];
  const removePath = target => {
    try { fs.rmSync(target, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }); }
    catch (e) { errors.push(path.basename(target) + ": " + e.message); }
  };
  await Promise.all(Object.keys(activeVMs).map(stopVm));
  [users.homeOf(null), users.homesDir, users.notesFileOf(null), sandboxBaseDir].forEach(removePath);
  ["spotify-token.json", "mail-error.log", "update-error.log", ".rollback"].forEach(name => removePath(path.join(__dirname, name)));
  try { if (fs.existsSync(HEALTH_LOG_FILE)) fs.truncateSync(HEALTH_LOG_FILE); } // the launcher keeps it open
  catch (e) { errors.push("hyadeos.log: " + e.message); }

  // Apps installed from the store (folders, downloaded icons, tiles desktop)
  (config.installedApps || []).forEach(app => {
    if (isValidAppId(app.appId) && !BUILT_IN_APP_IDS.has(app.appId.toLowerCase())) removePath(path.join(__dirname, "desktop", "apps", app.appId));
  });
  removePath(path.join(__dirname, "desktop", "com.hyadeos.twm.html"));
  removePath(path.join(__dirname, "desktop", LEGACY_TWM_FILE));
  const assetsDir = path.join(__dirname, "desktop", "assets");
  try {
    fs.readdirSync(assetsDir)
      .filter(file => /^(icon|shot)_.+\.(png|jpg|webp)$/.test(file) || /\.user\.png$/.test(file) || LIVE_WALLPAPER_PATTERN.test(file))
      .forEach(file => removePath(path.join(assetsDir, file)));
  } catch (e) { errors.push("assets: " + e.message); }

  config = withDefaults(kept);
  saveConfig();
  // The copies of the old configuration hold the old name, email and password hash.
  for (const suffix of [".bak", ".broken", ".before-restore"]) removePath(configFile + suffix);
  writeKeyring([]);
  users.ensureHome(null);
  Object.keys(ruleLastRun).forEach(id => delete ruleLastRun[id]);
  Object.keys(batteryRuleState).forEach(id => delete batteryRuleState[id]);
  startupRulesRun.clear();
  pendingRuleNotifications.length = 0;
  scheduleDailyEmail();
  if (errors.length) console.error("Erase warnings:", errors);
  return errors;
}

app.post("/api/recovery/wipe", async (req, res) => {
  if (!(await confirmPassword(res, req.body?.password))) return;
  // The computer stays locked until someone proves they know the old password. Without one there is nothing to ask.
  const { passwordHash, allowFlashing } = config;
  const warnings = await eraseUserData({ passwordHash, frpLock: !!passwordHash, allowFlashing: allowFlashing || false });
  res.json({ success: true, warnings });
});

// 3. FRP Verification Endpoint
app.post("/api/system/frp-unlock", async (req, res) => {
  const { type, payload } = req.body;
  
  if (type === "password") {
    if (passwordLockSeconds() > 0) return res.status(429).json(lockedAnswer(passwordLockSeconds()));
    const match = await comparePassword(payload, config.passwordHash);
    if (match) {
      config.frpLock = false;
      config.passwordHash = null; // Cleared for fresh setup
      saveConfig();
      return res.json({ success: true });
    }
    return res.json({ success: false, code: "WRONG_PASSWORD", error: "Incorrect password." });
  } 
  else if (type === "file") {
    // SECURITY (C-04): never rebuild the whole config from an uploaded file. That
    // let a caller set an arbitrary passwordHash and take over the account while
    // bypassing the FRP lock. A recovery file may only prove ownership by carrying
    // the SAME passwordHash already stored; it can never change credentials here.
    try {
      const importedConfig = typeof payload === 'string' ? JSON.parse(payload) : payload;
      if (!importedConfig || typeof importedConfig !== 'object' ||
          !config.passwordHash ||
          importedConfig.passwordHash !== config.passwordHash) {
        return res.json({ success: false, error: "Invalid credentials file." });
      }
      config.frpLock = false;
      saveConfig();
      return res.json({ success: true });
    } catch (e) {
      return res.json({ success: false, error: "Invalid credentials file." });
    }
  }
  res.status(400).json({ success: false, error: "Unknown unlock method." });
});

// 4. Recovery Debug Terminal Endpoint
app.post("/api/recovery/debug", async (req, res) => {
  // SECURITY (C-01): this route runs arbitrary shell commands. It was previously
  // gated only by the `allowFlashing` flag, which an unauthenticated caller could
  // turn on by itself (see C-03). It now requires BOTH the flag AND the account
  // password, and the flag is off by default (config.json).
  if (!config.allowFlashing) {
    return res.status(403).json({ error: "locked", message: "Flashing/Debug is disabled in Functions Lab." });
  }
  if (!config.passwordHash) {
    return res.status(403).json({ error: "locked", message: "Set a password before using the debug terminal." });
  }
  const match = await comparePassword(String(req.body.password || ""), config.passwordHash);
  if (!match) {
    return res.status(403).json({ error: "unauthorized", message: "Invalid password." });
  }
  if (typeof req.body.command !== "string" || !req.body.command.trim()) {
    return res.status(400).json({ error: "bad-request", message: "No command provided." });
  }

  exec(req.body.command, (err, stdout, stderr) => {
    res.json({
      success: !err,
      output: stdout || stderr || (err ? err.message : "")
    });
  });
});


// --- UPDATE CHANNELS ---
function getUpdateChannel() {
  const c = (config.updateChannel || "stable").toLowerCase();
  if (c === "beta") return "beta";
  if (c === "insiders") return "insiders";
  return "stable";
}

app.get('/api/system/update-channel', (req, res) => {
  res.json({ channel: getUpdateChannel() });
});

app.post('/api/system/update-channel', (req, res) => {
  if (!config.verified) {
    return res.status(400).json({ success: false, error: "Verify your email in Settings first." });
  }
  const { channel } = req.body;
  if (["stable", "beta", "insiders"].includes(channel)) {
    config.updateChannel = channel;
    saveConfig();
    res.json({ success: true, channel });
  } else {
    res.status(400).json({ success: false, error: "Invalid channel" });
  }
});

// --- EMAIL VERIFICATION ---
app.post("/api/email/send-code", async (req, res) => {
  const email = String(req.body.email || config.email || "").trim();
  if (!isValidEmail(email)) return res.status(400).json({ success: false, error: "Invalid email address." });
  const result = await sendCodeEmail("verify", email);
  if (!result.ok) return res.status(result.status).json({ success: false, error: result.error, retryAfter: result.retryAfter });
  res.json({ success: true, message: "Code sent to " + email });
});

app.post("/api/email/verify-code", async (req, res) => {
  const email = String(req.body.email || "").trim();
  if (!isValidEmail(email)) return res.status(400).json({ success: false, error: "Invalid email address." });
  const result = await checkCode("verify", email, req.body.code);
  if (!result.ok) return res.status(400).json({ success: false, error: result.error });
  // Activation: the device is bound once an email is verified; the date is kept until that email changes.
  if (!config.verified || !config.activatedAt || (config.email || "").toLowerCase() !== email.toLowerCase()) config.activatedAt = new Date().toISOString();
  config.email = email;
  config.verified = true;
  config.mailToken = result.token || null;
  saveConfig();
  res.json({ success: true, message: "Email verified!", activatedAt: config.activatedAt });
});

// --- LEGAL (setup: "I accept the License and the Terms of use") ---
// Records which version of the legal documents (desktop/legal/) was accepted and when.
const LEGAL_VERSION = "2026-11-25";
app.post("/api/legal/accept", requireAuthJson, (req, res) => {
  if (String(req.body?.version || "") !== LEGAL_VERSION) return res.status(400).json({ success: false, error: "Unknown document version." });
  config.legalAccepted = { version: LEGAL_VERSION, at: new Date().toISOString() };
  saveConfig();
  res.json({ success: true, ...config.legalAccepted });
});

// --- ACTIVATION (Settings > About > Activation) ---
// Activated = an email verified through the mail relay is bound to this system's account.
// activatedAt is null for systems verified before the date was recorded.
app.get("/api/activation", requireAuthJson, (req, res) => {
  res.json({
    success: true,
    activated: Boolean(config.verified && config.email),
    email: config.email || "",
    username: config.username || "",
    activatedAt: config.verified && config.activatedAt ? config.activatedAt : null,
    mailAvailable: mail.configured
  });
});

// --- PASSWORD RECOVERY (uses the verified email) ---
app.post("/forgot-password", async (req, res) => {
  const email = String(req.body.email || "").trim();
  if (!isValidEmail(email)) return res.status(400).json({ success: false, error: "Invalid email address." });
  if (!config.verified || !config.email || config.email.toLowerCase() !== email.toLowerCase()) {
    return res.status(400).json({ success: false, error: "This email is not the verified email of this system." });
  }
  const result = await sendCodeEmail("reset", email);
  if (!result.ok) return res.status(result.status).json({ success: false, error: result.error });
  res.json({ success: true });
});

app.post("/reset-password", async (req, res) => {
  const { code, newPassword } = req.body;
  const email = String(req.body.email || "").trim();
  const problem = passwordProblem(newPassword);
  if (problem) return res.status(400).json(problem);
  // Only the email verified on this system can open it: a code for any other address proves nothing about it.
  if (!config.verified || !config.email || config.email.toLowerCase() !== email.toLowerCase()) {
    return res.status(400).json({ success: false, error: "This email is not the verified email of this system." });
  }
  const result = await checkCode("reset", email, code);
  if (!result.ok) return res.status(400).json({ success: false, error: result.error });
  config.passwordHash = await bcrypt.hash(newPassword, 10);
  saveConfig();
  res.json({ success: true });
});

// --- PREFERENCES (daily report email) ---
app.get("/api/preferences", (req, res) => {
  res.json({ sendReports: Boolean(config.sendReports), verified: Boolean(config.verified), email: config.email || "",
    anonymousStats: config.anonymousStats === true });
});

app.post("/api/preferences", (req, res) => {
  const body = req.body || {};
  if (body.anonymousStats !== undefined) {
    if (typeof body.anonymousStats !== "boolean") return res.status(400).json({ success: false, error: "anonymousStats must be true or false." });
    config.anonymousStats = body.anonymousStats;
    if (!config.anonymousStats) delete config.statsLastSent;
  }
  if (body.sendReports !== undefined) {
    const sendReports = Boolean(body.sendReports);
    if (sendReports && !config.verified) {
      return res.status(400).json({ success: false, error: "Verify your email in Settings first." });
    }
    config.sendReports = sendReports;
    scheduleDailyEmail();
  }
  saveConfig();
  if (config.anonymousStats) sendAnonymousStats();
  res.json({ success: true });
});

// --- WEATHER WIDGET ---
// The desktop's pages may only talk to this kernel (connect-src 'self'), so the weather
// widget asks here and the kernel asks Open-Meteo (the same service the Privacy notice
// lists for weather). The desktop only calls this after the user agreed to the external
// service and typed a city. Cached for 15 minutes per city.
const weatherCache = new Map();
app.get("/api/widgets/weather", requireAuthJson, async (req, res) => {
  const city = String(req.query.city || "").trim().slice(0, 80);
  if (!city) return res.status(400).json({ success: false, error: "City missing" });
  const language = /^[a-z]{2}$/.test(String(req.query.lang || "")) ? req.query.lang : "en";
  const cacheKey = `${city.toLowerCase()}|${language}`;
  const cached = weatherCache.get(cacheKey);
  if (cached && Date.now() - cached.at < 15 * 60 * 1000) return res.json(cached.data);
  try {
    const place = await fetch(`https://geocoding-api.open-meteo.com/v1/search?count=1&language=${language}&name=${encodeURIComponent(city)}`,
      { signal: AbortSignal.timeout(8000) }).then(r => r.json());
    const found = place && Array.isArray(place.results) && place.results[0];
    if (!found) return res.status(404).json({ success: false, error: "City not found" });
    const forecast = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${found.latitude}&longitude=${found.longitude}` +
      "&current=temperature_2m,weather_code,is_day&daily=temperature_2m_max,temperature_2m_min&forecast_days=1&timezone=auto",
      { signal: AbortSignal.timeout(8000) }).then(r => r.json());
    const data = {
      success: true,
      place: [found.name, found.admin1, found.country_code].filter(Boolean).join(", "),
      temperature: forecast.current?.temperature_2m, code: forecast.current?.weather_code, isDay: forecast.current?.is_day === 1,
      max: forecast.daily?.temperature_2m_max?.[0], min: forecast.daily?.temperature_2m_min?.[0]
    };
    weatherCache.set(cacheKey, { at: Date.now(), data });
    res.json(data);
  } catch (error) {
    res.status(502).json({ success: false, error: "Weather service not reachable" });
  }
});

// --- ANONYMOUS USAGE COUNT (opt-in) ---
// Only when the owner turned it on (setup or Settings › General). Once a day the kernel
// sends the hyadeOS version and update channel, nothing else: no install id, no name,
// no hardware. The counter (tools/stats-worker) adds 1 to that day's total and does not
// keep the address the request came from. One ping per install per day, so a day's total
// is the number of hyadeOS systems that were on that day.
const STATS_URL = envVar("STATS_URL") || "https://hyadeoss-stats.hyadeoss.workers.dev/ping" /* deployed host: keeps the old spelling */;
let statsSending = false;
async function sendAnonymousStats() {
  if (!STATS_URL || config.anonymousStats !== true || statsSending) return;
  const today = new Date().toISOString().slice(0, 10);
  if (config.statsLastSent === today) return;
  statsSending = true;
  try {
    let version = "unknown";
    try { version = String(JSON.parse(fs.readFileSync(path.join(__dirname, "version.json"), "utf8")).version || version); } catch (e) {}
    const response = await fetch(STATS_URL, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ version: version.slice(0, 32), channel: getUpdateChannel() }),
      signal: AbortSignal.timeout(10000)
    });
    if (response.ok) { config.statsLastSent = today; saveConfig(); }
    else console.warn(`[stats] counter answered ${response.status}; next try in an hour.`);
  } catch (e) { console.warn(`[stats] ping not sent (${e.message}); next try in an hour.`); }
  finally { statsSending = false; }
}
setTimeout(sendAnonymousStats, 60 * 1000);
setInterval(sendAnonymousStats, 60 * 60 * 1000);

app.post("/login", async (req, res) => {
  const { password } = req.body;
  const currentConfig = fs.existsSync(configFile) ? JSON.parse(fs.readFileSync(configFile, "utf8")) : {};
  if (!currentConfig.passwordHash) return res.status(409).send("No password is configured.");
  // Which account: the login screen sends its id; without one it is the owner, as before.
  const account = users.find(typeof req.body.userId === "string" && req.body.userId ? req.body.userId : OWNER_ID);
  if (!account || (!account.passwordHash && !account.guest)) return res.status(401).send("Unknown account.");
  // Parental controls: outside the allowed hours the account cannot sign in.
  const limits = account.admin ? null : users.toPublic(account).limits;
  if (!withinHours(limits)) return res.status(403).send(`This account can sign in from ${limits.from} to ${limits.to}.`);
  if (account.guest) {
    // The guest has no password and always starts from an empty home.
    users.resetGuest();
    issueSession(res, account.id);
    return res.sendFile(path.join(__dirname, "desktop/com.hyadeos.desktop.html"), anyFolder());
  }
  if (typeof password !== "string" || password.length === 0) {
    return res.status(400).send("Password is required.");
  }

  if (passwordLockSeconds(account.id) > 0) return res.status(429).json(lockedAnswer(passwordLockSeconds(account.id)));
  const match = await comparePassword(password, account.passwordHash, account.id);
  if (!match) return res.status(401).send("Incorrect password.");
  users.ensureHome(account);
  issueSession(res, account.id); // A-02: start an authenticated session for subsequent API calls.
  res.sendFile(path.join(__dirname, "desktop/com.hyadeos.desktop.html"), anyFolder());
});

// Personalisation from Settings → Wallpaper & Style. Every field is validated so the
// stored object stays small and can only hold the values the desktop understands.
const DESKTOP_STYLE_SCHEMA = {
  accent: v => /^#[0-9a-f]{6}$/i.test(v) ? v : undefined,
  wallpaperColor: v => /^#[0-9a-f]{6}$/i.test(v) ? v : undefined,
  wallpaperMode: v => ["image", "color", "gradient", "live"].includes(v) ? v : undefined,
  gradient: v => ["aurora", "sunset", "ocean", "forest", "candy", "midnight", "daylight"].includes(v) ? v : undefined,
  parallax: v => typeof v === "boolean" ? v : undefined,
  fit: v => ["cover", "contain", "stretch", "center", "tile"].includes(v) ? v : undefined,
  uiFont: v => ["Poppins", "Inter", "Nunito", "Roboto Slab", "Lora", "JetBrains Mono", "system-ui"].includes(v) ? v : undefined,
  brightness: v => clampNumber(v, 30, 130), saturation: v => clampNumber(v, 0, 200), blur: v => clampNumber(v, 0, 30),
  radius: v => clampNumber(v, 0, 28), glass: v => clampNumber(v, 30, 100), iconScale: v => clampNumber(v, 70, 150),
  nightWarmth: v => clampNumber(v, 10, 60),
  nightSchedule: v => ["off", "sunset", "custom"].includes(v) ? v : undefined,
  nightFrom: v => /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : undefined,
  nightTo: v => /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : undefined,
  dockMagnify: v => typeof v === "boolean" ? v : undefined,
  holidayEggs: v => typeof v === "boolean" ? v : undefined,
  tiling: v => typeof v === "boolean" ? v : undefined,
  tilingGap: v => clampNumber(v, 0, 32)
};
function clampNumber(value, min, max) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : undefined;
}
function cleanDesktopStyle(input) {
  const style = {};
  for (const [key, validate] of Object.entries(DESKTOP_STYLE_SCHEMA)) {
    const value = validate(input?.[key]);
    if (value !== undefined) style[key] = value;
  }
  return style;
}
app.post("/api/desktop-style", (req, res) => {
  const style = cleanDesktopStyle(req.body);
  // Personalisation is per account; the owner's stays where it always was.
  if (req.user && !req.user.owner) users.update(req.user.id, { desktopStyle: style });
  else { config.desktopStyle = style; saveConfig(); }
  res.json({ success: true, desktopStyle: style });
});

app.get("/get-settings", (req, res) => {
  const safe = { ...config };
  safe.hasPassword = !!config.passwordHash; // lets Settings ask for it before destructive actions
  // Third-party Store apps open from their own origin (see THIRD-PARTY APP ISOLATION).
  safe.appsOrigin = APPS_ORIGIN;
  if (Array.isArray(safe.installedApps)) {
    safe.installedApps = safe.installedApps.map(installed => isThirdPartyApp(installed)
      ? { ...installed, isolated: true, url: `${APPS_ORIGIN}/apps/${encodeURIComponent(installed.appId)}/index.html` }
      : installed);
  }
  for (const key of ["passwordHash", "users", "mailToken", "installId"]) delete safe[key];
  if (safe.lastfm) safe.lastfm = { username: safe.lastfm.username }; // the API key stays server-side
  // Who is signed in; another account sees its own name and personalisation, not the owner's.
  safe.currentUser = req.user || users.toPublic(users.find(OWNER_ID));
  if (!safe.currentUser.owner) {
    const account = users.find(safe.currentUser.id);
    safe.username = account.username;
    delete safe.email;
    safe.desktopStyle = account.desktopStyle || {};
  }
  res.json(safe);
});

// SECURITY (C-03): this route is an allowlist, not a denylist. It previously
// copied ANY field that was not explicitly protected into config.json, which let
// an unauthenticated caller flip security flags such as `allowFlashing` or
// `frpLock` and unlock the command-execution routes. Only user-facing preferences
// may be written here; everything else is ignored.
const SAVE_SETTINGS_ALLOWED = new Set([
  "darkMode", "performance", "animations", "developer",
  "sendReports", "wallpaper", "theme", "accentColor", "language", "systemKeys", "bootAnimation"
]);
const BOOT_ANIMATIONS = ["fade", "zoom", "gather", "orbit"]; // "pulse" became "gather"
function cleanPreferences(input) {
  const clean = {};
  for (const [key, value] of Object.entries(input)) {
    if (!SAVE_SETTINGS_ALLOWED.has(key) || !["boolean", "string", "number"].includes(typeof value) || String(value).length > 500) continue;
    if (key === "language" && !isAvailableLanguage(value)) continue;
    if (key === "systemKeys" && typeof value !== "boolean") continue;
    if (key === "bootAnimation" && !BOOT_ANIMATIONS.includes(value)) continue;
    clean[key] = value;
  }
  return clean;
}
app.post("/save-settings", (req, res) => {
  const { username, email, ...extra } = req.body;
  if (username !== undefined || email !== undefined) {
    const cleanName = String(username || "").trim();
    const cleanEmail = String(email || "").trim();
    if (!cleanName || cleanName.length > 50) return res.status(400).json({ success: false, error: "Username must be 1-50 characters." });
    if (!isValidEmail(cleanEmail)) return res.status(400).json({ success: false, error: "Invalid email address." });
    if ((config.email || "").toLowerCase() !== cleanEmail.toLowerCase()) {
      config.verified = false;
      delete config.activatedAt;
      config.sendReports = false;
      scheduleDailyEmail();
    }
    config.username = cleanName;
    config.email = cleanEmail;
  }
  Object.assign(config, cleanPreferences(extra));
  saveConfig();
  res.json({ success: true, message: "Settings saved!" });
});

app.post("/clear-settings", (req, res) => {
  config.username = null;
  config.email = null;
  saveConfig();
  res.json({ success: true, message: "Settings cleared!" });
});

app.post("/set-password", async (req, res) => {
  const { newPassword, currentPassword } = req.body;
  const username = String(req.body.username || "").trim();
  if (!newPassword || !username || username.length > 50) return res.status(400).json({ success: false, error: "Enter a user name and a password." });
  if (!(await confirmPassword(res, currentPassword))) return;
  const problem = passwordProblem(newPassword);
  if (problem) return res.status(400).json(problem);
  const passwordHash = await bcrypt.hash(newPassword, 10);
  config.username = username;
  config.passwordHash = passwordHash;
  saveConfig();
  issueSession(res); // A-02: the user who just set the password is now authenticated.
  res.json({ success: true, message: "Setup complete." });
});

app.post("/clear-password", async (req, res) => {
  if (!(await confirmPassword(res, req.body.currentPassword))) return;
  config.passwordHash = null;
  saveConfig();
  clearSession(res);
  res.json({ success: true, message: "Password removed. You can now sign in without a password." });
});

// --- ACCOUNTS (lib/users.js) ---
// The login screen lists accounts before anyone signs in, like any desktop OS.
app.get("/api/users/login-list", (req, res) => {
  if (!config.passwordHash) return res.json({ success: true, users: [] });
  // Before signing in, only what the login screen shows: no limits.
  res.json({ success: true, users: users.all().map(users.toPublic).map(({ limits, ...user }) => user) });
});
app.get("/api/users/me", (req, res) => res.json({ success: true, user: req.user }));
// The same, as a script pages load before their own: what they keep in the browser's
// storage (recent files, history, tabs) is kept apart per account from the first line.
app.get("/api/users/me.js", (req, res) => {
  res.set({ "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "no-store" });
  const user = req.user || {};
  const data = JSON.stringify({ id: user.id || OWNER_ID, owner: user.owner !== false, admin: user.admin !== false, guest: !!user.guest, limits: user.limits || null }).replace(/</g, "\\u003c");
  res.send(`window.hyadeOSUser = ${data};
window.hyadeOSUserKey = key => window.hyadeOSUser.owner ? key : key + "@" + window.hyadeOSUser.id;
`);
});
app.get("/api/users", requireAuthJson, (req, res) => res.json({ success: true, users: users.all().map(users.toPublic), me: req.user, guestEnabled: config.guestEnabled === true }));
app.get("/api/users/avatar/:id", (req, res) => {
  const account = req.params.id === "me" ? users.find(req.user?.id) : users.find(req.params.id);
  const file = account && users.avatarOf(account);
  res.set("Cache-Control", "no-store");
  res.sendFile(file && fs.existsSync(file) ? file : path.join(__dirname, "desktop", "assets", "avatar.png"), anyFolder());
});
app.post("/api/users/create", async (req, res) => {
  const named = users.validateName(req.body?.username);
  if (named.error) return res.status(400).json({ success: false, error: named.error });
  const password = String(req.body?.password || "");
  const problem = passwordProblem(password);
  if (problem) return res.status(400).json(problem);
  const user = users.create({ username: named.name, passwordHash: await bcrypt.hash(password, 10), admin: !!req.body?.admin });
  res.json({ success: true, user });
});
// The guest account (no password, emptied on sign-out) is switched on and off here.
app.post("/api/users/guest", (req, res) => {
  users.setGuest(req.body?.enabled === true);
  res.json({ success: true, enabled: req.body?.enabled === true });
});
// Parental controls for a standard account (or the guest): blocked apps and allowed hours.
app.post("/api/users/limits", (req, res) => {
  const account = users.find(req.body?.id);
  if (!account) return res.status(404).json({ success: false, error: "Unknown account." });
  if (account.admin) return res.status(400).json({ success: false, error: "Administrators have no limits. Make the account standard first." });
  const user = users.setLimits(account.id, req.body?.limits);
  res.json({ success: true, user: users.toPublic(user) });
});
app.post("/api/users/update", (req, res) => {
  const account = users.find(req.body?.id);
  if (!account) return res.status(404).json({ success: false, error: "Unknown account." });
  if (account.guest) return res.status(400).json({ success: false, error: "The guest account cannot be changed: turn it off and on instead." });
  if (account.owner) return res.status(403).json({ success: false, error: "The owner account is always an administrator. Change its name from your account page." });
  const patch = {};
  if (req.body.username !== undefined) {
    const named = users.validateName(req.body.username, account.id);
    if (named.error) return res.status(400).json({ success: false, error: named.error });
    patch.username = named.name;
  }
  if (req.body.admin !== undefined) {
    if (!req.body.admin && account.admin && users.adminCount() <= 1) return res.status(400).json({ success: false, error: "Keep at least one administrator." });
    patch.admin = !!req.body.admin;
  }
  res.json({ success: true, user: users.update(account.id, patch) });
});
app.post("/api/users/reset-password", async (req, res) => {
  const account = users.find(req.body?.id);
  if (!account || account.owner) return res.status(400).json({ success: false, error: "Change the owner's password from its own account." });
  if (account.guest) return res.status(400).json({ success: false, error: "The guest account has no password." });
  const password = String(req.body?.password || "");
  const problem = passwordProblem(password);
  if (problem) return res.status(400).json(problem);
  users.update(account.id, { passwordHash: await bcrypt.hash(password, 10) });
  res.json({ success: true });
});
// Anyone can change their own password, knowing the current one.
app.post("/api/users/password", async (req, res) => {
  const account = users.find(req.user?.id);
  if (!account) return res.status(401).json({ success: false, error: "Sign in first." });
  if (!(await confirmPassword(res, req.body?.currentPassword, account))) return;
  const password = String(req.body?.newPassword || "");
  const problem = passwordProblem(password);
  if (problem) return res.status(400).json(problem);
  const hash = await bcrypt.hash(password, 10);
  if (account.owner) { config.passwordHash = hash; saveConfig(); } else users.update(account.id, { passwordHash: hash });
  // The other sessions of this account end with the old password; this one goes on.
  issueSession(res, account.owner ? undefined : account.id);
  res.json({ success: true });
});
// --- PER-ACCOUNT BACKUP (Settings › Your account) ---
// Everything that is one person's, in a plain ZIP: their home folder, notes, profile
// picture and desktop style. Restoring puts it back into the account that is signed in.
const BACKUP_LIMIT = 1024 * 1024 * 1024;
function accountStyle(user) {
  return user.owner ? config.desktopStyle || null : (users.find(user.id) || {}).desktopStyle || null;
}
app.get("/api/users/backup", (req, res) => {
  const account = users.find(req.user?.id) || users.find(OWNER_ID);
  const home = users.homeOf(account);
  const entries = [];
  let total = 0;
  const walk = (dir, prefix) => {
    let items = [];
    try { items = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const item of items) {
      const full = path.join(dir, item.name);
      if (item.isDirectory()) { walk(full, `${prefix}${item.name}/`); continue; }
      if (!item.isFile()) continue;
      total += fs.statSync(full).size;
      if (total > BACKUP_LIMIT) throw Object.assign(new Error("Your files are larger than 1 GB: copy the big ones from Files instead."), { status: 413 });
      entries.push({ name: `home/${prefix}${item.name}`, data: fs.readFileSync(full), date: fs.statSync(full).mtime });
    }
  };
  try { walk(home, ""); }
  catch (error) { return res.status(error.status || 500).json({ success: false, error: error.message }); }
  const notesFile = users.notesFileOf(account);
  if (fs.existsSync(notesFile) && !notesFile.startsWith(home + path.sep)) entries.push({ name: "notes.json", data: fs.readFileSync(notesFile) });
  const avatar = users.avatarOf(account);
  if (fs.existsSync(avatar) && !avatar.startsWith(home + path.sep)) entries.push({ name: "avatar.png", data: fs.readFileSync(avatar) });
  let version = null;
  try { version = JSON.parse(fs.readFileSync(path.join(__dirname, "version.json"), "utf8")).version; } catch {}
  entries.push({ name: "account.json", data: Buffer.from(JSON.stringify({ hyadeOSBackup: 1, username: account.username, exportedAt: new Date().toISOString(), version, desktopStyle: accountStyle(account) }, null, 2)) });
  const stamp = new Date().toISOString().slice(0, 10);
  const safeName = String(account.username).replace(/[^\p{L}\p{N}._-]+/gu, "-");
  res.set({ "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="hyadeOS-backup-${safeName}-${stamp}.zip"`, "Cache-Control": "no-store" });
  res.send(createZip(entries));
});
app.post("/api/users/restore", express.raw({ type: "*/*", limit: BACKUP_LIMIT }), (req, res) => {
  const account = users.find(req.user?.id) || users.find(OWNER_ID);
  let entries;
  try { entries = readZip(Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0)); }
  catch (error) { return res.status(400).json({ success: false, error: "This is not a hyadeOS backup (" + error.message + ")." }); }
  const manifest = entries.find(entry => entry.name === "account.json");
  let info = null;
  try { info = manifest && JSON.parse(manifest.data.toString("utf8")); } catch {}
  if (!info || info.hyadeOSBackup !== 1) return res.status(400).json({ success: false, error: "This is not a hyadeOS backup." });
  const home = path.resolve(users.ensureHome(account));
  let restored = 0;
  for (const entry of entries) {
    if (entry.name.startsWith("home/")) {
      // Only inside this account's home: no "..", no absolute paths.
      const target = path.resolve(home, ...entry.name.slice(5).split("/").filter(part => part && part !== "." && part !== ".."));
      if (target === home || !realInside(home, target)) continue;
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, entry.data);
      restored++;
    } else if (entry.name === "notes.json") {
      writeFileAtomic(users.notesFileOf(account), entry.data);
    } else if (entry.name === "avatar.png") {
      fs.mkdirSync(path.dirname(users.avatarOf(account)), { recursive: true });
      writeFileAtomic(users.avatarOf(account), entry.data);
    }
  }
  if (info.desktopStyle && typeof info.desktopStyle === "object") {
    const style = cleanDesktopStyle(info.desktopStyle);
    if (account.owner) { config.desktopStyle = style; saveConfig(); } else if (!account.guest) users.update(account.id, { desktopStyle: style });
  }
  res.json({ success: true, files: restored, from: info.username, exportedAt: info.exportedAt });
});

app.post("/api/users/delete", (req, res) => {
  const account = users.find(req.body?.id);
  if (!account) return res.status(404).json({ success: false, error: "Unknown account." });
  if (account.owner) return res.status(403).json({ success: false, error: "The owner account cannot be removed." });
  if (account.guest) return res.status(400).json({ success: false, error: "Turn the guest account off instead." });
  if (account.id === req.user?.id) return res.status(400).json({ success: false, error: "You cannot remove the account you are using." });
  users.remove(account.id, { deleteFiles: !!req.body?.deleteFiles });
  res.json({ success: true });
});

// A-02: explicit logout so the desktop can drop the session on sign-out / lock.
app.post("/api/system/logout", (req, res) => {
  endSession(req);
  clearSession(res);
  // Nothing the guest did stays on the computer.
  if (req.user?.guest) users.resetGuest();
  res.json({ success: true });
});

// SECURITY (D-03): per-app tokens are ACCOUNTABILITY, NOT ISOLATION. Apps run as
// same-origin iframes, so any app can POST here asking for ANY appId's token (there is
// no un-spoofable way, over same-origin HTTP, to prove which app is calling). Treat
// `enforceAppPermissions` as "which app is *supposed* to own this endpoint" for logging
// and least-privilege-by-convention — never as a trust boundary against a malicious
// app. Anything that must be safe against a rogue app is instead gated by the account
// PASSWORD at the route itself (see /api/remote/exec, /api/recovery/debug,
// /api/system/factory-reset, /api/system/restore, /clear-password). A real boundary
// would require serving each app from its own origin/partition and binding the token
// to the un-spoofable Origin header — a separate, larger change.
app.post("/api/app/token", (req, res) => {
  const appId = req.body && req.body.appId;
  if (!isValidAppId(appId)) return res.status(400).json({ success: false, error: "Invalid app ID" });
  res.json({ success: true, token: signAppToken(appId) });
});


app.post("/api/system/factory-reset", async (req, res) => {
  // SECURITY (D-02): it cannot be undone, so a valid session alone is not enough: the password is asked again.
  if (!(await confirmPassword(res, req.body?.password))) return;
  const warnings = await eraseUserData({});
  clearSession(res);
  res.json({ success: true, message: "Factory reset complete.", warnings });
});

app.post("/upload-wallpaper", imageUpload.single("wallpaper"), saveUploadedImage(() => path.join(__dirname, "desktop/assets/wallpaper.user.png"), "Wallpaper uploaded!"));

app.get("/api/wallpaper/live", (req, res) => {
  const file = liveWallpaperFiles()[0];
  if (!file) return res.json({ url: null });
  const stat = fs.statSync(path.join(__dirname, "desktop/assets", file));
  res.json({ url: `/desktop/assets/${file}`, type: file.endsWith(".gif") ? "gif" : "video", version: String(stat.mtimeMs) });
});

app.post("/upload-live-wallpaper", (req, res) => {
  liveWallpaperUpload.single("wallpaper")(req, res, error => {
    if (error) {
      if (error.code === "LIMIT_FILE_SIZE") return res.status(413).json({ success: false, code: "TOO_LARGE", params: { mb: 200 }, error: "The file is larger than 200 MB." });
      return res.status(400).json({ success: false, error: error.message });
    }
    if (!req.file) return res.status(400).json({ success: false, error: "Choose an MP4, WebM or GIF file." });
    const extension = LIVE_WALLPAPER_TYPES[req.file.mimetype];
    try {
      removeLiveWallpaper();
      fs.renameSync(req.file.path, path.join(__dirname, "desktop/assets", `wallpaper.live.user.${extension}`));
    } catch (renameError) {
      fs.rmSync(req.file.path, { force: true });
      return res.status(500).json({ success: false, error: renameError.message });
    }
    res.json({ success: true, type: extension === "gif" ? "gif" : "video" });
  });
});

app.post("/api/wallpaper/live/remove", (req, res) => {
  removeLiveWallpaper();
  res.json({ success: true });
});

app.post('/api/system/boot-logo', (req, res, next) => {
  bootLogoUpload.single('bootLogo')(req, res, error => {
    if (error) {
      return next(error);
    }

    if (!req.file) return res.status(400).json({ success: false, code: 'NEED_IMAGE', error: 'Choose a PNG or JPEG image.' });

    const signature = req.file.buffer.subarray(0, 8);
    const isPng = signature.equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    const isJpeg = signature[0] === 0xff && signature[1] === 0xd8 && signature[2] === 0xff;
    if (!isPng && !isJpeg) return res.status(415).json({ success: false, error: 'The selected file is not a valid PNG or JPEG image' });

    const bootLogoPath = path.join(__dirname, 'desktop', 'assets', 'bootlogo.user.png');
    try { writeFileAtomic(bootLogoPath, req.file.buffer); } catch (writeError) { return next(writeError); }
    res.json({ success: true, message: 'Boot logo saved. It will appear the next time hyadeOS starts.' });
  });
});

app.delete('/api/system/boot-logo', (req, res, next) => {
  const bootLogoPath = path.join(__dirname, 'desktop', 'assets', 'bootlogo.user.png');
  fs.unlink(bootLogoPath, error => {
    if (error && error.code !== 'ENOENT') return next(error);
    res.json({ success: true, message: 'Default boot logo restored.' });
  });
});

app.post("/api/system/reset-settings", (req, res) => {
  config.sendReports = false;
  config.email = "";
  config.verified = false;
  delete config.activatedAt;
  ["darkMode", "performance", "animations", "developer", "allowFlashing"].forEach(key => delete config[key]);
  saveConfig();
  scheduleDailyEmail();
  res.json({ success: true, message: "Settings reset." });
});

app.post("/api/system/reset-desktop", (req, res) => {
  const avatarPath = path.join(__dirname, "desktop/assets/avatar.user.png");
  const wallpaperPath = path.join(__dirname, "desktop/assets/wallpaper.user.png");
  if (fs.existsSync(avatarPath)) fs.unlinkSync(avatarPath);
  if (fs.existsSync(wallpaperPath)) fs.unlinkSync(wallpaperPath);
  removeLiveWallpaper();
  res.json({ success: true, message: "Desktop reset." });
});

// --- STORE: CATALOG SOURCES ---
// The Store reads two catalogs. "stable" is always on; "insiders" is an opt-in source of
// early builds (Store › Settings). Sources are additive: an app can be stable-only,
// insiders-only, or exist in both, and then the user picks one build at install.
// Each source is a remote JSON list cached locally, merged with apps published on this
// machine (lib/store-sources.js holds the pure merge logic).
const { STORE_CHANNELS, storeChannel, buildStoreCatalog, isHomeVirtualPath, isInside, sideloadCopyFilter, sideloadLabels } = require("./lib/store-sources");
const STORE_CATALOG_SOURCES = {
  stable: {
    remote: "https://raw.githubusercontent.com/hyadeOSS/store/main/store-catalog.json",
    local: path.join(__dirname, "store-catalog.json")
  },
  insiders: {
    remote: "https://raw.githubusercontent.com/hyadeOSS/store-catalog/main/store-catalog-insiders.json",
    local: path.join(__dirname, "store-catalog-insiders.json")
  }
};
const localCatalogFile = STORE_CATALOG_SOURCES.stable.local;
const insidersEnabled = () => Boolean(config.storeSources && config.storeSources.insiders);

// These come with the system. A catalog can never offer something else under their names.
const BUILT_IN_APP_IDS = new Set(["calculator", "calendar", "explorer", "help", "music", "notes", "pictures", "settings", "store", "terminal", "videoplayer"]);
const isCatalogEntry = entry => !!entry && typeof entry.id === "string" && !BUILT_IN_APP_IDS.has(entry.id.toLowerCase());

// A catalog entry whose repository address lacks ".git" is still a repository (see normalizeRepoUrl).
function withRepoUrl(entry) {
  return typeof entry.repoUrl === "string" ? { ...entry, repoUrl: normalizeRepoUrl(entry.repoUrl) } : entry;
}

function readLocalCatalog(channel) {
  try {
    const data = JSON.parse(fs.readFileSync(STORE_CATALOG_SOURCES[channel].local, "utf8"));
    return Array.isArray(data) ? data.filter(isCatalogEntry).map(withRepoUrl) : [];
  } catch (e) { return []; }
}

function writeLocalCatalog(channel, catalog) {
  writeFileAtomic(STORE_CATALOG_SOURCES[channel].local, JSON.stringify(catalog, null, 2), { mode: 0o644 });
}

// Fetch one source and merge in the apps that only exist locally (published here).
// Offline, the cached copy is used as-is.
async function refreshCatalog(channel) {
  const local = readLocalCatalog(channel);
  try {
    const response = await fetch(STORE_CATALOG_SOURCES[channel].remote);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const remote = await response.json();
    if (!Array.isArray(remote)) throw new Error("Catalog is not a list");
    const catalog = remote.filter(isCatalogEntry).map(withRepoUrl);
    const remoteIds = new Set(catalog.map(a => a.id));
    const localIds = new Set(local.map(a => a.id));
    const addedCount = catalog.filter(a => !localIds.has(a.id)).length;
    local.forEach(a => { if (!remoteIds.has(a.id)) catalog.push(a); });
    writeLocalCatalog(channel, catalog);
    return { ok: true, catalog, addedCount };
  } catch (e) {
    return { ok: false, catalog: local, addedCount: 0, error: e.message };
  }
}

async function loadStoreCatalog({ refresh = true } = {}) {
  const withInsiders = insidersEnabled();
  const [stable, insiders] = await Promise.all([
    refresh ? refreshCatalog("stable").then(r => r.catalog) : readLocalCatalog("stable"),
    withInsiders ? (refresh ? refreshCatalog("insiders").then(r => r.catalog) : readLocalCatalog("insiders")) : null
  ]);
  return buildStoreCatalog(stable, insiders);
}

// The app store is the public software layer of hyadeOS.
// It blends a remote catalog with local packages so the desktop can stay fresh without
// losing custom apps that are built specifically for a branch or device.
app.get("/api/store/catalog", async (req, res) => {
  res.json(await loadStoreCatalog());
});

app.get("/api/store/update", async (req, res) => {
  const channels = insidersEnabled() ? STORE_CHANNELS : ["stable"];
  const results = await Promise.all(channels.map(refreshCatalog));
  if (results.every(r => !r.ok)) return res.status(500).json({ success: false, error: "Failed to fetch remote catalog" });
  res.json({ success: true, addedCount: results.reduce((n, r) => n + r.addedCount, 0) });
});

app.get("/api/store/sources", (req, res) => {
  res.json({ stable: true, insiders: insidersEnabled() });
});

// Administrators only (ADMIN_ONLY_ROUTES): the source decides what every account can install.
app.post("/api/store/sources", (req, res) => {
  config.storeSources = { insiders: req.body && req.body.insiders === true };
  saveConfig();
  res.json({ success: true, stable: true, insiders: insidersEnabled() });
});

// The version each build of a catalog app declares (catalog field, else its repo's
// version.json). The repo is looked up in the catalog, never taken from the request.
app.get("/api/store/app-versions", async (req, res) => {
  const id = String(req.query.id || "");
  const entry = (await loadStoreCatalog({ refresh: false })).find(a => a.id === id);
  if (!entry) return res.status(404).json({ success: false, error: "Unknown app" });
  const versions = {};
  await Promise.all(entry.variants.map(async v => {
    versions[v.channel] = v.version || (isAllowedRepoUrl(v.repoUrl) && /\.git$/.test(v.repoUrl) ? await fetchRepoVersion(v.repoUrl) : null);
  }));
  res.json({ success: true, versions });
});

// --- STORE: SCREENSHOTS ---
// A catalog entry may list its own screenshots. Otherwise they are read from the app's
// GitHub repository: image files in screenshots/ (or .github/screenshots/), sorted by
// name. Results are cached for an hour so browsing doesn't burn the GitHub API quota.
const SCREENSHOT_EXT = /\.(png|jpe?g|webp|gif)$/i;
const screenshotCache = new Map();

async function fetchRepoScreenshots(repoUrl) {
  const source = githubOwnerRepo(repoUrl);
  if (!source) return [];
  const key = `${source.owner}/${source.repo}`.toLowerCase();
  const cached = screenshotCache.get(key);
  if (cached && Date.now() - cached.at < 60 * 60 * 1000) return cached.list;
  let list = [];
  for (const dir of ["screenshots", ".github/screenshots"]) {
    try {
      const r = await fetch(`https://api.github.com/repos/${source.owner}/${source.repo}/contents/${dir}`, {
        headers: { Accept: "application/vnd.github+json", "User-Agent": "hyadeOS-Store" }
      });
      if (!r.ok) continue;
      const items = await r.json();
      if (!Array.isArray(items)) continue;
      list = items
        .filter(item => item && item.type === "file" && SCREENSHOT_EXT.test(item.name) && typeof item.download_url === "string" && /^https:\/\//.test(item.download_url))
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
        .slice(0, 10)
        .map(item => item.download_url);
      if (list.length) break;
    } catch (e) { /* offline: no screenshots */ }
  }
  screenshotCache.set(key, { at: Date.now(), list });
  return list;
}

// ?id= for a catalog app (its build for ?channel=), or ?repoUrl= to preview while submitting.
app.get("/api/store/screenshots", async (req, res) => {
  let repoUrl = "";
  if (req.query.id) {
    const entry = (await loadStoreCatalog({ refresh: false })).find(a => a.id === String(req.query.id));
    if (!entry) return res.status(404).json({ success: false, error: "Unknown app" });
    const variant = entry.variants.find(v => v.channel === storeChannel(req.query.channel)) || entry.variants[0];
    const own = (variant && Array.isArray(variant.screenshots) && variant.screenshots.length && variant.screenshots) || entry.screenshots;
    if (Array.isArray(own) && own.length) {
      return res.json({ success: true, source: "catalog", screenshots: own.filter(u => typeof u === "string").slice(0, 10) });
    }
    repoUrl = (variant && variant.repoUrl) || entry.repoUrl;
  } else {
    repoUrl = String(req.query.repoUrl || "");
  }
  if (!isAllowedRepoUrl(repoUrl)) return res.status(400).json({ success: false, error: "Not a GitHub repository" });
  res.json({ success: true, source: "repo", screenshots: await fetchRepoScreenshots(repoUrl) });
});

// Version-aware upgrade check. For each installed app we compare the version it was
// installed with against the version declared in its repo's version.json (the app
// author's own file, on their git). An app is upgradable only when the repo declares
// a strictly NEWER semantic version — the same rule the system updater uses.
app.get("/api/store/check-upgrades", async (req, res) => {
  const installedApps = config.installedApps || [];
  const upgrades = [];
  for (const app of installedApps) {
    const targetPath = path.join(__dirname, "desktop/apps", app.appId);
    if (!fs.existsSync(targetPath) || !isAllowedRepoUrl(app.repoUrl)) continue;
    const current = app.version || readInstalledAppVersion(app.appId);
    const latest = await fetchRepoVersion(app.repoUrl);
    if (latest && (!current || isNewerVersion(latest, current))) {
      upgrades.push({ appId: app.appId, title: app.title, current: current || "unknown", latest });
    }
  }
  res.json({ success: true, upgrades });
});

// Apply upgrades. Only apps that are git clones from an allowed repo and that actually
// declare a newer version.json are pulled; the recorded version is then refreshed.
app.post("/api/store/do-upgrade", async (req, res) => {
  res.json({ success: true, ...await upgradeInstalledApps() });
});
// Store apps come from GitHub as a ZIP (no Git needed, as on installed hyadeOS), or with
// `git clone` when the ZIP cannot be fetched. The new copy is prepared next to the app and
// only then swapped in, so a failed download never leaves a half-installed app.
function githubOwnerRepo(repoUrl) {
  const match = /^https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/.exec(String(repoUrl || ""));
  return match ? { owner: match[1], repo: match[2] } : null;
}
// Links in a repository arrive as small text files: nothing an app brings can point outside its folder.
const NO_LINKS = ["-c", "core.symlinks=false"];
async function downloadStoreApp(repoUrl, targetPath, onProgress) {
  const stagePath = `${targetPath}.download-${Date.now()}`;
  try { // leftovers of earlier failed installs
    const parent = path.dirname(targetPath), prefix = `${path.basename(targetPath)}.download-`;
    for (const name of fs.readdirSync(parent)) if (name.startsWith(prefix)) fs.rmSync(path.join(parent, name), { recursive: true, force: true });
  } catch (e) { /* best effort */ }
  const source = githubOwnerRepo(repoUrl);
  try {
    if (!source) throw new Error("Not a GitHub repository URL");
    await fetchGithubZip(source.owner, source.repo, stagePath, onProgress, ["main", "master"]);
  } catch (zipError) {
    fs.rmSync(stagePath, { recursive: true, force: true });
    if (zipError.refused) throw zipError; // it arrived and was not acceptable: Git would bring the same files
    console.warn(`[store]: ZIP download of ${repoUrl} failed (${zipError.message}); trying Git.`);
    try {
      await runGit([...NO_LINKS, "clone", "--quiet", "--depth", "1", repoUrl, stagePath], os.tmpdir());
    } catch (gitError) {
      fs.rmSync(stagePath, { recursive: true, force: true });
      throw new Error(gitError.code === "ENOENT" ? zipError.message : `${zipError.message}; Git: ${gitError.message}`);
    }
  }
  swapDir(stagePath, targetPath);
}

async function upgradeInstalledApps() {
  const installedApps = config.installedApps || [];
  let count = 0;
  const updated = [];
  for (const app of installedApps) {
    const targetPath = path.join(__dirname, "desktop/apps", app.appId);
    if (!isValidAppId(app.appId) || isBuiltInAppId(app.appId)) continue;
    if (!fs.existsSync(targetPath) || !isAllowedRepoUrl(app.repoUrl) || !app.repoUrl.endsWith(".git")) continue;
    const current = app.version || readInstalledAppVersion(app.appId);
    const latest = await fetchRepoVersion(app.repoUrl);
    if (!latest || (current && !isNewerVersion(latest, current))) continue;

    let pulled = false;
    if (fs.existsSync(path.join(targetPath, ".git"))) {
      pulled = await new Promise(resolve => {
        // Pull from the pinned origin only; never a URL taken from the request body.
        const child = spawn("git", [...NO_LINKS, "pull", "--ff-only"], { cwd: targetPath, windowsHide: true });
        child.on("error", () => resolve(false));
        child.on("close", code => resolve(code === 0));
      });
    }
    // Installed from a ZIP, or no Git on this PC: download the new version again.
    if (!pulled) pulled = await downloadStoreApp(app.repoUrl, targetPath).then(() => true, error => {
      console.error(`[store]: could not update ${app.appId}:`, error.message);
      return false;
    });
    if (pulled) {
      count++;
      app.version = readInstalledAppVersion(app.appId) || latest;
      updated.push({ appId: app.appId, version: app.version });
    }
  }
  if (count > 0) saveConfig();
  return { count, updated };
}

// Automatic app updates (Store › Settings): a few minutes after start, then every 6 hours.
// What was updated waits in memory until the desktop asks, to show it once.
let autoUpdatedApps = [];
async function autoUpdateApps() {
  if (config.autoUpdateApps !== true) return;
  try {
    const { updated } = await upgradeInstalledApps();
    const titles = new Map((config.installedApps || []).map(app => [app.appId, app.title || app.appId]));
    autoUpdatedApps.push(...updated.map(item => ({ ...item, title: titles.get(item.appId) || item.appId })));
  } catch (error) { console.error("[store]: automatic app update failed:", error.message); }
}
setTimeout(autoUpdateApps, 3 * 60 * 1000).unref();
setInterval(autoUpdateApps, 6 * 60 * 60 * 1000).unref();
app.get("/api/store/auto-update", (req, res) => {
  const updated = autoUpdatedApps;
  if (req.query.take === "1") autoUpdatedApps = [];
  res.json({ success: true, enabled: config.autoUpdateApps === true, updated });
});
app.post("/api/store/auto-update", (req, res) => {
  config.autoUpdateApps = req.body?.enabled === true;
  saveConfig();
  if (config.autoUpdateApps) setTimeout(autoUpdateApps, 1000);
  res.json({ success: true, enabled: config.autoUpdateApps });
});

// What the Store shows on an app's page beyond the catalog: GitHub stars and activity,
// and "what's new" from the app's own version.json. Cached for an hour per repository.
const appInfoCache = new Map();
app.get("/api/store/app-info", async (req, res) => {
  const repoUrl = String(req.query.repo || "");
  if (!isAllowedRepoUrl(repoUrl)) return res.status(400).json({ success: false, error: "Not a GitHub repository" });
  const cached = appInfoCache.get(repoUrl);
  if (cached && Date.now() - cached.at < 60 * 60 * 1000) return res.json(cached.info);
  const info = { success: true, stars: null, updatedAt: null, version: null, changelog: null };
  const match = repoUrl.replace(/\.git$/, "").match(/github\.com\/([\w.-]+)\/([\w.-]+)/);
  if (match) {
    try {
      const response = await fetch(`https://api.github.com/repos/${match[1]}/${match[2]}`, { headers: { "User-Agent": "hyadeOS-Store", Accept: "application/vnd.github+json" } });
      if (response.ok) { const repo = await response.json(); info.stars = repo.stargazers_count; info.updatedAt = repo.pushed_at; }
    } catch {}
  }
  for (const url of getRepoRawUrls(repoUrl, "version.json")) {
    try {
      const response = await fetch(url);
      if (!response.ok) continue;
      const data = JSON.parse(await response.text());
      info.version = typeof data.version === "string" ? data.version.slice(0, 40) : null;
      info.changelog = typeof data.changelog === "string" ? data.changelog.slice(0, 2000) : null;
      break;
    } catch {}
  }
  appInfoCache.set(repoUrl, { at: Date.now(), info });
  res.json(info);
});

// --- STORE: PUBLISHING ---
// Adds an app to this machine's catalog for the chosen source. The ID is the folder the
// app installs into, so it follows the same rule as install (letters, digits, - and _).
// Own upload handler: icons keep the shared naming, screenshots get unique names.
const storePublishUpload = multer({
  limits: IMAGE_UPLOAD_LIMIT,
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, path.join(__dirname, "desktop/assets")),
    filename: (req, file, cb) => {
      const safeId = typeof req.body.id === "string" && req.body.id ? req.body.id.replace(/[^a-zA-Z0-9_-]/g, "") : "app";
      if (file.fieldname === "screenshotFiles") {
        const ext = { "image/jpeg": "jpg", "image/webp": "webp" }[file.mimetype] || "png";
        return cb(null, `shot_${safeId}_${Date.now()}_${crypto.randomBytes(3).toString("hex")}.${ext}`);
      }
      cb(null, `icon_${safeId}_${Date.now()}.png`);
    }
  }),
  fileFilter: (req, file, cb) => cb(null, ["image/png", "image/jpeg"].includes(file.mimetype) || (file.fieldname === "screenshotFiles" && file.mimetype === "image/webp"))
});
app.post("/api/store/publish", storePublishUpload.fields([{ name: "iconFile", maxCount: 1 }, { name: "screenshotFiles", maxCount: 8 }]), (req, res) => {
  const iconFile = req.files && req.files.iconFile && req.files.iconFile[0];
  const shotFiles = (req.files && req.files.screenshotFiles) || [];
  const discardUploads = () => [iconFile, ...shotFiles].forEach(file => { if (file) fs.rm(file.path, { force: true }, () => {}); });
  const fail = (status, body) => { discardUploads(); return res.status(status).json(body); };
  try {
    const field = (name, max) => (typeof req.body[name] === "string" ? req.body[name].trim().slice(0, max) : "");
    const id = field("id", 64);
    const title = field("title", 80);
    const developer = field("developer", 80);
    const desc = field("desc", 4000);
    const repoUrl = field("repoUrl", 500);
    const icon = field("icon", 300);
    const eula = field("eula", 20000);
    const channel = storeChannel(req.body.channel);

    if (!id || !title || !developer || !desc || !repoUrl) {
      return fail(400, { success: false, error: "Missing required fields" });
    }
    if (!isValidAppId(id)) return fail(400, { success: false, field: "id", error: "The ID can only use letters, digits, - and _" });
    if (isBuiltInAppId(id)) return fail(409, { success: false, field: "id", code: "BUILT_IN_APP", params: { app: id }, error: `"${id}" is a built-in app and cannot be replaced` });
    if (!isAllowedRepoUrl(repoUrl)) return fail(400, { success: false, field: "repoUrl", error: "Use an https github.com repository or raw .html link" });

    let iconPath = "📦";
    if (iconFile) iconPath = `/desktop/assets/${iconFile.filename}`;
    else if (icon) iconPath = icon;
    else iconPath = getRawGithubUrl(repoUrl) || "📦";

    const newApp = { id, title, developer, desc, repoUrl: normalizeRepoUrl(repoUrl), icon: iconPath };
    if (eula) newApp.eula = eula;
    // Uploaded screenshots win; without any, the Store reads the repo's screenshots/ folder.
    if (shotFiles.length) newApp.screenshots = shotFiles.map(file => `/desktop/assets/${file.filename}`);

    const catalog = readLocalCatalog(channel).filter(a => a.id !== id);
    catalog.push(newApp);
    writeLocalCatalog(channel, catalog);
    res.json({ success: true, app: { ...newApp, channel } });
  } catch (err) {
    discardUploads();
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post("/api/store/eula", async (req, res) => {
  const { repoUrl } = req.body;
  if (!repoUrl || repoUrl === 'local') return res.json({ eula: null });
  
  const urls = getRawGithubEulaUrls(repoUrl);
  if (urls.length === 0) return res.json({ eula: null });

  try {
    const eulaText = await Promise.any(urls.map(async url => {
      const r = await fetch(url);
      if (!r.ok) throw new Error("Not found");
      return await r.text();
    }));
    res.json({ eula: eulaText });
  } catch (e) {
    res.json({ eula: null }); 
  }
});

const installProgress = {};
function isValidAppId(appId) {
  return typeof appId === 'string' && /^[a-zA-Z0-9_-]+$/.test(appId);
}
// A folder in desktop/apps that the Store did not put there is part of the OS (terminal,
// settings...): publishing or sideloading over it would replace it, so that ID is refused.
function isBuiltInAppId(appId) {
  if (BUILT_IN_APP_IDS.has(String(appId).toLowerCase())) return true;
  if ((config.installedApps || []).some(app => app.appId === appId)) return false;
  return fs.existsSync(path.join(__dirname, "desktop", "apps", appId));
}

app.post("/api/store/install", async (req, res) => {
  // This is the installation pipeline used by the app store.
  // It accepts GitHub repos or direct file URLs, downloads the app bundle, and registers
  // it inside the desktop shell so it behaves like a native hyadeOS app.
  const { appId } = req.body;
  // Shown all over the desktop: a short name, and an emoji or the address of a picture.
  const title = (typeof req.body.title === "string" ? req.body.title.replace(/[\x00-\x1f<>]/g, "").trim().slice(0, 80) : "") || String(appId);
  const icon = typeof req.body.icon === "string" && req.body.icon.length <= 500 && !/[\x00-\x20<>"'`\\]/.test(req.body.icon) ? req.body.icon : "📦";
  const repoUrl = normalizeRepoUrl(req.body.repoUrl);
  const channel = storeChannel(req.body.channel);
  if (!isValidAppId(appId)) return res.status(400).json({ success: false, error: "Invalid app ID" });
  if (isBuiltInAppId(appId)) return res.status(409).json({ success: false, code: "BUILT_IN_APP", params: { app: appId }, error: `"${appId}" is a built-in app and cannot be replaced` });
  // SECURITY (A-07 adjacent): only install from an https github.com URL.
  if (!isAllowedRepoUrl(repoUrl)) {
    return res.status(400).json({ success: false, error: "Only https github.com repository URLs are allowed." });
  }

  installProgress[appId] = { progress: 0, status: 'downloading' };

  let localIconPath = icon;
  if (repoUrl && repoUrl.includes('github.com')) {
    const rawIconUrl = getRawGithubUrl(repoUrl);
    if (rawIconUrl) {
      try {
        let iconRes = await fetch(rawIconUrl);
        if (!iconRes.ok) iconRes = await fetch(rawIconUrl.replace('/main/', '/master/')); 
        if (iconRes.ok) {
          const buffer = await iconRes.arrayBuffer();
          const fileName = `icon_${appId}_${Date.now()}.png`;
          fs.writeFileSync(path.join(__dirname, "desktop/assets", fileName), Buffer.from(buffer));
          localIconPath = `/desktop/assets/${fileName}`;
        }
      } catch (e) {}
    }
  }

  const absolutePath = path.join(__dirname, "desktop/apps", appId);
  const relativeUrl = appId === "tiles" ? "com.hyadeos.twm.html" : `apps/${appId}/index.html`;

  function finishInstall() {
    installProgress[appId] = { progress: 100, status: 'done' };
    
    if (appId === "tiles") {
      try {
        const sourceHtml = path.join(absolutePath, "index.html");
        const targetHtml = path.join(__dirname, "desktop", "com.hyadeos.twm.html");
        if (fs.existsSync(sourceHtml)) fs.copyFileSync(sourceHtml, targetHtml);
        fs.rmSync(path.join(__dirname, "desktop", LEGACY_TWM_FILE), { force: true }); // no duplicate from an older install
      } catch(e) { console.error("Could not copy tiles DE to root."); }
    }

    if (!config.installedApps) config.installedApps = [];
    // Record repoUrl + installed version so the store can offer version.json-based
    // upgrades later (see /api/store/check-upgrades).
    const installedVersion = readInstalledAppVersion(appId);
    // Tiles is a desktop, not an app: it lives in desktop/ only, never in desktop/apps.
    if (appId === "tiles") fs.rmSync(absolutePath, { recursive: true, force: true });
    // Only what the user ticked in the Store and the app's own hyadeos.json declares.
    const grantedPermissions = resolveGrantedPermissions(req.body.grantedPermissions, absolutePath);
    const existing = config.installedApps.find(app => app.appId === appId);
    if (existing) {
      existing.repoUrl = repoUrl;
      existing.channel = channel;
      existing.grantedPermissions = grantedPermissions;
      if (installedVersion) existing.version = installedVersion;
    } else {
      config.installedApps.push({ appId, title, icon: localIconPath, url: relativeUrl, repoUrl, channel, version: installedVersion || null, grantedPermissions });
    }
    saveConfig();
    res.json({ success: true, message: "Installation complete", channel, version: installedVersion || null });
  }

  const isSingleFile = !repoUrl.endsWith(".git");
  
  if (isSingleFile) {
    try {
      const fileRes = await fetch(repoUrl);
      if (!fileRes.ok) throw new Error("Failed to fetch raw file");
      const content = await fileRes.text();
      
      if (!fs.existsSync(absolutePath)) fs.mkdirSync(absolutePath, { recursive: true });
      fs.writeFileSync(path.join(absolutePath, "index.html"), content);
      
      finishInstall();
    } catch (e) {
      installProgress[appId] = { progress: 0, status: 'error' };
      return res.status(500).json({ success: false, error: "Download failed" });
    }
  } else {
    try {
      await downloadStoreApp(repoUrl, absolutePath, (received, total) => {
        if (total) installProgress[appId].progress = Math.round(100 * received / total);
      });
    } catch (error) {
      console.error(`[store]: installing ${appId} failed:`, error.message);
      installProgress[appId] = { progress: 0, status: 'error' };
      return res.status(500).json({ success: false, error: `Installation failed during download: ${String(error.message || error).slice(0, 200)}` });
    }
    finishInstall();
  }
});

// Sideload: install an app from a folder (with an index.html) or a single .html file in
// the administrator's home, e.g. "store add ~/Projects/myapp" in the Terminal. The app is
// recorded with a "local:" source, so it counts as third-party and runs isolated on its
// own origin like any app not published by the hyadeOS team. Administrators only
// (ADMIN_ONLY_ROUTES). The source must be inside the home partition, symbolic links are
// never followed or copied, and the app can only be granted what its own hyadeos.json declares.
app.post("/api/store/sideload", (req, res) => {
  const { appId } = req.body || {};
  if (!isValidAppId(appId) || appId.length > 80) return res.status(400).json({ success: false, error: "Invalid app ID (use letters, digits, - and _)" });
  if (appId === "tiles") return res.status(400).json({ success: false, error: "This ID is reserved" });
  if (isBuiltInAppId(appId)) return res.status(409).json({ success: false, code: "BUILT_IN_APP", params: { app: appId }, error: `"${appId}" is a built-in app and cannot be replaced` });
  const sourcePath = typeof req.body.path === "string" ? req.body.path : "";
  const resolved = resolveVirtualPath(sourcePath);
  if (!resolved || resolved.isReadOnly || !resolved.realPath || !isHomeVirtualPath(path.posix.normalize(sourcePath.replace(/\\/g, "/")))) {
    return res.status(403).json({ success: false, error: "Apps can only be installed from your home partition" });
  }
  let sourceReal, stats;
  try {
    // A link in the home must not lead out of it either.
    sourceReal = fs.realpathSync(resolved.realPath);
    if (!isInside(fs.realpathSync(path.resolve(users.homeOf(users.current()))), sourceReal)) throw Object.assign(new Error("outside"), { code: "OUTSIDE" });
    stats = fs.statSync(sourceReal);
  } catch (e) {
    if (e.code === "OUTSIDE") return res.status(403).json({ success: false, error: "Apps can only be installed from your home partition" });
    return res.status(404).json({ success: false, error: `${sourcePath}: no such file or directory` });
  }
  const target = path.join(__dirname, "desktop", "apps", appId);
  try {
    if (stats.isDirectory()) {
      if (!fs.existsSync(path.join(sourceReal, "index.html"))) return res.status(400).json({ success: false, error: `${sourcePath} has no index.html` });
      if (isInside(sourceReal, target) || isInside(target, sourceReal)) return res.status(400).json({ success: false, error: "Choose a folder that is not the app's own install folder" });
      fs.rmSync(target, { recursive: true, force: true });
      fs.cpSync(sourceReal, target, { recursive: true, filter: sideloadCopyFilter });
    } else {
      if (!/\.html?$/i.test(sourceReal)) return res.status(400).json({ success: false, error: "Choose a folder with an index.html, or an .html file" });
      fs.rmSync(target, { recursive: true, force: true });
      fs.mkdirSync(target, { recursive: true });
      fs.copyFileSync(sourceReal, path.join(target, "index.html"));
    }
  } catch (e) {
    fs.rmSync(target, { recursive: true, force: true });
    return res.status(500).json({ success: false, error: `Could not copy the app: ${e.message}` });
  }
  // An icon.png next to index.html becomes the app icon (copied to the shared assets,
  // since an isolated app's own files are not served on the shell's origin).
  const labels = sideloadLabels(appId, req.body);
  let appIcon = labels.icon || "📦";
  const iconFile = path.join(target, "icon.png");
  if (!labels.icon && fs.existsSync(iconFile)) {
    const fileName = `icon_${appId}_${Date.now()}.png`;
    try { fs.copyFileSync(iconFile, path.join(__dirname, "desktop/assets", fileName)); appIcon = `/desktop/assets/${fileName}`; } catch (e) {}
  }
  const repoUrl = `local:${sourcePath}`.slice(0, 500);
  if (!config.installedApps) config.installedApps = [];
  const existing = config.installedApps.find(app => app.appId === appId);
  const version = readInstalledAppVersion(appId);
  const grantedPermissions = resolveGrantedPermissions(req.body.grantedPermissions, target);
  if (existing) Object.assign(existing, { title: labels.title, icon: appIcon, repoUrl, version: version || null, grantedPermissions });
  else config.installedApps.push({ appId, title: labels.title, icon: appIcon, url: `apps/${appId}/index.html`, repoUrl, version: version || null, grantedPermissions });
  saveConfig();
  res.json({ success: true, app: { appId, title: labels.title, icon: appIcon, url: `apps/${appId}/index.html` }, updated: !!existing });
});

app.post("/api/store/uninstall", (req, res) => {
  const { appId } = req.body;
  if (!isValidAppId(appId)) return res.status(400).json({ success: false, error: "Invalid app ID" });
  const installed = (config.installedApps || []).some(app => app.appId === appId);
  if (isBuiltInAppId(appId) && !installed) return res.status(409).json({ success: false, code: "BUILT_IN_APP", params: { app: appId }, error: `"${appId}" is a built-in app and cannot be replaced` });

  // An app of the system keeps its folder even when an old Store record points at it: only the record goes.
  const targetPath = path.join(__dirname, "desktop/apps", appId);
  if (!isBuiltInAppId(appId)) fs.rmSync(targetPath, { recursive: true, force: true });

  if (appId === "tiles") {
    const rootPath = path.join(__dirname, "desktop", "com.hyadeos.twm.html");
    if (fs.existsSync(rootPath)) fs.unlinkSync(rootPath);
    const legacyPath = path.join(__dirname, "desktop", LEGACY_TWM_FILE);
    if (fs.existsSync(legacyPath)) fs.unlinkSync(legacyPath);
  }

  if (config.installedApps) {
    config.installedApps = config.installedApps.filter(app => app.appId !== appId);
    saveConfig();
  }
  res.json({ success: true, message: "App removed" });
});

const ruleLastRun = {};
const batteryRuleState = {};
const startupRulesRun = new Set();
const pendingRuleNotifications = [];

// --- CALENDAR ---
// Events use "floating" local time (date YYYY-MM-DD, time HH:MM) like the system clock does.
// .ics import/export makes them interoperable with Windows Calendar, Outlook, Google, Apple.
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
// A real calendar date (rejects 2026-02-31, 2026-13-01…).
const isRealDate = value => {
  if (!DATE_RE.test(value || "")) return false;
  const d = new Date(value + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
};
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const CAL_COLORS = ["blue", "green", "red", "orange", "purple", "pink", "teal"];

function cleanEvent(input, existing = {}) {
  const ev = { ...existing };
  if (input.title !== undefined) ev.title = String(input.title).trim().slice(0, 120);
  if (input.notes !== undefined) ev.notes = String(input.notes).slice(0, 2000);
  if (input.location !== undefined) ev.location = String(input.location).trim().slice(0, 200);
  if (input.date !== undefined) ev.date = String(input.date);
  if (input.endDate !== undefined) ev.endDate = input.endDate ? String(input.endDate) : "";
  if (input.allDay !== undefined) ev.allDay = Boolean(input.allDay);
  if (input.start !== undefined) ev.start = input.start ? String(input.start) : "";
  if (input.end !== undefined) ev.end = input.end ? String(input.end) : "";
  if (input.color !== undefined) ev.color = CAL_COLORS.includes(input.color) ? input.color : "blue";
  if (input.reminder !== undefined) {
    const r = Number(input.reminder);
    ev.reminder = Number.isFinite(r) && r >= 0 && r <= 10080 ? Math.round(r) : -1; // minutes before, -1 = none
  }
  if (input.repeat !== undefined) ev.repeat = ["none", "daily", "weekly", "monthly", "yearly"].includes(input.repeat) ? input.repeat : "none";
  // Repeat every N days/weeks/months/years, optionally until a date, minus skipped occurrences.
  if (input.interval !== undefined) { const n = Math.round(Number(input.interval)); ev.interval = n >= 1 && n <= 99 ? n : 1; }
  if (input.until !== undefined) ev.until = input.until ? String(input.until) : "";
  if (input.exdates !== undefined) ev.exdates = Array.isArray(input.exdates) ? [...new Set(input.exdates.map(String).filter(isRealDate))].slice(0, 500) : [];

  if (!ev.title) return { error: "Title is required." };
  if (!isRealDate(ev.date)) return { error: "Invalid date." };
  if (ev.endDate && (!isRealDate(ev.endDate) || ev.endDate < ev.date)) return { error: "End date must be after the start date." };
  if (ev.until && (!isRealDate(ev.until) || ev.until < ev.date)) return { error: "The repeat end date must be after the start date." };
  if (!ev.allDay) {
    if (!TIME_RE.test(ev.start || "")) return { error: "Invalid start time." };
    if (ev.end && !TIME_RE.test(ev.end)) return { error: "Invalid end time." };
    if (ev.end && (!ev.endDate || ev.endDate === ev.date) && ev.end < ev.start) return { error: "End time must be after the start time." };
  } else {
    ev.start = ""; ev.end = "";
  }
  ev.color = ev.color || "blue";
  ev.repeat = ev.repeat || "none";
  if (ev.repeat === "none") { delete ev.interval; delete ev.until; delete ev.exdates; }
  else ev.interval = ev.interval || 1;
  if (ev.reminder === undefined) ev.reminder = ev.allDay ? -1 : 10;
  return { event: ev };
}

app.get("/api/calendar/events", (req, res) => res.json(config.calendarEvents));

app.post("/api/calendar/events", (req, res) => {
  const { event, error } = cleanEvent(req.body || {});
  if (error) return res.status(400).json({ success: false, error });
  event.id = crypto.randomUUID();
  event.created = new Date().toISOString();
  config.calendarEvents.push(event);
  saveConfig();
  res.json({ success: true, event });
});

app.put("/api/calendar/events/:id", (req, res) => {
  const index = config.calendarEvents.findIndex(e => e.id === req.params.id);
  if (index < 0) return res.status(404).json({ success: false, error: "Event not found." });
  const { event, error } = cleanEvent(req.body || {}, config.calendarEvents[index]);
  if (error) return res.status(400).json({ success: false, error });
  config.calendarEvents[index] = event;
  saveConfig();
  res.json({ success: true, event });
});

app.delete("/api/calendar/events/:id", (req, res) => {
  const before = config.calendarEvents.length;
  config.calendarEvents = config.calendarEvents.filter(e => e.id !== req.params.id);
  if (config.calendarEvents.length === before) return res.status(404).json({ success: false, error: "Event not found." });
  saveConfig();
  res.json({ success: true });
});

// iCalendar (RFC 5545) helpers
const icsEscape = s => String(s || "").replace(/\\/g, "\\\\").replace(/\r\n|\r|\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;");
// RFC 5545 line folding at 75 octets, never splitting a UTF-8 character.
function icsFold(line) {
  if (Buffer.byteLength(line) <= 75) return line;
  const out = [];
  let chunk = "", limit = 75;
  for (const ch of line) {
    if (Buffer.byteLength(chunk + ch) > limit) { out.push(chunk); chunk = ""; limit = 74; }
    chunk += ch;
  }
  out.push(chunk);
  return out.join("\r\n ");
}
const compactDate = d => d.replace(/-/g, "");
const { parseIcs, addDays } = require("./lib/calendar-ics");

app.get("/api/calendar/export.ics", (req, res) => {
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//hyadeOS//Calendar//EN", "CALSCALE:GREGORIAN"];
  for (const ev of config.calendarEvents) {
    lines.push("BEGIN:VEVENT", `UID:${ev.uid || ev.id + "@hyadeos"}`, `DTSTAMP:${stamp}`, `SUMMARY:${icsEscape(ev.title)}`);
    if (ev.allDay) {
      lines.push(`DTSTART;VALUE=DATE:${compactDate(ev.date)}`, `DTEND;VALUE=DATE:${compactDate(addDays(ev.endDate || ev.date, 1))}`);
    } else {
      lines.push(`DTSTART:${compactDate(ev.date)}T${ev.start.replace(":", "")}00`);
      if (ev.end) lines.push(`DTEND:${compactDate(ev.endDate || ev.date)}T${ev.end.replace(":", "")}00`);
    }
    if (ev.location) lines.push(`LOCATION:${icsEscape(ev.location)}`);
    if (ev.notes) lines.push(`DESCRIPTION:${icsEscape(ev.notes)}`);
    if (ev.repeat && ev.repeat !== "none") {
      let rule = `RRULE:FREQ=${ev.repeat.toUpperCase()}`;
      if (ev.interval > 1) rule += `;INTERVAL=${ev.interval}`;
      if (ev.until) rule += `;UNTIL=${compactDate(ev.until)}${ev.allDay ? "" : "T235959"}`;
      lines.push(rule);
      for (const ex of ev.exdates || []) {
        lines.push(ev.allDay ? `EXDATE;VALUE=DATE:${compactDate(ex)}` : `EXDATE:${compactDate(ex)}T${ev.start.replace(":", "")}00`);
      }
    }
    if (ev.reminder >= 0) lines.push("BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${icsEscape(ev.title)}`, `TRIGGER:-PT${ev.reminder}M`, "END:VALARM");
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  res.set("Content-Type", "text/calendar; charset=utf-8");
  res.set("Content-Disposition", 'attachment; filename="hyadeOS-calendar.ics"');
  res.send(lines.map(icsFold).join("\r\n") + "\r\n");
});

app.post("/api/calendar/import", express.text({ type: "*/*", limit: "5mb" }), (req, res) => {
  const text = typeof req.body === "string" ? req.body : "";
  if (!text.includes("BEGIN:VCALENDAR")) return res.status(400).json({ success: false, error: "This is not a valid .ics calendar file." });
  // Events made here are exported as "<id>@hyadeos": treat those as already present too.
  const knownUids = new Set(config.calendarEvents.flatMap(e => [e.uid, e.id + "@hyadeos"]).filter(Boolean));
  const found = parseIcs(text, { knownUids });
  let { skipped } = found, imported = 0;
  for (const input of found.events) {
    const { event } = cleanEvent(input);
    if (!event) { skipped++; continue; }
    event.id = crypto.randomUUID();
    event.created = new Date().toISOString();
    if (input.uid) event.uid = input.uid;
    config.calendarEvents.push(event);
    imported++;
  }
  saveConfig();
  // simplified: rules this calendar does not have ("the second Tuesday"), kept as a simpler repeat.
  res.json({ success: true, imported, skipped, simplified: found.simplified });
});

app.get("/api/rules", (req, res) => { res.json(Array.isArray(config.rules) ? config.rules : []); });
app.get("/api/rules/enabled", (req, res) => { res.json({ enabled: config.rulesEnabled !== false }); });

app.post("/api/rules/enabled", (req, res) => {
  if (typeof req.body.enabled !== "boolean") return res.status(400).json({ success: false, error: "enabled must be a boolean" });
  config.rulesEnabled = req.body.enabled;
  saveConfig();
  res.json({ success: true, enabled: config.rulesEnabled });
});

app.post("/api/rules/save", (req, res) => {
  if (!Array.isArray(req.body.rules)) return res.status(400).json({ success: false, error: "rules must be an array" });
  if (req.body.rules.some(rule => !rule || typeof rule !== "object" || Array.isArray(rule))) return res.status(400).json({ success: false, error: "rules must be an array" });
  const ids = new Set(req.body.rules.map(r => r.id));
  Object.keys(ruleLastRun).forEach(id => { if (!ids.has(Number(id))) delete ruleLastRun[id]; });
  Object.keys(batteryRuleState).forEach(id => { if (!ids.has(Number(id))) delete batteryRuleState[id]; });
  startupRulesRun.forEach(id => { if (!ids.has(id)) startupRulesRun.delete(id); });
  config.rules = req.body.rules;
  saveConfig();
  res.json({ success: true });
});

app.post("/api/rules/trigger", (req, res) => {
  const ruleId = Number(req.body.id);
  const rule = config.rules.find(item => Number(item.id) === ruleId);
  if (!rule) return res.status(404).json({ success: false, error: "Rule not found" });
  if (config.rulesEnabled === false || !rule.enabled) return res.json({ success: true, fired: false, retry: true });

  if (req.body.trigger === "battery" && rule.trigger === "battery" && rule.action === "notify") {
    const level = Number(req.body.level);
    const threshold = Number(rule.triggerValue);
    if (!Number.isFinite(level) || level < 0 || level > 100 || !Number.isFinite(threshold)) {
      return res.status(400).json({ success: false, error: "Invalid battery level" });
    }
    const isBelowThreshold = level <= threshold;
    const wasBelowThreshold = batteryRuleState[ruleId] === true;
    batteryRuleState[ruleId] = isBelowThreshold;
    if (isBelowThreshold && !wasBelowThreshold) executeRuleAction(rule.action, rule.actionParams);
    return res.json({ success: true, fired: isBelowThreshold && !wasBelowThreshold });
  }

  if (req.body.trigger === "startup" && rule.trigger === "startup" && rule.action === "launch-app") {
    if (startupRulesRun.has(ruleId)) return res.json({ success: true, fired: false, retry: false });
    const appId = rule.actionParams && rule.actionParams.appId;
    const appIsInstalled = (config.installedApps || []).some(app => app.appId === appId);
    if (!appIsInstalled) return res.status(400).json({ success: false, error: "Startup app is not installed" });
    startupRulesRun.add(ruleId);
    return res.json({ success: true, fired: true, appId });
  }

  res.status(400).json({ success: false, error: "Trigger does not match this rule" });
});

app.get("/api/rules/notifications", (req, res) => {
  res.json(pendingRuleNotifications.splice(0, pendingRuleNotifications.length));
});

function executeRuleAction(action, params) {
  switch (action) {
    case 'notify':
      pendingRuleNotifications.push({
        title: (params && params.title) || 'Rule notification',
        msg: (params && params.message) || 'A rule just fired.',
        icon: (params && params.icon) || '🔔'
      });
      break;
    case 'run':
      // SECURITY (A-06): disabled. This ran an arbitrary shell command stored in a
      // rule, which gave anyone who could save a rule a persistent, cron-triggered
      // code-execution foothold. Automation actions must come from the fixed set
      // handled by the other cases; free-form commands are not allowed.
      console.warn("Rule action 'run' is disabled for security reasons and was ignored.");
      break;
    case 'power-mode': {
      // Only a mode the Control Panel knows; the open desktop is told to read the settings again.
      const checked = validateQuickSetting("powerMode", params && params.mode);
      if (checked.ok) {
        config.quickSettings.powerMode = checked.value;
        saveConfig();
        pendingRuleNotifications.push({ refreshQuickSettings: true });
      }
      break;
    }
    case 'dnd':
      if (params !== undefined) {
        config.quickSettings.dnd = typeof params === 'object' ? !!params.dnd : !!params;
        saveConfig();
        pendingRuleNotifications.push({ refreshQuickSettings: true });
      }
      break;
    case 'shutdown': {
      const bsdShutdown = freebsdSystem ? freebsdSystem.shutdownCommand(1) : null;
      const command = bsdShutdown ? bsdShutdown.command : currentOS === 'win32' ? 'shutdown.exe' : 'shutdown';
      const args = bsdShutdown
        ? bsdShutdown.args
        : currentOS === 'win32'
          ? ['/s', '/t', '60', '/c', 'Scheduled by a hyadeOS rule']
          : ['-h', '+1'];
      // Said only once the system accepted it: a normal user may not be allowed to turn the computer off.
      const announce = done => pendingRuleNotifications.push(done
        ? { code: 'rule-shutdown', title: 'Shutdown scheduled', msg: 'This computer will shut down in one minute. Save your work now.', icon: 'power_settings_new' }
        : { code: 'rule-shutdown-failed', title: 'Shutdown not scheduled', msg: 'A rule tried to turn this computer off, but the system refused.', icon: 'error' });
      const shutdownProcess = spawn(command, args, { stdio: 'ignore' });
      shutdownProcess.once('error', error => { console.error('Rule shutdown error:', error.message); announce(false); });
      // Some versions of shutdown(8) stay running until the time comes: still there after 3 s means it was accepted.
      const accepted = setTimeout(() => { shutdownProcess.removeAllListeners('exit'); announce(true); }, 3000);
      shutdownProcess.once('exit', code => { clearTimeout(accepted); announce(code === 0); });
      shutdownProcess.once('error', () => clearTimeout(accepted));
      break;
    }
  }
}

setInterval(() => {
  if (config.rulesEnabled === false) return;
  const rules = Array.isArray(config.rules) ? config.rules : [];
  const now = new Date();
  const currentHour = now.getHours(), currentMin = now.getMinutes();
  const today = now.getFullYear() + '-' + (now.getMonth() + 1) + '-' + now.getDate();

  rules.forEach(rule => {
    if (!rule || !rule.enabled) return;
    if (rule.trigger === 'time' && /^([01]\d|2[0-3]):[0-5]\d$/.test(rule.triggerValue || '')) {
      const [h, m] = rule.triggerValue.split(':').map(Number);
      if (h === currentHour && m === currentMin) {
        const fireKey = today + ':' + (h * 60 + m);
        if (ruleLastRun[rule.id] !== fireKey) {
          ruleLastRun[rule.id] = fireKey;
          executeRuleAction(rule.action, rule.actionParams);
        }
      }
    }
  });
}, 30000);


// --- SANDBOX VM ENGINE ---
// Each VM lives in sandbox-disks/<vmId>/ (outside the app's own folder, which an app update replaces) with:
//   disk/                 the extracted hyadeOS image (must contain a server.js)
//   snapshots/<id>/disk/  full copies of disk/, plus meta.json { name, createdAt }
// The guest runs as a separate `node` process on its own port. Its options (memory, port,
// env, auto-restart) are sent by the Sandbox app with every start and kept here for restarts.
const net = require("net");
const sandboxBaseDir = path.join(__dirname, "sandbox-disks");
// Where the disks were up to 2.1.61. Moving a folder within a disk is immediate, whatever its size.
(function moveOldSandboxDisks() {
  const old = path.join(__dirname, "desktop/apps/sandbox");
  let names = [];
  try { names = fs.readdirSync(old, { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name); } catch { return; }
  for (const name of names) {
    if (!["disk", "snapshots"].some(part => fs.existsSync(path.join(old, name, part)))) continue;
    try {
      fs.mkdirSync(sandboxBaseDir, { recursive: true });
      if (!fs.existsSync(path.join(sandboxBaseDir, name))) fs.renameSync(path.join(old, name), path.join(sandboxBaseDir, name));
    } catch (error) { console.error(`[sandbox] could not move the disk "${name}":`, error.message); }
  }
})();
// SECURITY (C-06): vmId is used to build filesystem paths and then code is executed
// from the resulting directory. Without validation a value like "../../.." escapes
// the sandbox. Allow only simple identifiers; reject everything else.
function isValidVmId(vmId) {
  return typeof vmId === 'string' && /^[a-zA-Z0-9_-]+$/.test(vmId);
}
const activeVMs = {};   // vmId -> { process, port, config, startedAt, restarts, stopping }
const vmExits = {};     // vmId -> { code, at, crashed } for the last time a guest ended
const vmLogs = {};      // vmId -> { seq, lines: [{ n, t, s, text }] }
const SANDBOX_LOG_LINES = 1000;
const SANDBOX_PORT_FIRST = PORT + 10;
const SANDBOX_RESERVED_PORTS = new Set([PORT, APPS_PORT]);
const SANDBOX_MEMORY_MB = [0, 256, 512, 1024, 2048, 4096, 8192];

const vmDiskDir = vmId => path.join(sandboxBaseDir, vmId, "disk");
const vmSnapshotsDir = vmId => path.join(sandboxBaseDir, vmId, "snapshots");
const psQuote = value => `'${String(value).replace(/'/g, "''")}'`;

function findServerJs(dir) {
  const queue = [dir];
  while (queue.length) {
    const current = queue.shift();
    let entries = [];
    try { entries = fs.readdirSync(current, { withFileTypes: true }); } catch { continue; }
    if (entries.some(entry => entry.isFile() && entry.name === "server.js")) return path.join(current, "server.js");
    queue.push(...entries.filter(entry => entry.isDirectory() && entry.name !== "node_modules").map(entry => path.join(current, entry.name)));
  }
  return null;
}

async function dirSize(dir) {
  let total = 0;
  const stack = [dir];
  while (stack.length) {
    const current = stack.pop();
    let entries;
    try { entries = await fs.promises.readdir(current, { withFileTypes: true }); } catch (e) { continue; }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (entry.isFile()) { try { total += (await fs.promises.stat(full)).size; } catch (e) {} }
    }
  }
  return total;
}

function vmLog(vmId, stream, chunk) {
  const log = vmLogs[vmId] || (vmLogs[vmId] = { seq: 0, lines: [] });
  String(chunk).split(/\r?\n/).forEach(text => {
    if (!text && stream !== 'sys') return;
    log.lines.push({ n: ++log.seq, t: Date.now(), s: stream, text: text.slice(0, 4000) });
  });
  if (log.lines.length > SANDBOX_LOG_LINES) log.lines.splice(0, log.lines.length - SANDBOX_LOG_LINES);
}

function isPortFree(port) {
  return new Promise(resolve => {
    const probe = net.createServer();
    probe.once('error', () => resolve(false));
    probe.once('listening', () => probe.close(() => resolve(true)));
    probe.listen(port);
  });
}

function isPortListening(port) {
  return new Promise(resolve => {
    const socket = net.connect({ port, host: '127.0.0.1' });
    const done = ok => { socket.destroy(); resolve(ok); };
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
    socket.setTimeout(500, () => done(false));
  });
}

const portTakenByVm = (port, exceptVmId) =>
  Object.keys(activeVMs).some(id => id !== exceptVmId && activeVMs[id].port === port);

async function pickSandboxPort(vmId, wanted) {
  if (wanted) {
    if (SANDBOX_RESERVED_PORTS.has(wanted)) throw new Error(`Port ${wanted} is used by hyadeOS itself.`);
    if (portTakenByVm(wanted, vmId)) throw new Error(`Port ${wanted} is already used by another sandbox.`);
    if (!(await isPortFree(wanted))) throw new Error(`Port ${wanted} is already in use on this PC.`);
    return wanted;
  }
  for (let port = SANDBOX_PORT_FIRST; port < SANDBOX_PORT_FIRST + 500; port++) {
    if (SANDBOX_RESERVED_PORTS.has(port) || portTakenByVm(port, vmId)) continue;
    if (await isPortFree(port)) return port;
  }
  throw new Error("No free port was found for the sandbox.");
}

// Only the options the backend can enforce, clamped to sane values.
function normalizeVmConfig(raw) {
  const cfg = raw && typeof raw === 'object' ? raw : {};
  const memoryMB = SANDBOX_MEMORY_MB.includes(Number(cfg.memoryMB)) ? Number(cfg.memoryMB) : 0;
  const port = Number(cfg.port);
  const env = {};
  if (cfg.env && typeof cfg.env === 'object') {
    Object.keys(cfg.env).slice(0, 50).forEach(key => {
      if (/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(key) && key !== 'PORT') env[key] = String(cfg.env[key]).slice(0, 2000);
    });
  }
  return {
    memoryMB,
    port: Number.isInteger(port) && port >= 1024 && port <= 65535 ? port : 0,
    autoRestart: !!cfg.autoRestart,
    env
  };
}

function killVmProcess(vm) {
  if (!vm || !vm.process) return;
  vm.stopping = true;
  const pid = vm.process.pid;
  if (process.platform === 'win32' && pid) {
    // The guest OS starts helpers of its own; take the whole tree down.
    exec(`taskkill /pid ${pid} /T /F`, () => {});
  } else {
    try { vm.process.kill(); } catch (e) {}
  }
}

async function startVm(vmId, config, restarts = 0) {
  const targetServerJs = findServerJs(vmDiskDir(vmId));
  if (!targetServerJs) throw new Error("No system kernel (server.js) found in this virtual disk.");

  const port = await pickSandboxPort(vmId, config.port);
  const vmCwd = path.dirname(targetServerJs);
  const wrapperCode = `
    const http = require('http');
    const originalListen = http.Server.prototype.listen;
    http.Server.prototype.listen = function(...args) {
      if (typeof args[0] === 'number') {
        args[0] = ${port};
      } else if (typeof args[0] === 'object' && args[0] !== null && args[0].port) {
        args[0].port = ${port};
      }
      return originalListen.apply(this, args);
    };
    require('./server.js');
  `;
  fs.writeFileSync(path.join(vmCwd, 'sandbox-wrapper.js'), wrapperCode);

  const args = [];
  if (config.memoryMB) args.push(`--max-old-space-size=${config.memoryMB}`);
  args.push('sandbox-wrapper.js');

  vmLog(vmId, 'sys', `Starting guest on port ${port}${config.memoryMB ? ` with ${config.memoryMB} MB of memory` : ''}…`);
  // The guest does not inherit what this kernel's own launcher told it, above all the token that can stop it.
  const inherited = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/_(SHUTDOWN_TOKEN|BACKEND_INSTANCE_ID|UPDATE_MARKER|APPLY_STAGED)$/.test(key)));
  const p = spawn(process.execPath, args, {
    cwd: vmCwd,
    env: { ...inherited, ...config.env, PORT: String(port), ...envPair('PORT', String(port)), ...envPair('SANDBOX', '1'), ...envPair('SANDBOX_PARENT', `http://127.0.0.1:${PORT} http://localhost:${PORT}`),
      // Guests may be images of older mariowOS releases, which only know this prefix.
      MARIOWOS_PORT: String(port), MARIOWOS_SANDBOX: '1', MARIOWOS_SANDBOX_PARENT: `http://127.0.0.1:${PORT} http://localhost:${PORT}` }
  });
  const vm = { process: p, port, config, startedAt: Date.now(), restarts, stopping: false };
  activeVMs[vmId] = vm;
  delete vmExits[vmId];

  p.stdout.on('data', chunk => vmLog(vmId, 'out', chunk));
  p.stderr.on('data', chunk => vmLog(vmId, 'err', chunk));
  p.on('error', err => vmLog(vmId, 'sys', `Could not start the guest: ${err.message}`));
  p.on('exit', code => {
    if (activeVMs[vmId] === vm) delete activeVMs[vmId];
    const crashed = !vm.stopping && code !== 0;
    vmExits[vmId] = { code, at: Date.now(), crashed };
    vmLog(vmId, 'sys', vm.stopping ? 'Guest shut down.' : `Guest exited with code ${code}.`);
    // Give up after a few quick crashes in a row so a faulty disk can't loop forever.
    const ranLong = Date.now() - vm.startedAt > 60000;
    const nextRestarts = ranLong ? 0 : restarts + 1;
    if (crashed && config.autoRestart && nextRestarts <= 3 && !activeVMs[vmId]) {
      vmLog(vmId, 'sys', `Restarting automatically (${nextRestarts}/3)…`);
      setTimeout(() => {
        if (!activeVMs[vmId]) startVm(vmId, config, nextRestarts).catch(err => vmLog(vmId, 'sys', err.message));
      }, 2000);
    }
  });

  // Wait until the guest actually answers, so the app doesn't show a connection error.
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    if (activeVMs[vmId] !== vm) {
      const tail = (vmLogs[vmId]?.lines || []).filter(l => l.s === 'err').slice(-3).map(l => l.text).join('\n');
      throw new Error(`The guest stopped while booting.${tail ? '\n\n' + tail : ''}`);
    }
    if (await isPortListening(port)) break;
    await new Promise(r => setTimeout(r, 250));
  }
  return vm;
}

function stopVm(vmId) {
  return new Promise(resolve => {
    const vm = activeVMs[vmId];
    if (!vm) return resolve();
    const timer = setTimeout(resolve, 5000);
    vm.process.once('exit', () => { clearTimeout(timer); resolve(); });
    killVmProcess(vm);
  });
}

const sandboxUpload = multer({
  limits: { fileSize: 512 * 1024 * 1024 }, // M-04: VM disk images are large but not unbounded
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      if (!fs.existsSync(sandboxBaseDir)) fs.mkdirSync(sandboxBaseDir, { recursive: true });
      cb(null, sandboxBaseDir);
    },
    filename: (req, file, cb) => cb(null, `temp_${Date.now()}.zip`)
  })
});

// Totals from a zip's central directory, so extraction progress has something to count against.
function zipTotals(zipPath) {
  try {
    const fd = fs.openSync(zipPath, 'r');
    const size = fs.fstatSync(fd).size;
    const tailLen = Math.min(size, 65557);
    const tail = Buffer.alloc(tailLen);
    fs.readSync(fd, tail, 0, tailLen, size - tailLen);
    let eocd = -1;
    for (let i = tailLen - 22; i >= 0; i--) if (tail.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) { fs.closeSync(fd); return null; }
    const cdSize = tail.readUInt32LE(eocd + 12), cdOffset = tail.readUInt32LE(eocd + 16);
    if (cdSize === 0xffffffff || cdOffset === 0xffffffff) { fs.closeSync(fd); return null; } // zip64: skip totals
    const cd = Buffer.alloc(cdSize);
    fs.readSync(fd, cd, 0, cdSize, cdOffset);
    fs.closeSync(fd);
    let files = 0, bytes = 0, p = 0;
    while (p + 46 <= cd.length && cd.readUInt32LE(p) === 0x02014b50) {
      const nameLen = cd.readUInt16LE(p + 28), extraLen = cd.readUInt16LE(p + 30), commentLen = cd.readUInt16LE(p + 32);
      const name = cd.toString('utf8', p + 46, p + 46 + nameLen);
      if (!name.endsWith('/')) { files++; bytes += cd.readUInt32LE(p + 24); }
      p += 46 + nameLen + extraLen + commentLen;
    }
    return { files, bytes };
  } catch (e) { return null; }
}

const sandboxMounts = {}; // vmId -> { name, totals, startedAt, measuring, done, bytes }
const windowsTar = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\Windows', 'System32', 'tar.exe') : null;

function extractZip(zipPath, dest, cb) {
  if (process.platform !== 'win32') {
    return childProcess.execFile("unzip", ["-o", "-q", zipPath, "-d", dest], { maxBuffer: 16 * 1024 * 1024 }, error => {
      if (error?.code !== "ENOENT") return cb(error);
      // Many Linux systems have no unzip. Slower and all in memory, but it works everywhere.
      try {
        for (const entry of readZip(fs.readFileSync(zipPath), { maxBytes: 4 * 1024 * 1024 * 1024 })) {
          const target = path.resolve(dest, entry.name);
          if ((entry.mode & 0o170000) === 0o120000 || !target.startsWith(path.resolve(dest) + path.sep)) continue;
          fs.mkdirSync(path.dirname(target), { recursive: true });
          fs.writeFileSync(target, entry.data, { mode: entry.mode & 0o111 ? 0o755 : 0o644 });
        }
        cb(null);
      } catch (zipError) { cb(zipError); }
    });
  }
  const expand = () => exec(`powershell.exe -nologo -noprofile -command "Expand-Archive -LiteralPath ${psQuote(zipPath)} -DestinationPath ${psQuote(dest)} -Force"`, cb);
  // Windows' own bsdtar reads zips and is many times faster than Expand-Archive.
  if (!fs.existsSync(windowsTar)) return expand();
  const t = spawn(windowsTar, ['-x', '-f', zipPath, '-C', dest]);
  t.on('error', expand);
  t.on('exit', code => code === 0 ? cb(null) : (fs.rmSync(dest, { recursive: true, force: true }), fs.mkdirSync(dest, { recursive: true }), expand()));
}
function packFolder(dir, zipPath, cb) {
  if (process.platform === 'win32') {
    return exec(`powershell.exe -nologo -noprofile -command "Compress-Archive -Path ${psQuote(path.join(dir, '*'))} -DestinationPath ${psQuote(zipPath)} -Force"`, { maxBuffer: 16 * 1024 * 1024 }, cb);
  }
  childProcess.execFile("zip", ["-r", "-q", "-y", zipPath, "."], { cwd: dir, maxBuffer: 16 * 1024 * 1024 }, error => {
    if (error?.code !== "ENOENT") return cb(error);
    try {
      const names = fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile()).map(entry => path.join(entry.parentPath, entry.name));
      fs.writeFileSync(zipPath, createZip(names.map(file => ({ name: path.relative(dir, file), data: fs.readFileSync(file) }))));
      cb(null);
    } catch (zipError) { cb(zipError); }
  });
}

app.get("/api/sandbox/mount-progress", async (req, res) => {
  const vmId = req.query.vmId;
  if (!isValidVmId(vmId)) return res.status(400).json({ success: false, error: "Invalid VM ID." });
  const m = sandboxMounts[vmId];
  if (!m) return res.json({ success: true, active: false });
  if (!m.measuring) {
    m.measuring = true;
    try { m.bytes = await dirSize(vmDiskDir(vmId)); } finally { m.measuring = false; }
  }
  const total = m.totals ? m.totals.bytes : 0;
  res.json({
    success: true, active: true, name: m.name,
    extractedBytes: m.bytes || 0, totalBytes: total, totalFiles: m.totals ? m.totals.files : 0,
    percent: total ? Math.min(99, Math.round((m.bytes || 0) / total * 100)) : null
  });
});

app.post("/api/sandbox/upload", sandboxUpload.single("vmZip"), (req, res) => {
  if (!req.file) return res.status(400).json({ success: false, error: "No file uploaded" });
  
  const vmId = req.body.vmId;
  if (!isValidVmId(vmId)) {
    fs.unlinkSync(req.file.path);
    return res.status(400).json({ success: false, error: "Valid Virtual Machine ID is required." });
  }
  if (activeVMs[vmId] || sandboxMounts[vmId]) {
    fs.unlinkSync(req.file.path);
    return res.status(409).json({ success: false, error: activeVMs[vmId] ? "Shut down the sandbox before mounting another disk." : "A disk is already being mounted." });
  }

  const vmDisk = vmDiskDir(vmId);
  if (fs.existsSync(vmDisk)) fs.rmSync(vmDisk, { recursive: true, force: true });
  fs.mkdirSync(vmDisk, { recursive: true });

  const zipPath = req.file.path;
  sandboxMounts[vmId] = { name: req.file.originalname || 'disk.zip', totals: zipTotals(zipPath), startedAt: Date.now(), bytes: 0 };
  vmLog(vmId, 'sys', `Extracting ${sandboxMounts[vmId].name}…`);

  extractZip(zipPath, vmDisk, err => {
    delete sandboxMounts[vmId];
    if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath); 
    if (err) {
      console.error("Extraction error:", err.message);
      vmLog(vmId, 'sys', `Couldn't extract the disk: ${err.message}`);
      return res.status(500).json({ success: false, error: "Failed to extract zip file. Check the console for details." });
    }
    vmLog(vmId, 'sys', `Mounted ${req.file.originalname || 'a new disk'}.`);
    if (!findServerJs(vmDisk)) {
      return res.json({ success: true, warning: "The disk was mounted, but no server.js was found in it, so it won't boot." });
    }
    res.json({ success: true, message: "VM Disk ready." });
  });
});

app.post("/api/sandbox/start", async (req, res) => {
  const vmId = req.body.vmId;
  if (!isValidVmId(vmId)) return res.status(400).json({ success: false, error: "Invalid VM ID." });
  if (activeVMs[vmId]) return res.json({ success: true, running: true, port: activeVMs[vmId].port });
  try {
    const vm = await startVm(vmId, normalizeVmConfig(req.body.config));
    res.json({ success: true, running: true, port: vm.port });
  } catch (err) {
    vmLog(vmId, 'sys', err.message);
    res.status(400).json({ success: false, error: err.message });
  }
});

app.post("/api/sandbox/restart", async (req, res) => {
  const vmId = req.body.vmId;
  if (!isValidVmId(vmId)) return res.status(400).json({ success: false, error: "Invalid VM ID." });
  const config = req.body.config ? normalizeVmConfig(req.body.config) : (activeVMs[vmId]?.config || normalizeVmConfig({}));
  // Catch a port that can never work before taking the running guest down.
  if (config.port && (SANDBOX_RESERVED_PORTS.has(config.port) || portTakenByVm(config.port, vmId))) {
    return res.status(400).json({ success: false, error: `Port ${config.port} is already used by hyadeOS or another sandbox.` });
  }
  await stopVm(vmId);
  try {
    const vm = await startVm(vmId, config);
    res.json({ success: true, running: true, port: vm.port });
  } catch (err) {
    vmLog(vmId, 'sys', err.message);
    res.status(400).json({ success: false, error: err.message });
  }
});

app.post("/api/sandbox/stop", async (req, res) => {
  const vmId = req.body.vmId;
  if (isValidVmId(vmId)) await stopVm(vmId);
  res.json({ success: true, running: false });
});

app.post("/api/sandbox/delete", async (req, res) => {
  const vmId = req.body.vmId;
  if (!isValidVmId(vmId)) return res.status(400).json({ success: false, error: "Invalid VM ID." });

  await stopVm(vmId);
  delete vmLogs[vmId];
  delete vmExits[vmId];

  const vmFolder = path.join(sandboxBaseDir, vmId);
  if (fs.existsSync(vmFolder)) {
    fs.rmSync(vmFolder, { recursive: true, force: true });
  }

  res.json({ success: true });
});

app.get("/api/sandbox/status", (req, res) => {
  const statusMap = {};
  Object.keys(activeVMs).forEach(id => {
    const vm = activeVMs[id];
    statusMap[id] = { running: true, port: vm.port, startedAt: vm.startedAt, memoryMB: vm.config.memoryMB, pid: vm.process.pid };
  });
  res.json({ active: statusMap, exits: vmExits });
});

app.get("/api/sandbox/logs", (req, res) => {
  const vmId = req.query.vmId;
  if (!isValidVmId(vmId)) return res.status(400).json({ success: false, error: "Invalid VM ID." });
  const after = Number(req.query.after) || 0;
  const log = vmLogs[vmId] || { seq: 0, lines: [] };
  res.json({ success: true, seq: log.seq, lines: log.lines.filter(l => l.n > after) });
});

app.post("/api/sandbox/logs/clear", (req, res) => {
  const vmId = req.body.vmId;
  if (!isValidVmId(vmId)) return res.status(400).json({ success: false, error: "Invalid VM ID." });
  if (vmLogs[vmId]) vmLogs[vmId].lines = [];
  res.json({ success: true });
});

async function listSnapshots(vmId) {
  const dir = vmSnapshotsDir(vmId);
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const id of fs.readdirSync(dir)) {
    if (!isValidVmId(id)) continue;
    let meta = {};
    try { meta = JSON.parse(fs.readFileSync(path.join(dir, id, 'meta.json'), 'utf8')); } catch (e) {}
    out.push({ id, name: meta.name || id, createdAt: meta.createdAt || 0, bytes: meta.bytes || 0 });
  }
  return out.sort((a, b) => b.createdAt - a.createdAt);
}

app.get("/api/sandbox/info", async (req, res) => {
  const vmId = req.query.vmId;
  if (!isValidVmId(vmId)) return res.status(400).json({ success: false, error: "Invalid VM ID." });
  const disk = vmDiskDir(vmId);
  const hasDisk = fs.existsSync(disk);
  res.json({
    success: true,
    hasDisk,
    kernelFound: hasDisk && !!findServerJs(disk),
    diskBytes: hasDisk ? await dirSize(disk) : 0,
    snapshots: await listSnapshots(vmId)
  });
});

app.post("/api/sandbox/snapshot", async (req, res) => {
  const vmId = req.body.vmId;
  if (!isValidVmId(vmId)) return res.status(400).json({ success: false, error: "Invalid VM ID." });
  const disk = vmDiskDir(vmId);
  if (!fs.existsSync(disk)) return res.status(404).json({ success: false, error: "This sandbox has no disk to snapshot." });
  const id = `snap_${Date.now()}`;
  const target = path.join(vmSnapshotsDir(vmId), id);
  try {
    await fs.promises.cp(disk, path.join(target, 'disk'), { recursive: true });
    const name = String(req.body.name || '').trim().slice(0, 80) || new Date().toLocaleString();
    const meta = { name, createdAt: Date.now(), bytes: await dirSize(path.join(target, 'disk')) };
    fs.writeFileSync(path.join(target, 'meta.json'), JSON.stringify(meta));
    vmLog(vmId, 'sys', `Snapshot "${name}" taken.`);
    res.json({ success: true, snapshot: { id, ...meta } });
  } catch (err) {
    fs.rmSync(target, { recursive: true, force: true });
    res.status(500).json({ success: false, error: `Couldn't take the snapshot: ${err.message}` });
  }
});

app.post("/api/sandbox/snapshot/restore", async (req, res) => {
  const { vmId, snapshotId } = req.body;
  if (!isValidVmId(vmId) || !isValidVmId(snapshotId)) return res.status(400).json({ success: false, error: "Invalid ID." });
  if (activeVMs[vmId]) return res.status(409).json({ success: false, error: "Shut down the sandbox before restoring a snapshot." });
  const source = path.join(vmSnapshotsDir(vmId), snapshotId, 'disk');
  if (!fs.existsSync(source)) return res.status(404).json({ success: false, error: "That snapshot doesn't exist anymore." });
  const disk = vmDiskDir(vmId);
  try {
    fs.rmSync(disk, { recursive: true, force: true });
    await fs.promises.cp(source, disk, { recursive: true });
    vmLog(vmId, 'sys', 'Disk restored from a snapshot.');
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: `Couldn't restore the snapshot: ${err.message}` });
  }
});

app.post("/api/sandbox/snapshot/delete", (req, res) => {
  const { vmId, snapshotId } = req.body;
  if (!isValidVmId(vmId) || !isValidVmId(snapshotId)) return res.status(400).json({ success: false, error: "Invalid ID." });
  fs.rmSync(path.join(vmSnapshotsDir(vmId), snapshotId), { recursive: true, force: true });
  res.json({ success: true });
});

app.get("/api/sandbox/export", (req, res) => {
  const vmId = req.query.vmId;
  if (!isValidVmId(vmId)) return res.status(400).json({ success: false, error: "Invalid VM ID." });
  const disk = vmDiskDir(vmId);
  if (!fs.existsSync(disk)) return res.status(404).json({ success: false, error: "This sandbox has no disk." });
  const zipPath = path.join(os.tmpdir(), `hyadeos-sandbox-${vmId}-${Date.now()}.zip`);
  packFolder(disk, zipPath, err => {
    if (err || !fs.existsSync(zipPath)) return res.status(500).json({ success: false, error: "Couldn't export the disk." });
    const name = String(req.query.name || vmId).replace(/[^\w .-]/g, '').trim() || vmId;
    res.download(zipPath, `${name}.zip`, anyFolder(), () => fs.rm(zipPath, { force: true }, () => {}));
  });
});

// --- SYSTEM & OTA UPDATES ---
let systemUpdateInProgress = false;

function runGit(args, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn("git", args, { cwd, windowsHide: true });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", chunk => { stdout += chunk.toString(); });
    child.stderr.on("data", chunk => { stderr += chunk.toString(); });
    child.on("error", reject);
    child.on("close", code => {
      if (code === 0) resolve(stdout);
      else reject(new Error(stderr.trim() || `git exited with code ${code}`));
    });
  });
}

function validateStagedServer(filePath) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--check", filePath], { windowsHide: true });
    let stderr = "";
    child.stderr.on("data", chunk => { stderr += chunk.toString(); });
    child.on("error", reject);
    child.on("close", code => {
      if (code === 0) resolve();
      else reject(new Error(stderr.trim() || "Staged server.js failed its syntax check"));
    });
  });
}

const { matchesGitBlob, validateStagedRuntime, verifyReleaseSignature } = require("./lib/update-checks");

// A release comes as a Git clone or, on PCs without Git, as a ZIP (lib/release-zip.js).
// Both end in the same file list, so every check below applies to both.
const stagedZipIndexes = new Map();
function readStagedIndex(stagePath) {
  if (stagedZipIndexes.has(stagePath)) return Promise.resolve(stagedZipIndexes.get(stagePath));
  // A downloaded (staged) update is installed by a later process: its ZIP index was saved next to it.
  try {
    const saved = fs.readFileSync(stagePath + ".index", "utf8");
    stagedZipIndexes.set(stagePath, saved);
    return Promise.resolve(saved);
  } catch (e) { /* a Git clone: ask Git */ }
  return runGit(["-C", stagePath, "ls-files", "-s", "-z"], stagePath);
}

// Download a release of github.com/hyadeOSS/<repo> into stagePath: the ZIP first, Git if
// the ZIP cannot be fetched (an older GitHub mirror, a proxy that blocks codeload).
// A GitHub repository's main (or master) branch as files in stagePath, without Git.
// Returns the staged file index (`git ls-files -s -z` format, see lib/release-zip.js).
// An error with `refused` means it was downloaded but must not be used: no other way of fetching it helps.
async function fetchGithubZip(owner, repo, stagePath, onProgress, branches = ["main"]) {
  let lastError;
  for (const branch of branches) {
    let buffer;
    try { buffer = await downloadReleaseZip(releaseZipUrl(owner, repo, branch), { onProgress }); }
    catch (error) { lastError = error; continue; }
    try {
      fs.mkdirSync(stagePath, { recursive: true, mode: 0o700 });
      return stageReleaseZip(buffer, stagePath);
    } catch (error) {
      removeQuietly(stagePath);
      throw Object.assign(error, { refused: true });
    }
  }
  throw lastError;
}

async function fetchRelease(repo, stagePath, onProgress) {
  try {
    stagedZipIndexes.set(stagePath, await fetchGithubZip("hyadeOSS", repo, stagePath, onProgress));
    return "zip";
  } catch (zipError) {
    removeQuietly(stagePath);
    stagedZipIndexes.delete(stagePath);
    if (zipError.refused) throw zipError;
    console.warn(`[update] ZIP download of ${repo} failed (${zipError.message}); trying Git.`);
    try {
      await runGit([...NO_LINKS, "clone", "--quiet", "--depth", "1", "--branch", "main", `https://github.com/hyadeOSS/${repo}.git`, stagePath], os.tmpdir());
      return "git";
    } catch (gitError) {
      throw new Error(gitError.code === "ENOENT" ? zipError.message : `${zipError.message}; Git: ${gitError.message}`);
    }
  }
}
// Removing a folder can fail on Windows (a scanner or Explorer holds a file, a Git file is read-only): that
// must never decide whether an update works. It retries briefly, then only logs.
function removeQuietly(target) {
  try { fs.rmSync(target, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); return true; }
  catch (error) { console.warn(`[update] could not remove ${target}: ${error.message}`); return false; }
}
function forgetStagedRelease(stagePath) {
  stagedZipIndexes.delete(stagePath);
  removeQuietly(stagePath + ".index");
  removeQuietly(stagePath);
}

function getStagedUpdateFiles(stagePath) {
  const index = readStagedIndex(stagePath);
  return index.then(output => {
    const entries = output.split("\0").filter(Boolean).map(record => {
      const separator = record.indexOf("\t");
      if (separator < 0) throw new Error("Invalid Git file index entry");
      const [mode, blobHash, stage] = record.slice(0, separator).split(" ");
      const relativePath = record.slice(separator + 1).replace(/\\/g, "/");
      const normalizedPath = path.posix.normalize(relativePath);
      if (!relativePath || normalizedPath.startsWith("../") || normalizedPath.startsWith("/") || normalizedPath !== relativePath) {
        throw new Error(`Unsafe update path: ${relativePath}`);
      }
      if (relativePath.split("/").some(segment =>
        /[<>:"|?*\x00-\x1f]/.test(segment) || /[. ]$/.test(segment) ||
        /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(segment)
      )) {
        throw new Error(`Update path is not supported on this system: ${relativePath}`);
      }
      if (!["100644", "100755"].includes(mode) || stage !== "0") {
        throw new Error(`Unsupported update file type: ${relativePath}`);
      }
      const targetPath = path.resolve(__dirname, ...relativePath.split("/"));
      if (targetPath !== __dirname && !targetPath.startsWith(`${__dirname}${path.sep}`)) {
        throw new Error(`Update path escapes the installation: ${relativePath}`);
      }
      return { relativePath, blobHash, mode };
    });

    for (const entry of entries) {
      if (path.posix.basename(entry.relativePath).toLowerCase() === "config.json" ||
          entry.relativePath.toLowerCase() === "sota-installed.json") continue;
      const stagedFile = path.join(stagePath, ...entry.relativePath.split("/"));
      const fileStat = fs.lstatSync(stagedFile);
      if (!fileStat.isFile() || fileStat.isSymbolicLink()) {
        throw new Error(`Update entry is not a regular file: ${entry.relativePath}`);
      }
      const contents = fs.readFileSync(stagedFile);
      if (!matchesGitBlob(contents, entry.blobHash)) {
        throw new Error(`Integrity check failed: ${entry.relativePath}`);
      }
      entry.stagedFile = stagedFile;
      entry.size = contents.length;
    }

    return entries.filter(entry => entry.stagedFile);
  });
}

function validateSotaManifest(manifest) {
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) {
    throw new Error("SOTA version.json must be a flat component-to-version map");
  }
  const names = Object.keys(manifest);
  if (names.length !== SOTA_COMPONENTS.size ||
      names.some(name => !SOTA_COMPONENTS.has(name))) {
    throw new Error("SOTA version.json must include exactly the supported app names and desktop");
  }
  for (const name of SOTA_COMPONENTS) {
    if (typeof manifest[name] !== "string" ||
        !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(manifest[name])) {
      throw new Error(`Invalid SOTA version for ${name}`);
    }
  }
  return manifest;
}

// sota-installed.json is local state: neither the repository nor an update ships it, so a fresh install has
// none. Returns null then ("no app versions recorded yet"), which is not an error.
function readInstalledSotaVersions() {
  const installedPath = path.join(__dirname, "sota-installed.json");
  let text;
  try { text = fs.readFileSync(installedPath, "utf8"); }
  catch (error) { if (error.code === "ENOENT") return null; throw error; }
  return validateSotaManifest(JSON.parse(text));
}

async function fetchSotaManifest() {
  const response = await fetch(SOTA_VERSION_URL, {
    headers: {
      Accept: "application/vnd.github+json",
      "Cache-Control": "no-cache",
      "User-Agent": "hyadeOS-SOTA-Updater"
    },
    cache: "no-store"
  });
  if (!response.ok) throw new Error(`SOTA manifest request failed (${response.status})`);
  const payload = await response.json();
  if (payload && payload.encoding === "base64" && typeof payload.content === "string") {
    const contents = Buffer.from(payload.content.replace(/\s/g, ""), "base64");
    const blobHash = crypto.createHash("sha1")
      .update(`blob ${contents.length}\0`)
      .update(contents)
      .digest("hex");
    if (typeof payload.sha !== "string" || payload.sha !== blobHash) {
      throw new Error("SOTA manifest integrity check failed");
    }
    return validateSotaManifest(JSON.parse(contents.toString("utf8")));
  }
  return validateSotaManifest(payload);
}

function getStagedSotaFiles(stagePath) {
  return readStagedIndex(stagePath).then(output => {
    const targetPaths = new Set();
    const entries = output.split("\0").filter(Boolean).map(record => {
      const separator = record.indexOf("\t");
      if (separator < 0) throw new Error("Invalid SOTA Git file index entry");
      const [mode, blobHash, stage] = record.slice(0, separator).split(" ");
      const relativePath = record.slice(separator + 1).replace(/\\/g, "/");
      const normalizedPath = path.posix.normalize(relativePath);
      if (!relativePath || normalizedPath.startsWith("../") ||
          normalizedPath.startsWith("/") || normalizedPath !== relativePath) {
        throw new Error(`Unsafe SOTA path: ${relativePath}`);
      }
      if (relativePath.split("/").some(segment =>
        /[<>:"|?*\x00-\x1f]/.test(segment) || /[. ]$/.test(segment) ||
        /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(segment)
      )) {
        throw new Error(`SOTA path is not supported on this system: ${relativePath}`);
      }
      if (!["100644", "100755"].includes(mode) || stage !== "0") {
        throw new Error(`Unsupported SOTA file type: ${relativePath}`);
      }

      if (relativePath === "version.json" || relativePath === "README.md" ||
          relativePath === "LICENSE" || relativePath === "LICENSE.txt") {
        if (relativePath === "version.json") {
          if (mode !== "100644" || stage !== "0") throw new Error("Invalid SOTA version.json index entry");
          const manifestFile = path.join(stagePath, "version.json");
          const stat = fs.lstatSync(manifestFile);
          if (!stat.isFile() || stat.isSymbolicLink()) throw new Error("SOTA version.json must be a regular file");
          const contents = fs.readFileSync(manifestFile);
          if (!matchesGitBlob(contents, blobHash)) {
            throw new Error("SOTA version.json integrity check failed");
          }
          validateSotaManifest(JSON.parse(contents.toString("utf8")));
        }
        return null;
      }

      const segments = relativePath.split("/");
      const component = segments[0];
      const packagePath = segments.slice(1).join("/");
      if (!SOTA_COMPONENTS.has(component) || !packagePath) {
        throw new Error(`Unexpected file in SOTA repository: ${relativePath}`);
      }
      const normalizedPackagePath = packagePath.toLowerCase();
      if (component === "desktop" &&
          (normalizedPackagePath === "apps" || normalizedPackagePath.startsWith("apps/") ||
           normalizedPackagePath === "fallback/apps/feedback" ||
           normalizedPackagePath.startsWith("fallback/apps/feedback/"))) {
        throw new Error(`Desktop SOTA payload overlaps an app package: ${relativePath}`);
      }

      const targetRelativePath = component === "desktop"
        ? `desktop/${packagePath}`
        : component === "feedback"
          ? `desktop/fallback/apps/feedback/${packagePath}`
          : `desktop/apps/${component}/${packagePath}`;
      const targetPath = path.resolve(__dirname, ...targetRelativePath.split("/"));
      if (!targetPath.startsWith(`${path.join(__dirname, "desktop")}${path.sep}`)) {
        throw new Error(`SOTA path escapes the desktop installation: ${relativePath}`);
      }
      const targetKey = targetRelativePath.toLowerCase();
      if (targetPaths.has(targetKey)) throw new Error(`Duplicate SOTA target path: ${relativePath}`);
      targetPaths.add(targetKey);
      return { relativePath: targetRelativePath, sourcePath: relativePath, blobHash, mode };
    }).filter(Boolean);

    for (const entry of entries) {
      if (path.posix.basename(entry.sourcePath).toLowerCase() === "config.json") continue;
      const stagedFile = path.join(stagePath, ...entry.sourcePath.split("/"));
      const stat = fs.lstatSync(stagedFile);
      if (!stat.isFile() || stat.isSymbolicLink()) {
        throw new Error(`SOTA entry is not a regular file: ${entry.sourcePath}`);
      }
      const contents = fs.readFileSync(stagedFile);
      if (!matchesGitBlob(contents, entry.blobHash)) {
        throw new Error(`SOTA integrity check failed: ${entry.sourcePath}`);
      }
      entry.stagedFile = stagedFile;
    }
    return entries.filter(entry => entry.stagedFile &&
      path.posix.basename(entry.sourcePath).toLowerCase() !== "config.json");
  });
}

function ensureSafeUpdateParent(relativePath, createdDirectories) {
  const segments = relativePath.split("/");
  segments.pop();
  let currentPath = __dirname;
  for (const segment of segments) {
    currentPath = path.join(currentPath, segment);
    if (fs.existsSync(currentPath)) {
      const stat = fs.lstatSync(currentPath);
      if (!stat.isDirectory() || stat.isSymbolicLink()) {
        throw new Error(`Unsafe update directory: ${segment}`);
      }
    } else {
      fs.mkdirSync(currentPath);
      createdDirectories.push(currentPath);
    }
  }
}

// Local/runtime files that an update must never overwrite (they may also be locked on Windows, e.g. the open log)
const UPDATE_PROTECTED_FILES = new Set(["config.json", "keys.json", "session.key", "spotify-token.json", ".env", "boot-mode.json"]);
function isUpdateProtectedFile(relativePath) {
  return /\.log$/i.test(relativePath) || UPDATE_PROTECTED_FILES.has(relativePath);
}

// --- FILES A RELEASE NO LONGER HAS ---
// The list of files the last update installed is kept next to them; what the next release lacks is removed.
const SYSTEM_FILES_LIST = path.join(__dirname, SYSTEM_FILES_NAME);
function readSystemFileList() {
  try { const list = JSON.parse(fs.readFileSync(SYSTEM_FILES_LIST, "utf8")); return Array.isArray(list) ? list : []; } catch (e) { return []; }
}
// Never what belongs to a person or to an installed app, whatever a list says.
function removedSystemFiles(before, now) {
  const kept = new Set(now);
  const storeApps = (config.installedApps || []).map(app => app.appId).filter(id => !BUILT_IN_APP_IDS.has(id));
  return before.filter(file => typeof file === "string" && file && !kept.has(file) && path.posix.normalize(file) === file &&
    !/^(\.\.?\/|\/|desktop\/(home\/|notes-db)|user-homes\/|sandbox-disks\/|\.rollback\/)/.test(file) && !/\.user\./.test(file) &&
    !isUpdateProtectedFile(file) && !storeApps.some(id => file.startsWith(`desktop/apps/${id}/`)) &&
    realInside(__dirname, path.join(__dirname, ...file.split("/"))));
}
function removeSystemFiles(list) {
  for (const file of list) {
    const target = path.join(__dirname, ...file.split("/"));
    try {
      if (!fs.lstatSync(target, { throwIfNoEntry: false })?.isFile()) continue;
      fs.rmSync(target, { force: true });
      removeEmptyParents(__dirname, target);
    } catch (error) { console.warn(`[update] could not remove ${file}: ${error.message}`); }
  }
}
// Updates made by versions up to 2.1.61 left such files behind. They go once this version has proved that it works
// (ten minutes running), because the restore point of that update has no copy of them.
setTimeout(() => {
  if (httpServer) removeSystemFiles(removedSystemFiles(require("./lib/removed-files"), []));
}, 10 * 60 * 1000).unref();

function applyStagedFiles(files, send, initialPercent, finalPercent) {
  const applied = [];
  const createdDirectories = [];
  const regularFiles = files.filter(file => file.relativePath !== "server.js" && !isUpdateProtectedFile(file.relativePath));

  const rollback = () => {
    for (const file of applied.reverse()) {
      if (fs.existsSync(file.targetPath)) fs.rmSync(file.targetPath, { force: true });
      if (file.hadOriginal && fs.existsSync(file.backupPath)) fs.renameSync(file.backupPath, file.targetPath);
    }
    for (const directory of createdDirectories.reverse()) {
      try { fs.rmdirSync(directory); } catch (cleanupError) {
        if (cleanupError.code !== "ENOTEMPTY") throw cleanupError;
      }
    }
  };

  try {
    regularFiles.forEach((file, index) => {
      ensureSafeUpdateParent(file.relativePath, createdDirectories);
      const targetPath = path.join(__dirname, ...file.relativePath.split("/"));
      if (fs.existsSync(targetPath) && fs.statSync(targetPath).isDirectory()) {
        throw new Error(`Update file conflicts with a directory: ${file.relativePath}`);
      }

      const token = `${process.pid}-${Date.now()}-${index}`;
      const temporaryPath = path.join(path.dirname(targetPath), `.${path.basename(targetPath)}.${token}.update`);
      const backupPath = path.join(path.dirname(targetPath), `.${path.basename(targetPath)}.${token}.backup`);
      fs.copyFileSync(file.stagedFile, temporaryPath);
      if (process.platform !== "win32") fs.chmodSync(temporaryPath, file.mode === "100755" ? 0o755 : 0o644);
      const hadOriginal = fs.existsSync(targetPath);
      try {
        if (hadOriginal) fs.renameSync(targetPath, backupPath);
        fs.renameSync(temporaryPath, targetPath);
      } catch (error) {
        if (fs.existsSync(temporaryPath)) fs.rmSync(temporaryPath, { force: true });
        if (hadOriginal && fs.existsSync(backupPath)) fs.renameSync(backupPath, targetPath);
        throw error;
      }
      applied.push({ targetPath, backupPath, hadOriginal });
      if (regularFiles.length) {
        const percent = initialPercent + ((index + 1) / regularFiles.length) * (finalPercent - initialPercent);
        send(Math.floor(percent), `Installing files (${index + 1}/${regularFiles.length})...`);
      }
    });
  } catch (error) {
    rollback();
    throw error;
  }

  return {
    commit() {
      for (const file of applied) {
        if (file.hadOriginal && fs.existsSync(file.backupPath)) {
          try { fs.rmSync(file.backupPath, { force: true }); }
          catch (error) { console.error(`Could not remove update backup ${file.backupPath}:`, error); }
        }
      }
    },
    rollback
  };
}

function launchServerReplacement(stagePath, serverMode) {
  const stagedServer = path.join(stagePath, "server.js");
  const helper = `
    const fs = require("fs");
    const path = require("path");
    const { spawn } = require("child_process");
    const [root, stagedFile, parentPid, stage, mode] = process.argv.slice(1);
    const target = path.join(root, "server.js");
    const backup = path.join(root, ".server.js.update-backup");
    const temporary = path.join(root, ".server.js.update-temp");
    const updateMarker = process.env.HYADEOS_UPDATE_MARKER || process.env.HYADEOSS_UPDATE_MARKER; // HYADEOSS_*: legacy name
    const writeUpdateResult = result => {
      if (!updateMarker) return;
      const markerTemp = updateMarker + ".tmp";
      fs.writeFileSync(markerTemp, JSON.stringify(result));
      fs.renameSync(markerTemp, updateMarker);
    };
    const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
    (async () => {
      let parentExited = false;
      for (let attempt = 0; attempt < 600; attempt++) {
        try { process.kill(Number(parentPid), 0); await delay(100); }
        catch (error) { if (error.code === "ESRCH") { parentExited = true; break; } throw error; }
      }
      if (!parentExited) throw new Error("Timed out waiting for the old server to stop");
      fs.copyFileSync(stagedFile, temporary);
      if (process.platform !== "win32") fs.chmodSync(temporary, Number(mode) === 0o755 ? 0o755 : 0o644);
      if (fs.existsSync(backup)) fs.rmSync(backup, { force: true });
      if (fs.existsSync(target)) fs.renameSync(target, backup);
      try { fs.renameSync(temporary, target); }
      catch (error) {
        if (fs.existsSync(backup)) fs.renameSync(backup, target);
        throw error;
      }
      // On FreeBSD the service starts the kernel again by itself within seconds; a second copy would only fight for the port.
      const restartedBySystem = async () => {
        if (process.platform !== "freebsd") return false;
        const port = process.env.HYADEOS_PORT || process.env.HYADEOSS_PORT || 3000;
        for (let attempt = 0; attempt < 15; attempt++) {
          await delay(1000);
          try { if ((await fetch("http://127.0.0.1:" + port + "/api/system/health")).ok) return true; } catch (error) { /* not yet */ }
        }
        return false;
      };
      const managed = (process.env.HYADEOS_MANAGED_BACKEND || process.env.HYADEOSS_MANAGED_BACKEND) === "1"; // HYADEOSS_*: legacy name
      if (!managed && process.env.HYADEOS_SUPERVISED !== "1" && !(await restartedBySystem())) {
        const backend = spawn(process.execPath, [target], {
          cwd: root, detached: true, stdio: "ignore", windowsHide: true
        });
        await new Promise((resolve, reject) => {
          backend.once("spawn", resolve);
          backend.once("error", reject);
        });
        backend.unref();
      }
      if (fs.existsSync(backup)) fs.rmSync(backup, { force: true });
      fs.rmSync(stage, { recursive: true, force: true });
      writeUpdateResult({ success: true });
    })().catch(error => {
      let restoreError = null;
      try {
        if (fs.existsSync(temporary)) fs.rmSync(temporary, { force: true });
        if (fs.existsSync(backup) && !fs.existsSync(target)) fs.renameSync(backup, target);
      } catch (failure) { restoreError = failure; }
      const details = error.stack + "\\n" + (restoreError ? "Restore failed: " + restoreError.stack + "\\n" : "");
      try {
        fs.appendFileSync(path.join(root, "update-error.log"), details);
        writeUpdateResult({ success: false, error: error.message });
      } catch (reportError) {
        fs.appendFileSync(path.join(root, "update-error.log"), reportError.stack + "\\n");
      }
      process.exitCode = 1;
    });
  `;
  const helperProcess = spawn(process.execPath, ["-e", helper, __dirname, stagedServer, String(process.pid), stagePath, serverMode], {
    detached: true,
    stdio: "ignore",
    windowsHide: true
  });
  helperProcess.unref();
  return new Promise((resolve, reject) => {
    helperProcess.once("spawn", resolve);
    helperProcess.once("error", reject);
  });
}

// --- ABOUT / BUILD INFO ---
// The build date is the newest modification time of the OS's own files, so the
// About page reports when the system was really last changed instead of a date
// somebody has to remember to edit by hand.
const BUILD_ROOTS = ["server.js", "launcher.js", "preload.js", "boot.html", "desktop", "loginui", "lockscreen", "recovery"];
const BUILD_SKIP_NAMES = new Set(["node_modules", "config.json", "keys.json", "spotify-token.json", "sota-installed.json", "mail-error.log", ".env"]);
const BUILD_CACHE_MS = 60 * 1000;
let buildDateCache = { value: 0, computedAt: 0 };

function newestModifiedTime(target, skipDirs, depth = 0) {
  let stats;
  try { stats = fs.statSync(target); } catch (e) { return 0; }
  if (stats.isFile()) return stats.mtimeMs;
  if (!stats.isDirectory() || depth > 6) return 0;
  let entries;
  try { entries = fs.readdirSync(target, { withFileTypes: true }); } catch (e) { return 0; }
  let newest = 0;
  for (const entry of entries) {
    if (BUILD_SKIP_NAMES.has(entry.name) || /\.user\.(png|jpe?g)$/i.test(entry.name)) continue;
    const full = path.join(target, entry.name);
    if (entry.isDirectory() && skipDirs.has(full)) continue;
    newest = Math.max(newest, newestModifiedTime(full, skipDirs, depth + 1));
  }
  return newest;
}

function getBuildDate() {
  if (Date.now() - buildDateCache.computedAt < BUILD_CACHE_MS && buildDateCache.value) return buildDateCache.value;
  // Apps the user installed from the Store aren't part of the system build.
  const skipDirs = new Set((config.installedApps || [])
    .filter(app => isValidAppId(app.appId))
    .map(app => path.join(__dirname, "desktop", "apps", app.appId)));
  let newest = 0;
  for (const entry of BUILD_ROOTS) newest = Math.max(newest, newestModifiedTime(path.join(__dirname, entry), skipDirs));
  buildDateCache = { value: newest || Date.now(), computedAt: Date.now() };
  return buildDateCache.value;
}

app.get("/api/system/about", (req, res) => {
  let version = null; // unreadable: the page shows none rather than a made-up one
  try { version = JSON.parse(fs.readFileSync(path.join(__dirname, "version.json"), "utf8")).version || null; } catch (e) {}
  res.set("Cache-Control", "no-store");
  res.json({ version, buildDate: new Date(getBuildDate()).toISOString() });
});

app.get('/api/system/check-update', async (req, res) => {
  try {
    const versionPath = path.join(__dirname, 'version.json');
    const local = fs.existsSync(versionPath) 
      ? JSON.parse(fs.readFileSync(versionPath, 'utf8')).version 
      : "1.0.0";
      
    const channel = getUpdateChannel();
    const remoteUrl = `https://raw.githubusercontent.com/hyadeOSS/${channel}/main/version.json?t=${Date.now()}`; 
    const response = await fetch(remoteUrl);
    
    if (!response.ok) {
       return res.json({ updateAvailable: false, current: local, error: "Server unreachable (404/500)" });
    }
    
    const remote = await response.json();
    // A release the launcher had to roll back is not offered again: the next fixed
    // release will carry a different version number.
    const rollback = readRollbackPoint(__dirname);
    if (rollback && rollback.rolledBack && rollback.toVersion && rollback.toVersion === remote.version) {
      return res.json({ updateAvailable: false, current: local, latest: remote.version, blocked: true,
        error: `Version ${remote.version} was rolled back because it did not start. Waiting for a fixed release.` });
    }
    // Newer, or a deliberate way back ("replaces"), and inside the staged rollout (lib/validation.js).
    const offer = updateOffer(remote, local, rolloutBucket(getInstallId()));
    // `older`: the channel the user picked has a release that is older than the one installed (e.g. Stable
    // while running a Beta). It is never offered as an update, but the Updater says so and lets the user choose.
    const older = offer.older === true;
    res.json(
      offer.offered
        ? { updateAvailable: true, current: local, latest: remote.version, changelog: remote.changelog, reason: offer.reason, channel, staged: readStagedUpdate()?.version === remote.version }
        : { updateAvailable: false, current: local, latest: remote.version, rolloutWaiting: offer.reason === "rollout", older, channel,
            ...(older ? { changelog: remote.changelog } : {}) }
    );
  } catch (error) {
    const versionPath = path.join(__dirname, 'version.json');
    const local = fs.existsSync(versionPath) ? JSON.parse(fs.readFileSync(versionPath, 'utf8')).version : "1.0.0";
    res.json({ updateAvailable: false, current: local, error: "Update server not reachable" }); 
  }
});

// --- UPDATING IN TWO STEPS: DOWNLOAD NOW, INSTALL AFTER A RESTART ---
// "Update Now" in Settings downloads and checks the release in the background; nothing on
// the system changes yet. "Restart Now" hands over to the launcher: the kernel exits with
// INSTALL_UPDATE, the launcher shows the boot screen with a progress bar and starts the
// kernel again in install mode (HYADEOS_APPLY_STAGED), which applies the downloaded files,
// reports its progress on its output ("@@install {...}") and exits, so the launcher can
// show "Rebooting…" and start the new version. Every check the one-step updater makes
// still runs, at download and again right before installing.
// Each download gets a folder of its own (hyadeos-staged-<id>-<time>) and the info file names it: a folder that
// could not be removed after an earlier attempt can then never block the next one.
const STAGED_UPDATE_PREFIX = `hyadeos-staged-${crypto.createHash("sha1").update(__dirname).digest("hex").slice(0, 10)}`;
const STAGED_UPDATE_INFO = path.join(os.tmpdir(), STAGED_UPDATE_PREFIX + ".json");
// Only a folder of ours, directly in the temp folder, may be used or removed.
// The temp folder is shared with every other account of the computer: only what this one created counts.
function isOurs(file) {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  return !!stat && !stat.isSymbolicLink() && (typeof process.getuid !== "function" || stat.uid === process.getuid());
}
const isStagedDir = dir => typeof dir === "string" && path.dirname(dir) === os.tmpdir() && path.basename(dir).startsWith(STAGED_UPDATE_PREFIX + "-");
function readStagedUpdate() {
  try {
    if (!isOurs(STAGED_UPDATE_INFO)) return null;
    const info = JSON.parse(fs.readFileSync(STAGED_UPDATE_INFO, "utf8"));
    if (!info || !info.version || !isStagedDir(info.dir) || !isOurs(info.dir)) return null;
    const present = isOurs(path.join(info.dir, ".git")) || isOurs(info.dir + ".index");
    return present ? info : null;
  } catch (e) { return null; }
}
// Removes the downloaded update and any leftover of earlier downloads. Never throws.
function discardStagedUpdate() {
  let current = null;
  try { if (isOurs(STAGED_UPDATE_INFO)) current = JSON.parse(fs.readFileSync(STAGED_UPDATE_INFO, "utf8")).dir; } catch (e) { /* no info file */ }
  removeQuietly(STAGED_UPDATE_INFO);
  if (isStagedDir(current)) forgetStagedRelease(current);
  try {
    for (const name of fs.readdirSync(os.tmpdir())) {
      if (name.startsWith(STAGED_UPDATE_PREFIX + "-") && !name.endsWith(".json")) {
        const leftover = path.join(os.tmpdir(), name.replace(/\.index$/, ""));
        forgetStagedRelease(leftover);
      }
    }
  } catch (e) { /* the temp folder cannot be listed: nothing to clean */ }
}

// What a downloaded release must pass before it may touch the system.
async function verifyStagedRelease(stagePath, say = () => {}) {
  const files = await getStagedUpdateFiles(stagePath);
  if (files.length === 0) throw new Error("The update contains no files");
  // A-07: with a public key installed, only a release signed by the maintainer is applied.
  const publicKey = getUpdatePublicKey();
  if (publicKey) {
    say("Verifying the release signature...");
    const auth = verifyReleaseSignature(stagePath, files, publicKey);
    if (!auth.ok) throw new Error("Update rejected: " + auth.reason);
  } else {
    console.warn("[update] No update-pubkey.pem configured: this update is NOT signature-verified.");
  }
  const serverUpdate = files.find(file => file.relativePath === "server.js");
  if (serverUpdate) await validateStagedServer(serverUpdate.stagedFile);
  validateStagedRuntime(stagePath, files, __dirname);
  return { files, serverUpdate };
}

// These two are GETs only because the page follows them with EventSource. They change the system, so they are never
// started by another web page or by a Store app.
const ownPagesOnly = (req, res, next) => isForeignFetch(req)
  ? res.status(403).json({ success: false, error: "Requests from other origins are not allowed." }) : next();
// Going back to an older release is possible (the update channel can hold one), but never by accident.
function refuseOlder(manifest, allowed) {
  if (allowed || !manifest || !updateOffer(manifest, readInstalledVersion(), rolloutBucket(getInstallId())).older) return;
  throw Object.assign(new Error(`Version ${manifest.version} is older than the one installed.`), { code: "OLDER_VERSION", params: { version: String(manifest.version) } });
}
function readInstalledVersion() {
  try { return JSON.parse(fs.readFileSync(path.join(__dirname, "version.json"), "utf8")).version || "1.0.0"; } catch (e) { return "1.0.0"; }
}

app.get("/api/system/ota-download", requireAuthJson, ownPagesOnly, (req, res) => {
  if (systemUpdateInProgress) return res.status(409).json({ success: false, error: "updater is busy" });
  systemUpdateInProgress = true;
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  const send = (percent, status, finished = false, extra = {}) => {
    try { res.write(`data: ${JSON.stringify({ percent, status, finished, ...extra })}\n\n`); } catch (e) {}
  };
  (async () => {
    try {
      const channel = getUpdateChannel();
      const allowOlder = req.query.allowOlder === "1";
      const announced = await fetch(`https://raw.githubusercontent.com/hyadeOSS/${channel}/main/version.json?t=${Date.now()}`)
        .then(response => response.ok ? response.json() : null).catch(() => null); // only saves a useless download
      refuseOlder(announced, allowOlder);
      discardStagedUpdate();
      const stageDir = path.join(os.tmpdir(), `${STAGED_UPDATE_PREFIX}-${Date.now().toString(36)}`);
      send(0, "Downloading...");
      let shown = -1;
      await fetchRelease(channel, stageDir, (received, total) => {
        // GitHub often streams the ZIP without a size: then only the megabytes move.
        const mb = (received / 1048576).toFixed(1);
        const value = total ? Math.round(85 * received / total) : 5;
        if (value !== shown || !total) { shown = value; send(value, total ? `Downloading... ${mb} / ${(total / 1048576).toFixed(1)} MB` : `Downloading... ${mb} MB`); }
      });
      if (process.platform !== "win32") fs.chmodSync(stageDir, 0o700);
      refuseOlder(JSON.parse(fs.readFileSync(path.join(stageDir, "version.json"), "utf8")), allowOlder);
      // Install mode runs in another process: a ZIP's file index has to survive until then.
      if (stagedZipIndexes.has(stageDir)) fs.writeFileSync(stageDir + ".index", stagedZipIndexes.get(stageDir));
      send(92, "Checking the download...");
      const { files } = await verifyStagedRelease(stageDir, status => send(95, status));
      const version = readStagedVersion(stageDir);
      writeFileAtomic(STAGED_UPDATE_INFO, JSON.stringify({ version, channel, dir: stageDir, files: files.length, downloadedAt: Date.now() }));
      send(100, "Ready to install", true, { ready: true, version });
    } catch (error) {
      try { discardStagedUpdate(); } catch (cleanupError) { console.error("Could not clean the downloaded update:", cleanupError); }
      console.error("System update download failed:", error);
      send(0, `Download failed: ${error.message}`, true, error.params ? { code: error.code, params: error.params } : {});
    } finally {
      systemUpdateInProgress = false;
      res.end();
    }
  })();
});

app.get("/api/system/staged-update", (req, res) => {
  const staged = readStagedUpdate();
  res.set("Cache-Control", "no-store");
  res.json({ ready: !!staged, version: staged ? staged.version : null });
});

app.post("/api/system/install-staged-update", async (req, res) => {
  if (!readStagedUpdate()) return res.status(409).json({ success: false, error: "No downloaded update is waiting to be installed" });
  if (systemUpdateInProgress) return res.status(409).json({ success: false, error: "updater is busy" });
  if (envVar("MANAGED_BACKEND") === "1") {
    res.status(202).json({ success: true, restarting: true });
    setTimeout(() => exitAfterServerClose(SERVER_EXIT_CODES.INSTALL_UPDATE), 100);
    return;
  }
  // Without the launcher there is no install screen: it installs right away.
  systemUpdateInProgress = true;
  try {
    const result = await installStagedUpdate(() => {});
    res.json({ success: true, restarting: result.serverReplaced });
    if (result.serverReplaced) setTimeout(() => process.exit(SERVER_EXIT_CODES.UPDATE_RESTART), 300);
    else systemUpdateInProgress = false;
  } catch (error) {
    systemUpdateInProgress = false;
    console.error("Installing the update failed:", error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// Applies the downloaded release. report(percent, status) follows along.
async function installStagedUpdate(report) {
  const info = readStagedUpdate();
  if (!info) throw new Error("No downloaded update is waiting to be installed");
  report(3, "Checking the update...");
  const { files, serverUpdate } = await verifyStagedRelease(info.dir);
  // Keep the files this update replaces: if the new kernel keeps crashing, the
  // launcher puts them back (lib/rollback.js) instead of leaving a boot loop.
  const removed = removedSystemFiles(readSystemFileList(), files.map(file => file.relativePath));
  report(8, "Saving a restore point...");
  createRollbackPoint(__dirname, files, {
    toVersion: info.version,
    isProtected: isUpdateProtectedFile,
    isUnchanged: (contents, file) => matchesGitBlob(contents, file.blobHash),
    removed
  });
  const transaction = applyStagedFiles(files, (percent, status) => report(percent, status), 10, 96);
  try {
    if (serverUpdate) await launchServerReplacement(info.dir, serverUpdate.mode);
    transaction.commit();
  } catch (error) {
    transaction.rollback();
    throw error;
  }
  // Pages and pictures the new release no longer has. The restore point keeps a copy, so going back brings them again.
  removeSystemFiles(removed);
  writeFileAtomic(SYSTEM_FILES_LIST, JSON.stringify(files.map(file => file.relativePath)), { mode: 0o644 });
  config.installedChannel = info.channel || getUpdateChannel();
  saveConfig();
  removeQuietly(STAGED_UPDATE_INFO);
  // The server's own replacement helper removes the download once it has swapped server.js.
  if (!serverUpdate) forgetStagedRelease(info.dir);
  else removeQuietly(info.dir + ".index");
  report(100, "Installed");
  return { serverReplaced: !!serverUpdate, version: info.version };
}

// Install mode: no HTTP server; install, report, and hand back to the launcher.
function runStagedInstall() {
  const say = state => console.log("@@install " + JSON.stringify(state));
  const version = readStagedUpdate()?.version || null;
  say({ percent: 0, status: "Installing", version });
  installStagedUpdate((percent, status) => say({ percent, status, version }))
    .then(result => {
      say({ percent: 100, done: true, version });
      setTimeout(() => process.exit(result.serverReplaced ? SERVER_EXIT_CODES.UPDATE_RESTART : SERVER_EXIT_CODES.KERNEL_REBOOT), 300);
    })
    .catch(error => {
      console.error("Installing the update failed:", error);
      try { discardStagedUpdate(); } catch (cleanupError) { console.error("Could not clean the downloaded update:", cleanupError); }
      say({ error: error.message, version });
      setTimeout(() => process.exit(SERVER_EXIT_CODES.KERNEL_REBOOT), 300);
    });
}

app.get("/api/system/check-sota-update", async (req, res) => {
  try {
    const current = readInstalledSotaVersions();
    // Nothing recorded (a fresh install): the apps came with the system, so there is nothing to compare with.
    if (!current) return res.json({ success: true, updateAvailable: false, updates: [] });
    const latest = await fetchSotaManifest();
    const updates = [...SOTA_COMPONENTS]
      .filter(name => isNewerVersion(latest[name], current[name]))
      .map(name => ({ name, current: current[name], latest: latest[name] }));
    res.json({ success: true, updateAvailable: updates.length > 0, updates });
  } catch (error) {
    console.error("SOTA update check failed:", error);
    res.status(502).json({ success: false, updateAvailable: false, error: error.message });
  }
});

app.get("/api/system/sota-update", requireAuthJson, ownPagesOnly, (req, res) => {
  if (systemUpdateInProgress) {
    return res.status(409).json({ success: false, error: "Another system update is already in progress" });
  }
  systemUpdateInProgress = true;
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  // SECURITY (A-05): no wildcard CORS. These SSE update streams are for the local UI only.

  const send = (percent, status, finished = false) => {
    try { res.write(`data: ${JSON.stringify({ percent, status, finished })}\n\n`); }
    catch (error) { console.error("Could not send SOTA update progress:", error); }
  };
  const stagePath = path.join(os.tmpdir(), `hyadeos-sota-${process.pid}-${Date.now()}`);
  send(0, "Preparing component update...");

  (async () => {
    try {
      send(5, "Downloading SOTA packages...");
      await fetchRelease("SOTA", stagePath);
      send(35, "Verifying SOTA packages...");
      const allFiles = await getStagedSotaFiles(stagePath);
      const latest = JSON.parse(fs.readFileSync(path.join(stagePath, "version.json"), "utf8"));
      validateSotaManifest(latest);
      // Nothing recorded (a fresh install): the apps came with the system, so there is nothing to replace.
      const current = readInstalledSotaVersions() || latest;
      const changedComponents = [...SOTA_COMPONENTS].filter(name => isNewerVersion(latest[name], current[name]));

      if (changedComponents.length === 0) {
        forgetStagedRelease(stagePath);
        send(100, "All system components are up to date.", true);
        res.end();
        systemUpdateInProgress = false;
        return;
      }

      const changedSet = new Set(changedComponents);
      const packageFiles = allFiles.filter(file => changedSet.has(file.sourcePath.split("/")[0]));
      for (const component of changedComponents) {
        if (!packageFiles.some(file => file.sourcePath.startsWith(`${component}/`))) {
          throw new Error(`SOTA package "${component}" has a new version but contains no files`);
        }
      }

      const nextVersions = { ...current };
      for (const component of changedComponents) nextVersions[component] = latest[component];
      const statePath = path.join(stagePath, ".sota-installed-state");
      fs.writeFileSync(statePath, `${JSON.stringify(nextVersions, null, 2)}\n`, "utf8");
      packageFiles.push({
        relativePath: "sota-installed.json",
        stagedFile: statePath,
        mode: "100644"
      });

      send(65, `Verified ${packageFiles.length - 1} files. Installing ${changedComponents.length} package(s)...`);
      const transaction = applyStagedFiles(packageFiles, send, 65, 98);
      transaction.commit();
      forgetStagedRelease(stagePath);
      send(100, `SOTA complete: ${changedComponents.join(", ")} updated.`, true);
      res.end();
      systemUpdateInProgress = false;
    } catch (error) {
      try { forgetStagedRelease(stagePath); }
      catch (cleanupError) { console.error("Could not clean staged SOTA update:", cleanupError); }
      console.error("SOTA update failed:", error);
      send(0, `SOTA update failed: ${error.message}`, true);
      res.end();
      systemUpdateInProgress = false;
    }
  })();
});

app.get("/sysinfo", (req, res) => {
  const cpus = os.cpus();
  res.json({
    OS: `hyadeOS (${currentOS})`, Kernel: `${os.type()} ${os.release()}`, Uptime: os.uptime(),
    CPU: `${cpus[0].model}`, RAM: `${Math.round(os.totalmem() / 1048576)} MB`,
    FreeRAM: `${Math.round(os.freemem() / 1048576)} MB`, Cores: cpus.length, Platform: `${os.platform()} ${os.arch()}`
  });
});

// --- KEYRING ---
// The Terminal's addkey / delkey / listkeys commands. Keys are opaque strings the user
// wants the system to remember, kept in keys.json as [{ key, date }] — the file the
// recovery wipe and factory reset already empty and the updater never overwrites.
const keyringFile = path.join(__dirname, "keys.json");
const KEYRING_MAX = 200;
if (process.platform !== "win32") { try { fs.chmodSync(keyringFile, 0o600); } catch (error) { /* no keyring yet */ } }
function readKeyring() {
  try {
    const keys = JSON.parse(fs.readFileSync(keyringFile, "utf8"));
    return Array.isArray(keys) ? keys.filter(entry => entry && typeof entry.key === "string") : [];
  } catch (error) { return []; }
}
function writeKeyring(keys) {
  writeFileAtomic(keyringFile, JSON.stringify(keys, null, 2)); // readable by this account only
}
function cleanKey(value) {
  const key = typeof value === "string" ? value.trim() : "";
  return key && key.length <= 512 && !/[\x00-\x1f]/.test(key) ? key : null;
}
app.get("/api/system/keyring", requireAuthJson, (req, res) => {
  res.set("Cache-Control", "no-store");
  res.json({ success: true, keys: readKeyring() });
});
app.post("/api/system/keyring", requireAuthJson, (req, res) => {
  const key = cleanKey(req.body?.key);
  if (!key) return res.status(400).json({ success: false, error: "Invalid key (1-512 printable characters)." });
  const keys = readKeyring();
  if (keys.some(entry => entry.key === key)) return res.status(409).json({ success: false, error: "Key already in the keyring." });
  if (keys.length >= KEYRING_MAX) return res.status(400).json({ success: false, error: `The keyring is full (${KEYRING_MAX} keys).` });
  keys.push({ key, date: new Date().toISOString() });
  writeKeyring(keys);
  res.json({ success: true });
});
app.post("/api/system/keyring/delete", requireAuthJson, (req, res) => {
  const key = cleanKey(req.body?.key);
  const keys = readKeyring();
  if (!key || !keys.some(entry => entry.key === key)) return res.status(404).json({ success: false, error: "Key not found." });
  writeKeyring(keys.filter(entry => entry.key !== key));
  res.json({ success: true });
});

// --- MUSIC LIBRARY ---
// The Music app plays three kinds of source: files the user imported into the app
// itself, audio sitting in their Home folder, and curated internet stations. This
// endpoint covers the middle one, so dropping a file in Home/Music is enough to
// make it playable with no import step.
const AUDIO_EXTENSIONS = new Set([".mp3", ".wav", ".ogg", ".oga", ".m4a", ".aac", ".flac", ".opus", ".weba", ".webm"]);
// The signed-in account's own Music folder (lib/users.js).
const MUSIC_LIBRARY_DIRECTORIES = [
  { virtual: "/home/Music", dir: () => path.join(users.homeOf(users.current()), "Music"), url: "/api/music/file?name=" }
];

function readMusicLibrary() {
  const tracks = [];
  for (const source of MUSIC_LIBRARY_DIRECTORIES) {
    const directory = source.dir();
    try {
      if (!fs.existsSync(directory)) fs.mkdirSync(directory, { recursive: true });
      for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        if (!entry.isFile()) continue;
        if (!AUDIO_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) continue;
        let bytes = 0;
        try { bytes = fs.statSync(path.join(directory, entry.name)).size; } catch (error) {}
        tracks.push({ name: entry.name, url: source.url + encodeURIComponent(entry.name), bytes });
      }
    } catch (error) {
      console.error("Could not read the music library:", error);
    }
  }
  return tracks.sort((a, b) => a.name.localeCompare(b.name));
}

app.get("/api/music/library", requireAuthJson, (req, res) => {
  res.set("Cache-Control", "no-store");
  res.json({ success: true, tracks: readMusicLibrary() });
});

// Streams one file out of Home/Music. The name is matched against the directory
// listing rather than joined blindly, so no traversal can reach another folder.
app.get("/api/music/file", requireAuthJson, (req, res) => {
  const requested = typeof req.query.name === "string" ? req.query.name : "";
  const directory = path.join(users.homeOf(users.current()), "Music");
  const match = readMusicLibrary().find(track => track.name === requested);
  if (!match) return res.status(404).json({ success: false, error: "Track not found" });
  res.sendFile(path.join(directory, match.name), anyFolder());
});

app.get("/api/system/storage", (req, res) => {
  try {
    const stats = fs.statfsSync(__dirname);
    const totalBytes = stats.blocks * stats.bsize;
    const usedBytes = (stats.blocks - stats.bfree) * stats.bsize;
    const usagePercent = totalBytes > 0 ? Math.min(100, Math.max(0, (usedBytes / totalBytes) * 100)) : 0;
    res.json({ success: true, totalBytes, usedBytes, usagePercent });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Each account has its own notes (lib/users.js).
const notesFileNow = () => users.notesFileOf(users.current());
const NOTE_FIELDS = ["id", "name", "content", "color", "pinned", "createdAt", "updatedAt", "deletedAt",
  "sourcePath", "sourceName", "sourceFormat", "sourceTemplate"];
app.get("/api/system/notes", requireAuthJson, (req, res) => {
  const notesFile = notesFileNow();
  if (fs.existsSync(notesFile)) {
    // Never an empty list for notes that are there but cannot be read: the app would save it over them.
    try { res.json(JSON.parse(fs.readFileSync(notesFile, "utf8"))); }
    catch (e) { res.status(500).json({ success: false, code: "NOTES_UNREADABLE", error: "Your notes could not be read. They were not changed." }); }
  } else { res.json([]); }
});

app.post("/api/system/notes", requireAuthJson, express.json({ limit: "25mb" }), (req, res) => {
  if (!Array.isArray(req.body)) return res.status(400).json({ success: false, error: "Expected a list of notes." });
  // Keep only known fields with the expected types.
  const clean = req.body
    .filter(note => note && typeof note === "object" && typeof note.id === "string" && note.id.length <= 64)
    .map(note => {
      const out = {};
      for (const key of NOTE_FIELDS) {
        const value = note[key];
        if (value === undefined || value === null) continue;
        if (key === "pinned") out[key] = Boolean(value);
        else if (["createdAt", "updatedAt", "deletedAt"].includes(key)) { if (Number.isFinite(value)) out[key] = value; }
        else if (typeof value === "string") out[key] = value;
      }
      return out;
    });
  // Written in one step, so a crash never leaves a half-written database.
  const notesFile = notesFileNow();
  try {
    fs.mkdirSync(path.dirname(notesFile), { recursive: true });
    writeFileAtomic(notesFile, JSON.stringify(clean));
    res.json({ success: true });
  } catch (error) {
    console.error("Could not save notes:", error);
    res.status(500).json({ success: false, error: "Could not save notes." });
  }
});

// --- PASSWORD VERIFICATION ---
app.post("/api/system/verify-password", async (req, res) => {
  if (!config.passwordHash) return res.json({ success: true });
  // Confirms the signed-in account's own password (the lock screen, Settings prompts).
  const account = users.find(req.user?.id) || users.find(OWNER_ID);
  if (passwordLockSeconds(account.id) > 0) return res.status(429).json(lockedAnswer(passwordLockSeconds(account.id)));
  res.json({ success: await comparePassword(req.body.password, account.passwordHash, account.id) });
});

// --- REMOTE EXECUTION ---
app.post("/api/remote/exec", (req, res) => {
  const { command, password } = req.body;
  const currentConfig = fs.existsSync(configFile) ? JSON.parse(fs.readFileSync(configFile, "utf8")) : {};
  
  // SECURITY (C-02): fail closed. Previously the guard was
  // `if (!match && currentConfig.passwordHash)`, so when no password was set
  // (first boot, after a reset, or after /clear-password) the command ran with no
  // authentication at all. Now: no password configured => refuse outright, and a
  // wrong password => refuse. A command only runs on a verified match.
  if (!currentConfig.passwordHash) {
    return res.status(403).json({ success: false, error: "Remote execution is disabled: no password is configured." });
  }
  comparePassword(password || "", currentConfig.passwordHash).then(match => {
    if (!match) {
      return res.status(403).json({ success: false, error: "Unauthorized: Invalid password" });
    }

    // Execute command like a standard .sh behavior
    exec(command, (execErr, stdout, stderr) => {
      res.json({ 
        success: !execErr, 
        output: stdout || stderr || (execErr ? execErr.message : "") 
      });
    });
  });
});

// --- ACODE PREVIEWS ---
// A project in the signed-in user's ~/ACode served as a real web page, so its relative
// links, images and scripts work and errors name the right file and line. Read-only,
// limited to ~/ACode, and under the same CSP as every other page. HTML pages get the
// error reporter (desktop/assets/acode-preview-reporter.js) added right after <head>, on
// the same line, so line numbers in error messages still match the file.
const ACODE_REPORTER_TAG = '<script src="/desktop/assets/acode-preview-reporter.js"></script>';
app.use("/acode-preview", (req, res, next) => {
  if (req.method !== "GET" && req.method !== "HEAD") return next();
  let relative;
  try { relative = decodeURIComponent(req.path); } catch (e) { return res.status(400).send("Bad path"); }
  const virtualPath = path.posix.normalize(path.posix.join("/home/ACode", relative));
  if (!virtualPath.startsWith("/home/ACode/")) return res.status(403).send("Only ACode projects can be previewed");
  const resolved = resolveVirtualPath(virtualPath);
  if (!resolved || resolved.isReadOnly || !resolved.realPath) return res.status(403).send("Access denied");
  let file = resolved.realPath;
  try {
    if (fs.statSync(file).isDirectory()) {
      // A project folder opens its index.html; the trailing slash keeps relative links right.
      if (!req.path.endsWith("/")) return res.redirect(`${req.baseUrl}${req.path}/${req.url.includes("?") ? req.url.slice(req.url.indexOf("?")) : ""}`);
      file = path.join(file, "index.html");
    }
    if (!fs.statSync(file).isFile() || !realInside(users.homeOf(users.current()), file)) throw new Error("not a file");
  } catch (e) {
    return res.status(404).type("text").send(`ACode preview: ${virtualPath.slice("/home/ACode/".length)} is not in this project`);
  }
  res.setHeader("Cache-Control", "no-store");
  if (/\.html?$/i.test(file)) {
    let html = fs.readFileSync(file, "utf8");
    const head = html.match(/<head\b[^>]*>/i);
    const doctype = html.match(/^\s*<!doctype[^>]*>/i);
    const at = head ? head.index + head[0].length : doctype ? doctype[0].length : 0;
    html = html.slice(0, at) + ACODE_REPORTER_TAG + html.slice(at);
    return res.type("html").send(html);
  }
  res.sendFile(file, anyFolder());
});

// "/device" is the window onto the machine hyadeOS is running on. Everything below
// it mirrors the host filesystem exactly as the OS lays it out: drive letters on
// Windows, the single "/" tree on macOS and Linux. It is always read-only, so the
// desktop can show the real hierarchy without ever being able to damage the host.
const DEVICE_ROOT = '/device';

function listHostVolumes() {
  if (currentOS !== 'win32') return [{ name: '/', realPath: path.sep }];

  const volumes = [];
  for (let code = 'A'.charCodeAt(0); code <= 'Z'.charCodeAt(0); code++) {
    const letter = String.fromCharCode(code);
    const realPath = letter + ':' + path.sep;
    try {
      if (fs.existsSync(realPath)) volumes.push({ name: letter + ':', realPath });
    } catch (error) {
      // An unreadable or disconnected drive simply does not appear.
    }
  }
  return volumes;
}

function resolveDevicePath(virtualPath) {
  const relative = virtualPath.slice(DEVICE_ROOT.length).replace(/^\//, '');
  if (!relative) return { realPath: null, isReadOnly: true, isVolumeList: true };

  if (currentOS !== 'win32') {
    return { realPath: path.resolve('/', relative), isReadOnly: true };
  }

  const [volume, ...rest] = relative.split('/');
  if (!/^[A-Za-z]:$/.test(volume)) return null;
  const volumeRoot = volume.toUpperCase() + path.sep;
  const realPath = path.resolve(volumeRoot, ...rest);
  // path.resolve starting from a drive letter can hop to another volume; pin it down.
  if (path.parse(realPath).root.toUpperCase() !== volumeRoot) return null;
  return { realPath, isReadOnly: true };
}

function resolveVirtualPath(targetPath) {
  const requestedPath = typeof targetPath === 'string' && targetPath ? targetPath : '/home';
  const virtualPath = path.posix.normalize(requestedPath.replace(/\\/g, '/'));
  if (!virtualPath.startsWith('/')) return null;

  const user = users.current();
  const isHome = virtualPath === '/home' || virtualPath.startsWith('/home/');
  // A standard account only ever sees its own home.
  if (!isHome && !user.admin) return null;

  if (virtualPath === DEVICE_ROOT || virtualPath.startsWith(DEVICE_ROOT + '/')) {
    return resolveDevicePath(virtualPath);
  }

  // "/home" is the signed-in user's own folder (lib/users.js).
  const rootPath = isHome ? path.resolve(users.homeOf(user)) : path.resolve(__dirname);
  const subPath = isHome ? virtualPath.slice('/home'.length) : virtualPath.slice(1);
  const realPath = path.resolve(rootPath, `.${subPath}`);
  if (realPath !== rootPath && !realPath.startsWith(`${rootPath}${path.sep}`)) return null;
  // Browsing the system tree never leads into someone else's home.
  const inside = dir => realPath === dir || realPath.startsWith(dir + path.sep);
  if (!isHome && (realPath === path.join(rootPath, "desktop", "notes-db.json") && user.id !== OWNER_ID)) return null;
  // Links included: whatever is opened through here really is in this folder.
  if (!realInside(rootPath, realPath)) return null;
  if (!isHome && (inside(path.resolve(users.homesDir)) || (user.id !== OWNER_ID && inside(path.resolve(users.homeOf(null)))))) return null;

  return { realPath, isReadOnly: !isHome };
}

function formatFileSize(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '--';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${unit === 0 ? value : value.toFixed(1)} ${units[unit]}`;
}

// Real device directories hold entries this process may not be allowed to stat
// (locked system files, offline network shares). One of those must not take down
// the whole listing, so every entry is described on a best-effort basis.
function describeEntry(parentPath, entry) {
  const isDirectory = entry.isDirectory();
  const described = {
    name: entry.name,
    type: isDirectory ? 'folder' : 'file',
    ext: path.extname(entry.name).toLowerCase(),
    size: '--',
    bytes: -1,
    date: '--'
  };
  try {
    const stats = fs.statSync(path.join(parentPath, entry.name));
    described.date = stats.mtime.toLocaleDateString();
    described.mtime = stats.mtimeMs;
    if (!isDirectory) {
      described.bytes = stats.size;
      described.size = formatFileSize(stats.size);
    }
  } catch (error) {
    // Keep the placeholders: the entry is still worth showing in the hierarchy.
  }
  return described;
}

app.get("/api/system/files", requireAuthJson, (req, res) => {
  const targetPath = req.query.path || '/home';
  const resolved = resolveVirtualPath(targetPath);

  if (!resolved) return res.status(403).json({ success: false, error: "Access denied" });

  // The device root is not a directory on disk: it is the list of mounted volumes.
  if (resolved.isVolumeList) {
    const contents = listHostVolumes().map(volume => {
      let date = '--';
      try { date = fs.statSync(volume.realPath).mtime.toLocaleDateString(); } catch (error) {}
      return { name: volume.name, type: 'folder', ext: '', size: '--', bytes: -1, date, isVolume: true };
    });
    return res.json({ success: true, contents, isReadOnly: true });
  }

  try {
    if (!fs.existsSync(resolved.realPath)) {
      if (targetPath === '/home') {
        fs.mkdirSync(resolved.realPath, { recursive: true });
        ['Documents', 'Downloads', 'Pictures', 'Videos', 'Desktop'].forEach(folder => {
          fs.mkdirSync(path.join(resolved.realPath, folder), { recursive: true });
        });
      } else {
        return res.status(404).json({ success: false, error: "Directory not found" });
      }
    }
    if (!fs.statSync(resolved.realPath).isDirectory()) {
      return res.status(400).json({ success: false, error: "Path is not a directory" });
    }

    const items = fs.readdirSync(resolved.realPath, { withFileTypes: true });
    const contents = items.map(item => describeEntry(resolved.realPath, item));

    contents.sort((a, b) => {
      if (a.type === b.type) return a.name.localeCompare(b.name);
      return a.type === 'folder' ? -1 : 1;
    });

    res.json({ success: true, contents, isReadOnly: resolved.isReadOnly });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// One rule for every file or folder name coming from a client: a single path segment.
function validEntryName(value) {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name || name === "." || name === ".." || name.length > 255) return null;
  if (/[\\/\x00-\x1f]/.test(name)) return null;
  if (process.platform === "win32" && /[<>:"|?*]/.test(name)) return null;
  return name;
}
// Resolve "<virtual dir>/<name>" inside the writable home area, or null. A link that leads out of the home cannot be
// opened; `itself` is for moving or deleting the link, which does not touch what it points at.
function resolveHomeEntry(dirPath, name, { itself = false } = {}) {
  const resolved = resolveVirtualPath(dirPath);
  const clean = validEntryName(name);
  if (!resolved || resolved.isReadOnly || resolved.isVolumeList || !clean) return null;
  const full = path.join(resolved.realPath, clean);
  const homeRoot = path.resolve(users.homeOf(users.current()));
  if (!full.startsWith(homeRoot + path.sep) || (!itself && !realInside(homeRoot, full))) return null;
  return { dir: resolved.realPath, full, name: clean };
}
// "report.txt" → "report (2).txt" until free.
function uniqueName(dir, name) {
  if (!isThere(path.join(dir, name))) return name;
  const ext = path.extname(name);
  const base = ext && ext !== name ? name.slice(0, -ext.length) : name;
  for (let i = 2; i < 10000; i++) {
    const candidate = `${base} (${i})${ext && ext !== name ? ext : ""}`;
    if (!isThere(path.join(dir, candidate))) return candidate;
  }
  return `${base} ${Date.now()}${ext}`;
}

// What went wrong with a file, in words and without the folders of this computer.
function describeFileError(error) {
  if (["ENOSPC", "EDQUOT"].includes(error.code)) return { status: 507, code: "DISK_FULL", error: "There is no space left on the disk." };
  if (["EACCES", "EPERM", "EROFS"].includes(error.code)) return { status: 403, code: "FILE_REFUSED", error: "The system does not allow this on the file." };
  if (error.code === "EBUSY") return { status: 409, code: "FILE_BUSY", error: "The file is in use by another program." };
  if (["ENOENT", "ENOTDIR"].includes(error.code)) return { status: 404, code: "NOT_FOUND", error: "The file or folder was not found." };
  return { status: 500, code: "INTERNAL", error: "Something went wrong inside hyadeOS. The details are in its log." };
}
const isThere = file => !!fs.lstatSync(file, { throwIfNoEntry: false });
const NOT_WRITABLE = { success: false, code: "READ_ONLY", error: "This folder is read-only." };
const BAD_NAME = { success: false, code: "BAD_NAME", error: "This name cannot be used." };
const NOT_FOUND = { success: false, code: "NOT_FOUND", error: "The file or folder was not found." };
const NAME_TAKEN = { success: false, code: "NAME_TAKEN", error: "A file or folder with this name already exists." };

app.post("/api/system/files/create-folder", (req, res) => {
  const resolved = resolveVirtualPath(req.body.path);
  if (!resolved || resolved.isReadOnly) return res.status(403).json(NOT_WRITABLE);
  const target = resolveHomeEntry(req.body.path, req.body.name);
  if (!target) return res.status(400).json(BAD_NAME);
  try {
    fs.mkdirSync(target.full);
    res.json({ success: true });
  } catch (e) {
    if (e.code === "EEXIST") return res.status(409).json(NAME_TAKEN);
    throw e;
  }
});

app.post("/api/system/files/rename", (req, res) => {
  const resolved = resolveVirtualPath(req.body.path);
  if (!resolved || resolved.isReadOnly) return res.status(403).json(NOT_WRITABLE);
  const from = resolveHomeEntry(req.body.path, req.body.oldName, { itself: true });
  const to = resolveHomeEntry(req.body.path, req.body.newName, { itself: true });
  if (!from || !to) return res.status(400).json(BAD_NAME);
  const current = fs.lstatSync(from.full, { throwIfNoEntry: false });
  if (!current) return res.status(404).json(NOT_FOUND);
  // "Notes" to "notes": on Windows and macOS both names are the same file, on Linux and FreeBSD they can be two.
  const taken = fs.lstatSync(to.full, { throwIfNoEntry: false });
  if (taken && !(taken.dev === current.dev && taken.ino === current.ino && from.name.toLowerCase() === to.name.toLowerCase())) return res.status(409).json(NAME_TAKEN);
  fs.renameSync(from.full, to.full);
  res.json({ success: true });
});

app.post("/api/system/files/delete", async (req, res) => {
  const resolved = resolveVirtualPath(req.body.path);
  if (!resolved || resolved.isReadOnly) return res.status(403).json(NOT_WRITABLE);
  const target = resolveHomeEntry(req.body.path, req.body.name, { itself: true });
  if (!target) return res.status(400).json(BAD_NAME);
  const stat = fs.lstatSync(target.full, { throwIfNoEntry: false });
  if (!stat) return res.status(404).json(NOT_FOUND);
  if (stat.isDirectory() && req.body.recursive === false) return res.status(400).json({ success: false, error: "Directory removal requires recursive confirmation" });
  await fs.promises.rm(target.full, { recursive: true });
  res.json({ success: true });
});

// Binary upload: body is the raw file. ?path=&name=&conflict=rename|replace|fail
// It is written to a hidden file as it arrives (never held in memory) and takes its name only when it is complete.
const UPLOAD_LIMIT = 2 * 1024 * 1024 * 1024;
app.post("/api/system/files/upload-raw", async (req, res) => {
  const target = resolveHomeEntry(req.query.path, req.query.name);
  const refuse = (status, body) => { req.resume(); return res.status(status).json(body); };
  if (!target) return refuse(400, { success: false, error: "Invalid destination or file name" });
  const tooLarge = { success: false, code: "TOO_LARGE", params: { mb: UPLOAD_LIMIT / 1048576 }, error: `The file is larger than ${UPLOAD_LIMIT / 1048576} MB.` };
  if (Number(req.headers["content-length"]) > UPLOAD_LIMIT) return refuse(413, tooLarge);
  const clash = () => {
    if (!isThere(target.full) || !["fail", "replace"].includes(req.query.conflict)) return false;
    return req.query.conflict === "fail" || fs.statSync(target.full).isDirectory();
  };
  if (clash()) return refuse(409, NAME_TAKEN);
  const temporary = path.join(target.dir, `.upload-${crypto.randomBytes(8).toString("hex")}.part`);
  let received = 0;
  try {
    await pipeline(req, async function* (source) {
      for await (const chunk of source) {
        if ((received += chunk.length) > UPLOAD_LIMIT) throw Object.assign(new Error("too large"), { code: "TOO_LARGE" });
        yield chunk;
      }
    }, fs.createWriteStream(temporary, { flags: "wx" }));
    if (clash()) { fs.rmSync(temporary, { force: true }); return res.status(409).json(NAME_TAKEN); }
    const name = req.query.conflict === "replace" ? target.name : uniqueName(target.dir, target.name);
    fs.renameSync(temporary, path.join(target.dir, name));
    res.json({ success: true, name });
  } catch (e) {
    fs.rmSync(temporary, { force: true });
    if (res.destroyed || !res.writable) return; // the page went away
    if (e.code === "TOO_LARGE") return res.status(413).json(tooLarge);
    throw e;
  }
});

// Copy or move items between folders of the home area. Body: { fromPath, toPath, names[], mode: 'copy'|'move' }
app.post("/api/system/files/transfer", requireAuthJson, async (req, res) => {
  const { fromPath, toPath, names, mode } = req.body || {};
  if (!Array.isArray(names) || !names.length || !["copy", "move"].includes(mode)) {
    return res.status(400).json({ success: false, error: "Nothing to copy or move" });
  }
  const destination = resolveVirtualPath(toPath);
  if (!destination || destination.isReadOnly || destination.isVolumeList) return res.status(403).json(NOT_WRITABLE);
  const results = [];
  const failed = (name, body) => results.push({ name, code: body.code, error: body.error });
  for (const raw of names) {
    const source = resolveHomeEntry(fromPath, raw, { itself: true });
    if (!source || !isThere(source.full)) { failed(String(raw), NOT_FOUND); continue; }
    // A folder cannot go inside itself.
    if (destination.realPath === source.full || destination.realPath.startsWith(source.full + path.sep)) {
      failed(source.name, { code: "INTO_ITSELF", error: "A folder cannot be placed inside itself" }); continue;
    }
    try {
      const sameFolder = path.resolve(source.dir) === path.resolve(destination.realPath);
      if (mode === "move" && sameFolder) { results.push({ name: source.name, skipped: true }); continue; }
      const finalName = uniqueName(destination.realPath, source.name);
      const finalPath = path.join(destination.realPath, finalName);
      if (mode === "copy") await fs.promises.cp(source.full, finalPath, { recursive: true, force: false, errorOnExist: true });
      else {
        try { fs.renameSync(source.full, finalPath); }
        catch (error) {
          if (error.code !== "EXDEV") throw error;
          await fs.promises.cp(source.full, finalPath, { recursive: true });
          await fs.promises.rm(source.full, { recursive: true, force: true });
        }
      }
      results.push({ name: source.name, newName: finalName });
    } catch (e) { failed(source.name, describeFileError(e)); }
  }
  const errors = results.filter(r => r.error);
  res.status(errors.length === results.length ? 500 : 200).json({ success: errors.length === 0, results, code: errors[0]?.code, error: errors[0]?.error });
});

// Stream a file of the home area for previews and downloads. ?path=&name=&download=1
const PREVIEW_TYPES = {
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".bmp": "image/bmp",
  ".svg": "image/svg+xml", ".ico": "image/x-icon", ".avif": "image/avif", ".tif": "image/tiff", ".tiff": "image/tiff", ".heic": "image/heic", ".heif": "image/heif",
  ".mp3": "audio/mpeg", ".wav": "audio/wav", ".ogg": "audio/ogg", ".m4a": "audio/mp4", ".flac": "audio/flac", ".aac": "audio/aac",
  ".mp4": "video/mp4", ".m4v": "video/mp4", ".webm": "video/webm", ".mov": "video/quicktime", ".mkv": "video/x-matroska", ".avi": "video/x-msvideo", ".ogv": "video/ogg", ".3gp": "video/3gpp",
  ".pdf": "application/pdf", ".txt": "text/plain; charset=utf-8", ".md": "text/plain; charset=utf-8", ".json": "text/plain; charset=utf-8",
  ".csv": "text/plain; charset=utf-8", ".log": "text/plain; charset=utf-8"
};
app.get("/api/system/files/raw", requireAuthJson, (req, res) => {
  const target = resolveHomeEntry(req.query.path, req.query.name);
  if (!target || !fs.existsSync(target.full) || fs.statSync(target.full).isDirectory()) {
    return res.status(404).json({ success: false, error: "File not found" });
  }
  const ext = path.extname(target.name).toLowerCase();
  // Only known media types render inline; HTML and unknown types are forced to download.
  // SVG is served inline as an image, but the sandbox CSP below disables any scripts it
  // carries (and the Pictures app loads it via <img>, where SVG scripts never run anyway).
  const inlineType = PREVIEW_TYPES[ext];
  res.setHeader("X-Content-Type-Options", "nosniff");
  // PDFs need the built-in viewer, which a sandbox CSP would block; everything else is locked down.
  if (ext !== ".pdf") res.setHeader("Content-Security-Policy", "sandbox; default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'");
  if (req.query.download === "1" || !inlineType) {
    return res.download(target.full, target.name, anyFolder());
  }
  res.type(inlineType);
  res.sendFile(target.full, anyFolder());
});

// Find files by name inside a home folder (recursive). ?path=&q=
app.get("/api/system/files/search", requireAuthJson, async (req, res) => {
  const resolved = resolveVirtualPath(req.query.path || "/home");
  const query = String(req.query.q || "").trim().toLowerCase();
  if (!resolved || resolved.isReadOnly || resolved.isVolumeList) return res.status(403).json({ success: false, error: "Search works inside your home folders" });
  if (query.length < 1) return res.json({ success: true, results: [] });
  const homeRoot = path.resolve(users.homeOf(users.current()));
  const results = [];
  const walk = async (dir, depth) => {
    if (results.length >= 300 || depth > 12 || res.destroyed) return;
    let entries = [];
    try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch (e) { return; }
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      const full = path.join(dir, entry.name);
      if (entry.name.toLowerCase().includes(query)) {
        const rel = path.relative(homeRoot, dir).split(path.sep).filter(Boolean).join("/");
        results.push({ ...describeEntry(dir, entry), dir: "/home" + (rel ? "/" + rel : "") });
        if (results.length >= 300) return;
      }
      if (entry.isDirectory()) await walk(full, depth + 1);
    }
  };
  await walk(resolved.realPath, 0);
  res.json({ success: true, results, truncated: results.length >= 300 });
});

// ── Trash: deleted items go to home/.Trash and can be restored ──
// Each account has its own trash, inside its home.
const trashDirNow = () => path.join(users.homeOf(users.current()), ".Trash");
const trashIndexNow = () => path.join(trashDirNow(), "index.json");
function readTrashIndex() {
  let list = [];
  try { list = JSON.parse(fs.readFileSync(trashIndexNow(), "utf8")); } catch (e) { /* none yet, or damaged: see below */ }
  if (!Array.isArray(list)) list = [];
  // Whatever is in the folder is in the trash, even when the list lost it: it can still be restored or deleted.
  let names = [];
  try { names = fs.readdirSync(trashDirNow()).filter(name => /^[0-9a-f]{16}$/.test(name)); } catch (e) { return []; }
  const listed = new Set(list.map(item => item && item.id));
  const lost = names.filter(id => !listed.has(id)).map(id => {
    const stat = fs.lstatSync(path.join(trashDirNow(), id));
    return { id, name: `Recovered ${id.slice(0, 6)}`, from: "/home", deletedAt: Math.round(stat.ctimeMs), isFolder: stat.isDirectory() };
  });
  return [...list.filter(item => item && names.includes(item.id)), ...lost];
}
function writeTrashIndex(list) {
  fs.mkdirSync(trashDirNow(), { recursive: true });
  writeFileAtomic(trashIndexNow(), JSON.stringify(list));
}
app.post("/api/system/files/trash", requireAuthJson, (req, res) => {
  const names = Array.isArray(req.body?.names) ? req.body.names : [req.body?.name];
  const index = readTrashIndex();
  const moved = [], failed = [];
  fs.mkdirSync(trashDirNow(), { recursive: true });
  for (const raw of names) {
    const target = resolveHomeEntry(req.body?.path, raw, { itself: true });
    const stat = target && fs.lstatSync(target.full, { throwIfNoEntry: false });
    if (!stat || target.full === trashDirNow() || target.full.startsWith(trashDirNow() + path.sep)) { failed.push({ name: String(raw), ...NOT_FOUND }); continue; }
    const item = { id: crypto.randomBytes(8).toString("hex"), name: target.name, from: path.posix.normalize(String(req.body.path).replace(/\\/g, "/")), deletedAt: Date.now(), isFolder: stat.isDirectory() };
    // The list is saved before the file moves: whatever happens in between, nothing is in the trash without its name.
    try {
      index.push(item);
      writeTrashIndex(index);
      fs.renameSync(target.full, path.join(trashDirNow(), item.id));
      moved.push(target.name);
    } catch (e) {
      index.splice(index.indexOf(item), 1);
      const { code, error } = describeFileError(e);
      failed.push({ name: target.name, code, error });
    }
  }
  try { writeTrashIndex(index); } catch (e) { console.error("Could not save the trash list:", e.message); }
  res.json({ success: moved.length > 0, moved, failed: failed.map(({ name, code, error }) => ({ name, code, error })),
    ...(moved.length ? {} : { code: failed[0]?.code, error: failed[0]?.error || "Nothing was moved to the trash" }) });
});
app.get("/api/system/files/trash", requireAuthJson, (req, res) => {
  res.json({ success: true, items: readTrashIndex().sort((a, b) => b.deletedAt - a.deletedAt) });
});
app.post("/api/system/files/trash/restore", requireAuthJson, (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids : [];
  const index = readTrashIndex();
  const restored = [], failed = [];
  for (const id of ids) {
    const item = index.find(i => i.id === id);
    if (!item) continue;
    let destination = resolveVirtualPath(item.from);
    if (!destination || destination.isReadOnly || !fs.existsSync(destination.realPath)) destination = resolveVirtualPath("/home");
    try {
      const finalName = uniqueName(destination.realPath, item.name);
      fs.renameSync(path.join(trashDirNow(), id), path.join(destination.realPath, finalName));
      index.splice(index.indexOf(item), 1);
      restored.push(finalName);
    } catch (e) { const { code, error } = describeFileError(e); failed.push({ name: item.name, code, error }); }
  }
  writeTrashIndex(index);
  res.json({ success: restored.length > 0, restored, failed, code: failed[0]?.code, error: failed[0]?.error });
});
app.post("/api/system/files/trash/empty", requireAuthJson, async (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids : null;   // null = everything
  const failed = [];
  for (const item of readTrashIndex()) {
    if (ids && !ids.includes(item.id)) continue;
    try { await fs.promises.rm(path.join(trashDirNow(), item.id), { recursive: true, force: true }); }
    catch (e) { const { code, error } = describeFileError(e); failed.push({ name: item.name, code, error }); }
  }
  writeTrashIndex(readTrashIndex()); // read again: something may have been thrown away meanwhile
  res.json({ success: failed.length === 0, failed, code: failed[0]?.code, error: failed[0]?.error });
});

app.get("/api/system/files/content", requireAuthJson, (req, res) => {
  const resolved = resolveVirtualPath(req.query.path);
  if (!resolved || !resolved.realPath) return res.status(403).json({ success: false, error: "Access denied" });
  // SECURITY (A-03): the /device tree mirrors the entire host filesystem. Listing it
  // is acceptable, but streaming the CONTENT of arbitrary host files over HTTP turns
  // this into a file-exfiltration endpoint (SSH keys, browser data, credentials).
  // Reading file content is limited to the hyadeOS home area.
  if (resolved.isReadOnly) return res.status(403).json({ success: false, error: "Reading file content outside the home area is not allowed." });

  if (!validEntryName(req.query.name)) return res.status(400).json(BAD_NAME);
  const target = resolveHomeEntry(req.query.path, req.query.name);
  const stat = target && fs.statSync(target.full, { throwIfNoEntry: false });
  if (!stat) return res.status(404).json(NOT_FOUND);
  if (stat.isDirectory()) return res.status(400).json({ success: false, error: "Target is a directory" });
  res.json({ success: true, content: fs.readFileSync(target.full, "utf8") });
});

app.post("/api/system/files/content", express.json({ limit: "25mb" }), (req, res) => {
  const body = req.body || {};
  const resolved = resolveVirtualPath(body.path);
  if (!resolved || resolved.isReadOnly) return res.status(403).json(NOT_WRITABLE);
  if (!validEntryName(body.name)) return res.status(400).json(BAD_NAME);
  const target = resolveHomeEntry(body.path, body.name);
  if (!target) return res.status(403).json(NOT_WRITABLE);
  // "New file" must never empty an existing file with the same name.
  const existing = fs.statSync(target.full, { throwIfNoEntry: false });
  if (existing && (body.createOnly || existing.isDirectory())) return res.status(409).json(NAME_TAKEN);
  const text = typeof body.content === "string" ? body.content : "";
  const file = existing ? fs.realpathSync(target.full) : target.full;
  try { writeFileAtomic(file, text, { mode: existing ? existing.mode & 0o777 : 0o644 }); }
  catch (error) {
    // Windows does not let a file that another program has open be replaced, but it can still be written.
    if (!existing || !["EPERM", "EBUSY", "EACCES"].includes(error.code)) throw error;
    fs.writeFileSync(file, text);
  }
  res.json({ success: true });
});

// The last word on every request: an address of the API that does not exist, and whatever went wrong. Always
// JSON for the API, always without the folders and the code of this computer (those go to the log).
app.use("/api", (req, res) => res.status(404).json({ success: false, code: "NO_ROUTE", error: "This function does not exist in this version of hyadeOS." }));
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error.code === "LIMIT_FILE_SIZE" || error.type === "entity.too.large") {
    return res.status(413).json({ success: false, code: "FILE_TOO_LARGE", error: "The file is too large." });
  }
  if (error instanceof multer.MulterError || (error.status >= 400 && error.status < 500)) {
    return res.status(error.status || 400).json({ success: false, code: "BAD_REQUEST", error: "The request could not be read." });
  }
  console.error(`${req.method} ${req.path} failed:`, error);
  const { status, ...answer } = describeFileError(error);
  res.status(status).json({ success: false, ...answer });
});

// SECURITY (A-01): bind only to the loopback interface. The backend is a local
// companion to the Electron shell, not a network service. Binding to all
// interfaces previously exposed every API route to the whole LAN. A deployment
// that genuinely needs remote access must set HYADEOS_BIND_HOST explicitly and
// is expected to add TLS + authentication in front of it.
const BIND_HOST = envVar("BIND_HOST") || '127.0.0.1';
// Storage limitation (GDPR art. 5.1.e): error logs are deleted after 30 days and capped at 256 KB.
function pruneLogs() {
  const maxAge = 30 * 24 * 60 * 60 * 1000, maxSize = 256 * 1024;
  for (const name of ["mail-error.log", "update-error.log"]) {
    const file = path.join(__dirname, name);
    try {
      const stat = fs.statSync(file);
      if (Date.now() - stat.mtimeMs > maxAge) fs.rmSync(file, { force: true });
      else if (stat.size > maxSize) fs.writeFileSync(file, fs.readFileSync(file).subarray(-maxSize));
    } catch (e) { if (e.code !== "ENOENT") console.error(`Could not prune ${name}:`, e); }
  }
}
pruneLogs();
cron.schedule("0 3 * * *", pruneLogs);

// Install mode (see "UPDATING IN TWO STEPS") never serves anything.
const INSTALLING_UPDATE = envVar("APPLY_STAGED") === "1";
httpServer = INSTALLING_UPDATE ? null : app.listen(PORT, BIND_HOST, () => console.log(`kernel booted on [${currentOS}] at http://${BIND_HOST}:${PORT}`));
if (httpServer && WEB_PROXY_ON) webProxy.attachWispUpgrade(httpServer, { allowed: req => !config.passwordHash || hasValidSession(req) });

// The link watcher (lib/network/watch.js): joins the remembered Wi-Fi network at start and again when the link
// drops, waiting longer after each failure (only where the driver can reconnect: FreeBSD; elsewhere the system
// does it), and checks from time to time that the Internet answers behind the link. The Internet check asks
// the host the updater already uses, and can be turned off with `config.network.internetCheck = false`.
if (!INSTALLING_UPDATE) {
  const { createLinkWatcher, createInternetProbe } = require("./lib/network/watch");
  const realProbe = createInternetProbe({ url: envVar("HYADEOS_INTERNET_CHECK_URL") || "https://api.github.com/" });
  createLinkWatcher({
    manager: networkManager,
    probe: async () => (config.network && config.network.internetCheck === false ? "unknown" : realProbe()),
    log: message => console.log(message),
  }).start();
}

// Third-party Store apps (see THIRD-PARTY APP ISOLATION): static files only, on their
// own origin. Nothing here can reach the shell's API, cookies or storage.
const APP_SANDBOX_CSP = [
  "default-src 'self' https: data: blob:",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' https:",
  "style-src 'self' 'unsafe-inline' https:",
  "img-src 'self' data: blob: https:",
  "media-src 'self' data: blob: https:",
  "font-src 'self' data: https:",
  "connect-src 'self' https:",
  "object-src 'none'",
  "base-uri 'self'",
  `frame-ancestors ${[...SHELL_ORIGINS].join(" ")}`
].join("; ");
const appsApp = express();
appsApp.disable("x-powered-by");
appsApp.use(checkHost);
appsApp.use((req, res, next) => {
  res.setHeader("Content-Security-Policy", APP_SANDBOX_CSP);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  if (req.method !== "GET" && req.method !== "HEAD") return res.status(405).end();
  next();
});
appsApp.use("/apps/:appId", (req, res, next) => {
  if (!thirdPartyAppIds().has(req.params.appId)) return res.status(404).end();
  const root = path.join(__dirname, "desktop", "apps", req.params.appId);
  let file;
  try { file = path.join(root, decodeURIComponent(req.path)); } catch (e) { return res.status(400).end(); }
  if (!realInside(root, file)) return res.status(404).end(); // a link that leaves the app's own folder
  express.static(root, { dotfiles: "deny", fallthrough: false })(req, res, next);
});
// Shared fonts and icons, so apps can match the system look.
for (const shared of ["fonts", "icons", "sdk"]) {
  appsApp.use(`/desktop/assets/${shared}`, express.static(path.join(__dirname, "desktop", "assets", shared), { fallthrough: false }));
}
appsApp.use((req, res) => res.status(404).end());
appsApp.use((error, req, res, next) => res.headersSent ? next(error) : res.status(error.status || 500).end());
const appsServer = INSTALLING_UPDATE ? null : appsApp.listen(APPS_PORT, BIND_HOST);
appsServer?.on("error", error => console.error("[apps] isolated app server could not start:", error.message));
if (INSTALLING_UPDATE) runStagedInstall();
httpServer?.on('error', error => {
  console.error('kernel failed to bind its HTTP server:', error);
  process.exit(1);
});