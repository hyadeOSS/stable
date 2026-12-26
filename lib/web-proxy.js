// Web pages without Electron's <webview> (FreeBSD shell): the kernel side of the Scramjet proxy.
//
// The page side lives in desktop/assets/vendor/scramjet/ and runs in a service worker that rewrites web
// pages. It reaches the internet through a Wisp server (a WebSocket that forwards TCP streams), which is
// this file. Because that is a way for a page to make the machine open connections, it is narrow:
//   - only for a logged-in session (when a password is set) and only from this same origin;
//   - TCP only, ports 80 and 443 only, public addresses only (no loopback, no home network, no
//     link-local), a cap on streams per connection.
// It is switched on for FreeBSD (or HYADEOS_WEB_PROXY=1); other systems have <webview> and never load it.
"use strict";

const { server: wisp, logging } = require("@mercuryworkshop/wisp-js/server");

// The service worker is served from /~/ so its scope covers only the proxy page and the frames it
// creates (prefix /~/sj/), not the whole desktop.
const SCOPE = "/~/";
const VENDOR = "/desktop/assets/vendor/scramjet";
const WISP_PATH = "/wisp/";

const SW_SOURCE = `importScripts("${VENDOR}/controller.sw.js");
addEventListener("fetch", event => {
  if ($scramjetController.shouldRoute(event)) event.respondWith($scramjetController.route(event));
});
`;

const SAFE_WISP_OPTIONS = Object.freeze({
  allow_tcp_streams: true,
  allow_udp_streams: false,
  allow_direct_ip: true,
  allow_private_ips: false,
  allow_loopback_ips: false,
  port_whitelist: [80, 443],
  stream_limit_total: 100,
  stream_limit_per_host: 20,
  parse_real_ip: false,
});

// The proxy page, its hub and its service worker fetch the engine's WebAssembly from a data: URL, which the
// kernel's page policy (connect-src 'self') refuses. Only paths under /~/ get this wider connect-src.
function proxyCsp(baseCsp) {
  return String(baseCsp).replace("connect-src 'self'", "connect-src 'self' data: blob:");
}
function isProxyPath(urlPath) {
  return typeof urlPath === "string" && urlPath.startsWith(SCOPE);
}

function enabled(platform = process.platform, env = process.env) {
  return env.HYADEOS_WEB_PROXY === "1" || (platform === "freebsd" && env.HYADEOS_WEB_PROXY !== "0");
}

// `overrides` is for tests only (they need a loopback target).
function configureWisp(overrides = {}) {
  logging.set_level(logging.WARN);
  Object.assign(wisp.options, SAFE_WISP_OPTIONS, overrides);
}

// Routes on the Express app: the service worker and the proxy page.
function registerWebProxyRoutes(app, { requireAuth, pagePath, hubPath }) {
  app.get(`${SCOPE}sw.js`, requireAuth, (req, res) => {
    res.set({ "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-cache", "Service-Worker-Allowed": SCOPE });
    res.send(SW_SOURCE);
  });
  app.get(`${SCOPE}test.html`, requireAuth, (req, res) => {
    res.set("Cache-Control", "no-cache");
    res.sendFile(pagePath, { dotfiles: "allow" });
  });
  // The page that carries the Browser app's tabs on machines without <webview>.
  if (hubPath) {
    app.get(`${SCOPE}hub.html`, requireAuth, (req, res) => {
      res.set("Cache-Control", "no-cache");
      res.sendFile(hubPath, { dotfiles: "allow" });
    });
  }
}

// WebSocket upgrades to /wisp/. Anything else is left to whoever else listens on "upgrade".
function attachWispUpgrade(httpServer, { allowed }) {
  httpServer.on("upgrade", (req, socket, head) => {
    const url = String(req.url || "");
    if (!url.startsWith(WISP_PATH)) return;
    const refuse = (code, text) => { socket.end(`HTTP/1.1 ${code} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); };
    // A page of another site must not be able to use this (cross-site WebSocket hijacking).
    const origin = req.headers.origin;
    if (origin) {
      let originHost = "";
      try { originHost = new URL(origin).host; } catch { /* stays empty */ }
      if (originHost !== req.headers.host) return refuse(403, "Forbidden");
    }
    let ok = false;
    try { ok = !!allowed(req); } catch { ok = false; }
    if (!ok) return refuse(401, "Unauthorized");
    wisp.routeRequest(req, socket, head);
  });
}

module.exports = { proxyCsp, isProxyPath, enabled, configureWisp, registerWebProxyRoutes, attachWispUpgrade, SAFE_WISP_OPTIONS, SW_SOURCE, SCOPE, VENDOR, WISP_PATH };
