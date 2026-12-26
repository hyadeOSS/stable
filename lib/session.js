// hyadeOS builder note: login sessions and the account-password brute-force guard.
//
// SESSION AUTHENTICATION (A-02): the backend used to trust every caller. On successful
// login it now issues a signed, HttpOnly, SameSite=Strict session cookie, required for
// every state-changing request. SameSite=Strict also means a malicious web page the user
// visits cannot drive these routes through the browser (CSRF, C-05 / M-05).

const fs = require("fs");
const crypto = require("crypto");

const SESSION_COOKIE = "mw_session";
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12h

const sha256 = text => crypto.createHash("sha256").update(text).digest("hex");

// The signing secret is persisted so sessions survive the frequent backend respawns
// (updates, reboots). It lives in its own file, never in config.json (which is sent to
// the frontend), and is gitignored. A key whose hash is in `leakedKeyHashes` was once
// published online, so anyone could sign sessions with it: it is replaced.
function loadSessionSecret(keyFile, leakedKeyHashes = new Set()) {
  try {
    const secret = fs.readFileSync(keyFile, "utf8").trim();
    if (!secret) throw new Error("empty");
    if (leakedKeyHashes.has(sha256(secret))) {
      console.warn("[auth] This session key was published online; generating a new one.");
      throw new Error("leaked");
    }
    return secret;
  } catch (e) {
    const secret = crypto.randomBytes(32).toString("hex");
    try { fs.writeFileSync(keyFile, secret, { mode: 0o600 }); }
    catch (writeErr) { console.warn("[auth] Could not persist session key:", writeErr.message); }
    return secret;
  }
}

function parseCookies(req) {
  const out = {};
  String(req.headers.cookie || "").split(";").forEach(part => {
    const i = part.indexOf("=");
    if (i > -1) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  });
  return out;
}

// fingerprintOf(uid): the account's password hash (or ""), so changing a password ends the sessions opened with
// the old one. cookieName: each kernel on this computer (Sandbox guests run on other ports) needs its own,
// because browsers share cookies between ports.
function createSessions({ keyFile, leakedKeyHashes, secureCookie = false, cookieName = SESSION_COOKIE, fingerprintOf = () => "" }) {
  const secret = loadSessionSecret(keyFile, leakedKeyHashes);
  const hmac = (prefix, payloadB64) => crypto.createHmac("sha256", secret).update(prefix + payloadB64).digest("base64url");
  const signedEquals = (sig, expected) => {
    const a = Buffer.from(sig || "");
    const b = Buffer.from(expected);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  };
  const decode = payloadB64 => JSON.parse(Buffer.from(payloadB64, "base64url").toString());

  const fingerprint = uid => hmac("password:", String(fingerprintOf(uid || null) || "")).slice(0, 16);
  // Signed-out sessions. Only until a restart: their cookie is gone from the browser anyway.
  const ended = new Map();
  function endSession(req) {
    const session = readSession(req);
    if (!session) return;
    for (const [id, exp] of ended) if (exp < Date.now()) ended.delete(id);
    ended.set(session.sid, Date.now() + SESSION_TTL_MS);
  }

  // uid: which account signed in (see lib/users.js); none for the owner. sid stays the same when a session is
  // renewed, so signing out also ends a renewal that was on its way.
  function issueSession(res, uid, sid = crypto.randomBytes(8).toString("hex")) {
    const payload = { exp: Date.now() + SESSION_TTL_MS, sid, fp: fingerprint(uid) };
    if (typeof uid === "string" && uid) payload.uid = uid;
    const payloadB64 = Buffer.from(JSON.stringify(payload)).toString("base64url");
    res.setHeader("Set-Cookie",
      `${cookieName}=${payloadB64}.${hmac("", payloadB64)}; HttpOnly; SameSite=Strict; Path=/; ` +
      `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}` + (secureCookie ? "; Secure" : ""));
  }

  function clearSession(res) {
    res.setHeader("Set-Cookie", `${cookieName}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`);
  }

  // The session's payload when its signature and expiry check out, otherwise null.
  function readSession(req) {
    const token = parseCookies(req)[cookieName];
    if (!token || token.indexOf(".") < 0) return null;
    const [payloadB64, sig] = token.split(".");
    if (!signedEquals(sig, hmac("", payloadB64))) return null;
    try {
      const payload = decode(payloadB64);
      if (typeof payload.exp !== "number" || Date.now() >= payload.exp || ended.has(payload.sid)) return null;
      return signedEquals(payload.fp, fingerprint(payload.uid)) ? payload : null;
    } catch (e) { return null; }
  }

  const hasValidSession = req => readSession(req) !== null;

  // A desktop that is in use stays signed in: past half of its time, a session gets a new cookie.
  function renewSession(req, res) {
    const session = readSession(req);
    if (session && session.exp - Date.now() < SESSION_TTL_MS / 2) issueSession(res, session.uid, session.sid);
  }

  // Per-app tokens for the endpoint permission model (see app-permissions.json).
  function signAppToken(appId) {
    const payloadB64 = Buffer.from(JSON.stringify({ appId, iat: Date.now() })).toString("base64url");
    return `${payloadB64}.${hmac("app:", payloadB64)}`;
  }

  function verifyAppToken(token) {
    if (typeof token !== "string" || token.indexOf(".") < 0) return null;
    const [payloadB64, sig] = token.split(".");
    if (!signedEquals(sig, hmac("app:", payloadB64))) return null;
    try { return decode(payloadB64); } catch (e) { return null; }
  }

  return { issueSession, clearSession, endSession, renewSession, hasValidSession, readSession, signAppToken, verifyAppToken };
}

// Brute-force protection for every account-password check: after 5 consecutive failures on an account, its
// checks are refused for 30 s, doubling up to 15 minutes. An attempt counts as failed from the moment it
// starts, so sending many at once does not get around the limit.
function createPasswordGuard(compareHash) {
  const states = new Map();
  const stateOf = account => {
    if (!states.has(account)) states.set(account, { failures: 0, lockedUntil: 0 });
    return states.get(account);
  };
  const lockSeconds = (account = "owner") => Math.max(0, Math.ceil((stateOf(account).lockedUntil - Date.now()) / 1000));
  async function comparePassword(candidate, hash, account = "owner") {
    if (!hash || lockSeconds(account) > 0) return false;
    const state = stateOf(account);
    if (++state.failures >= 5) state.lockedUntil = Date.now() + Math.min(15 * 60 * 1000, 30 * 1000 * 2 ** (state.failures - 5));
    const ok = typeof candidate === "string" && await compareHash(candidate, hash);
    if (ok) Object.assign(state, { failures: 0, lockedUntil: 0 });
    return ok;
  }
  return { comparePassword, lockSeconds };
}

const PASSWORD_MIN = 8;
// For new passwords only: a shorter one chosen before this rule keeps working.
function passwordProblem(password) {
  if (typeof password === "string" && password.length >= PASSWORD_MIN) return null;
  return { success: false, code: "PASSWORD_TOO_SHORT", params: { min: PASSWORD_MIN }, error: `Use a password of at least ${PASSWORD_MIN} characters.` };
}

module.exports = { SESSION_COOKIE, parseCookies, createSessions, createPasswordGuard, passwordProblem };
