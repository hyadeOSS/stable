// Windows: lib/windows-radios.ps1 (the Windows Runtime Wi-Fi APIs, no administrator rights) for the radio,
// scans and joining a network with a password; netsh for what it does well (state, remembered networks,
// forgetting, leaving). Everything is execFile with arguments, and the password goes through an
// environment variable, never the command line.
"use strict";

const os = require("node:os");
const path = require("node:path");
const { NetworkError } = require("../manager");
const { createRunner, ipv4Of } = require("./run");

const SCRIPT = path.join(__dirname, "..", "..", "windows-radios.ps1");

// netsh wlan show interfaces. "State : connected" and "SSID : name" ("BSSID" lines must not count as SSID).
function parseInterfaces(text) {
  const t = String(text);
  const ssid = (t.match(/^\s*SSID\s*:\s*(.+)$/m) || [])[1];
  const state = (t.match(/^\s*State\s*:\s*(.+)$/m) || [])[1];
  const connected = !!ssid && (!state || /^connected$/i.test(state.trim()));
  return { ssid: connected ? ssid.trim() : "", associated: connected, hasAdapter: /^\s*Name\s*:/m.test(t) };
}

// netsh wlan show profiles: "    All User Profile     : Name", in the language of Windows ("Tutti i profili
// utente    : Nome"): any indented "text : name" line is a profile, the headings are not indented.
function parseProfiles(text) {
  const names = [];
  for (const line of String(text).split(/\r?\n/)) {
    const match = line.match(/^\s+[^\s:][^:]*:\s*(.+?)\s*$/);
    if (match && !names.includes(match[1])) names.push(match[1]);
  }
  return names;
}

// The status word the Windows Runtime gives when joining fails.
function joinError(status) {
  if (status === "InvalidCredential" || status === "UnsupportedAuthenticationProtocol") return new NetworkError("BAD_PASSWORD", "Could not join. Check the password.", status);
  if (status === "NetworkNotAvailable") return new NetworkError("FAILED", "That network is not in range.", status);
  if (status === "Timeout") return new NetworkError("TIMEOUT", "The Wi-Fi took too long to answer. Try again in a moment.", status);
  return new NetworkError("FAILED", "Unable to connect to the network.", status);
}

function createWin32Driver({ run = createRunner({ timeout: 30000 }), networkInterfaces = os.networkInterfaces } = {}) {
  const powershell = async (args, env) => {
    const { stdout } = await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", SCRIPT, ...args], { env });
    let result;
    try { result = JSON.parse(stdout); } catch { throw new Error("The Wi-Fi helper gave an unreadable answer."); }
    if (!result.success && !result.status) throw new Error(result.error || "Radio command failed");
    return result;
  };
  const netsh = args => run("netsh", args);

  return {
    name: "win32",
    async available() {
      const result = await powershell(["-Action", "status"]);
      return result.wifi !== null && result.wifi !== undefined;
    },
    async status() {
      const radio = await powershell(["-Action", "status"]);
      const up = radio.wifi === true;
      const info = up ? parseInterfaces((await netsh(["wlan", "show", "interfaces"]).catch(() => ({ stdout: "" }))).stdout) : { ssid: "", associated: false };
      const ip = info.associated ? ipv4Of(networkInterfaces(), name => /wi-?fi|wlan|wireless/i.test(name)) : "";
      return { up, ssid: info.ssid, associated: info.associated, ip };
    },
    async scan() {
      // A live scan: netsh only reads the list Windows last cached.
      const scan = await powershell(["-Action", "scan"]);
      const info = parseInterfaces((await netsh(["wlan", "show", "interfaces"]).catch(() => ({ stdout: "" }))).stdout);
      const networks = [].concat(scan.networks || [])
        .map(n => ({ ssid: n.ssid, signal: n.signal, secured: !!n.secured, connected: n.ssid === info.ssid }))
        .sort((a, b) => b.connected - a.connected || b.signal - a.signal);
      return { networks };
    },
    async connect(ssid, password, { onPhase } = {}) {
      if (onPhase) onPhase("joining");
      if (!password) {
        const saved = await this.saved().catch(() => []);
        if (saved.includes(ssid)) { await netsh(["wlan", "connect", `name=${ssid}`]); return; }
      }
      const result = await powershell(["-Action", "connect", "-Ssid", ssid], { HYADEOS_WIFI_PASSWORD: password || "" });
      if (!result.success) throw result.status ? joinError(result.status) : new Error(result.error || "Unable to connect to the network.");
    },
    async disconnect() { await netsh(["wlan", "disconnect"]); },
    async setPower(on) { await powershell(["-Action", "set", "-Kind", "WiFi", "-On", on ? "1" : "0"]); },
    async saved() { return parseProfiles((await netsh(["wlan", "show", "profiles"])).stdout); },
    async forget(ssid) { await netsh(["wlan", "delete", "profile", `name=${ssid}`]); },
  };
}

module.exports = { createWin32Driver, parseInterfaces, parseProfiles, joinError };
