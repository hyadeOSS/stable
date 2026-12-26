// The checks every request goes through before a route sees it. They are pure functions, so they can be
// tested without starting the kernel. All of them work on the address as the routes will understand it:
// Express ignores letter case and a final slash, and the static file server decodes and tidies the path,
// so a check on the raw text would not protect what is really served.
"use strict";

const path = require("node:path");
const net = require("node:net");

// "/API/Users/Create/" -> "/api/users/create"
function routeOf(requestPath) {
  return String(requestPath || "/").toLowerCase().replace(/\/+$/, "") || "/";
}

// The kernel answers to this computer's own names and to plain IP addresses. Another web site can point its
// own name at 127.0.0.1, but it cannot do that with an address, so its requests never get past this.
function isAllowedHost(hostHeader, extraNames = []) {
  if (hostHeader === undefined || hostHeader === "") return true; // HTTP/1.0 clients on this computer
  const host = String(hostHeader).trim().toLowerCase();
  const name = host.startsWith("[") ? host.slice(1, host.indexOf("]")) : host.replace(/:\d+$/, "").replace(/\.$/, "");
  return name === "localhost" || net.isIP(name) > 0 || extraNames.some(extra => String(extra).trim().toLowerCase() === name);
}

// What can be read before signing in: the login, lock and boot screens need these and nothing else.
const PUBLIC_READS = [
  /^\/api\/system\/(health|boot-assets)$/, /^\/api\/users\/(login-list|me\.js|avatar\/[^/]+)$/,
  /^\/api\/browser\/wallpaper$/, /^\/api\/spotify\/(login|callback)$/
];
function readNeedsSession(requestPath) {
  const route = routeOf(requestPath);
  if (!/^\/(api|get-settings|sysinfo)(\/|$)/.test(route)) return false;
  return !PUBLIC_READS.some(pattern => pattern.test(route));
}

// `requestPath` is what follows /desktop. -> null (serve it) or { status, reason }
//   blocked: folder names under apps/ this account may not open; isolated: Store apps with their own origin.
function desktopFileProblem(requestPath, { isolated = new Set(), blocked = new Set() } = {}) {
  let decoded;
  try { decoded = decodeURIComponent(requestPath); } catch { return { status: 400, reason: "bad-address" }; }
  // Windows treats these as other spellings of the same file, so no real link uses them.
  if (/[\\:\0]/.test(decoded) || decoded.split("/").some(part => /[. ]$/.test(part) && part !== "." && part !== "..")) return { status: 404, reason: "bad-address" };
  const file = path.posix.normalize("/" + decoded).toLowerCase();
  if (/^\/(home(\/|$)|notes-db\.json)/.test(file)) return { status: 404, reason: "private" };
  const app = (file.match(/^\/apps\/([^/]+)/) || [])[1];
  if (!app) return null;
  const has = set => [...set].some(id => String(id).toLowerCase() === app);
  if (has(isolated)) return { status: 403, reason: "isolated" };
  if (has(blocked)) return { status: 403, reason: "blocked" };
  return null;
}

// True for a request the browser says was started by another page (or by a Store app on its own port).
// The update streams are GETs because EventSource can do nothing else, so they check this.
function isForeignFetch(req) {
  const site = req.get("sec-fetch-site");
  return !!site && site !== "same-origin";
}

module.exports = { routeOf, isAllowedHost, readNeedsSession, desktopFileProblem, isForeignFetch };
