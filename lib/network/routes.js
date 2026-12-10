// The HTTP face of the network manager. Handlers are thin: validate, call the manager, answer with the
// same JSON shape every time:
//
//   success   { success: true, ...snapshot }          (the snapshot is what GET /status returns)
//   failure   { success: false, code, key, error, reason }   `key` is a locale key, `error`/`reason` English
//
// GET  /api/network/status          the state, from memory (?fresh=1 reads it again)
// GET  /api/network/events          Server-Sent Events: the state now, then every change
// GET  /api/network/saved           names of the remembered networks
// POST /api/network/scan            { force? }
// POST /api/network/connect         { ssid, password? }
// POST /api/network/disconnect
// POST /api/network/power           { on }
// POST /api/network/forget          { ssid }
"use strict";

const STATUS_OF = {
  NO_RADIO: 501, UNSUPPORTED: 501, NO_SETUP: 503, TIMEOUT: 504, BAD_PASSWORD: 422,
  NEEDS_PASSWORD: 409, INVALID: 400, CANCELED: 409, FAILED: 500,
};

function failure(res, error) {
  const code = error && error.code && STATUS_OF[error.code] ? error.code : "FAILED";
  const body = {
    success: false, code, key: (error && error.key) || "net.error.failed",
    error: (error && error.message) || "Wi-Fi failed.", reason: (error && error.message) || "Wi-Fi failed.",
  };
  if (code === "NEEDS_PASSWORD") body.needsPassword = true;
  return res.status(STATUS_OF[code]).json(body);
}

// At most `limit` state-changing calls per `windowMs` (a stuck client clicking cannot pile up work).
function createLimiter({ limit = 12, windowMs = 10000, now = Date.now } = {}) {
  const hits = [];
  return () => {
    const t = now();
    while (hits.length && t - hits[0] > windowMs) hits.shift();
    if (hits.length >= limit) return false;
    hits.push(t);
    return true;
  };
}

function registerNetworkRoutes(app, { manager, requireAuth = (req, res, next) => next(), limiter = createLimiter(), heartbeatMs = 20000 } = {}) {
  const guarded = handler => async (req, res) => {
    if (!limiter()) return res.status(429).json({ success: false, code: "TOO_MANY", key: "net.error.too-many", error: "Too many requests. Try again in a moment.", reason: "Too many requests. Try again in a moment." });
    try { await handler(req, res); } catch (error) { failure(res, error); }
  };
  const text = (value, max = 200) => (typeof value === "string" && value.length <= max ? value : "");

  app.get("/api/network/status", requireAuth, async (req, res) => {
    const fresh = req.query && (req.query.fresh === "1" || req.query.fresh === "true");
    res.json({ success: true, ...(await manager.status({ fresh })) });
  });

  app.get("/api/network/saved", requireAuth, async (req, res) => {
    try { res.json({ success: true, saved: await manager.saved() }); } catch (error) { failure(res, error); }
  });

  app.get("/api/network/events", requireAuth, (req, res) => {
    res.set({ "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" });
    res.flushHeaders && res.flushHeaders();
    const send = snapshot => res.write(`event: state\ndata: ${JSON.stringify(snapshot)}\n\n`);
    send(manager.snapshot());
    const stop = manager.on("change", send);
    const beat = setInterval(() => res.write(": keep-alive\n\n"), heartbeatMs);
    if (beat.unref) beat.unref();
    req.on("close", () => { clearInterval(beat); stop(); });
  });

  app.post("/api/network/scan", requireAuth, guarded(async (req, res) => {
    const result = await manager.scan({ force: !!(req.body && req.body.force) });
    res.json({ success: true, ...result });
  }));

  app.post("/api/network/connect", requireAuth, guarded(async (req, res) => {
    const ssid = text(req.body && req.body.ssid, 64);
    if (!ssid) return failure(res, Object.assign(new Error("Invalid network name."), { code: "INVALID", key: "net.error.invalid" }));
    const password = typeof (req.body && req.body.password) === "string" ? req.body.password : "";
    res.json({ success: true, ...(await manager.connect(ssid, password)) });
  }));

  app.post("/api/network/disconnect", requireAuth, guarded(async (req, res) => {
    res.json({ success: true, ...(await manager.disconnect()) });
  }));

  app.post("/api/network/power", requireAuth, guarded(async (req, res) => {
    res.json({ success: true, ...(await manager.setPower(!!(req.body && req.body.on))) });
  }));

  app.post("/api/network/forget", requireAuth, guarded(async (req, res) => {
    const ssid = text(req.body && req.body.ssid, 64);
    if (!ssid) return failure(res, Object.assign(new Error("Invalid network name."), { code: "INVALID", key: "net.error.invalid" }));
    await manager.forget(ssid);
    res.json({ success: true, saved: await manager.saved() });
  }));
}

module.exports = { registerNetworkRoutes, createLimiter, STATUS_OF, failure };
