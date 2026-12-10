# The network manager

Everything that touches the Wi-Fi radio goes through **one queue** in the kernel (`lib/network/`). Before, the
HTTP routes called the commands directly, so two scans, or a scan and a connect, or the boot-time reconnect
and a click, could run at the same time and break each other (the root helper restarts the supplicant and
rebuilds the interface): that was behind the empty network lists and the "kill EPERM" notification.

## What it guarantees

- **One operation at a time.** A scan, a connect, a disconnect, a power change, a forget and the reconnect
  wait for each other. A scan that is still waiting when a connect arrives is dropped; while a connect runs, a
  scan request gets the last list back marked `stale` instead of waiting.
- **Scans are kept 10 s**, and two callers share one scan. `force` asks for a new one.
- **A failure is an error, never an empty list.** Every error has a `code` (`NO_RADIO`, `NO_SETUP`,
  `TIMEOUT`, `BAD_PASSWORD`, `NEEDS_PASSWORD`, `INVALID`, `UNSUPPORTED`, `FAILED`), a locale `key`
  (`net.error.timeout`, ...) and an English `message`. The old list is kept when a scan fails.
- **The state is in memory**: `status` answers from memory (refreshed every 3 s at most, and after every
  operation) and says what is happening (`op`, `target`, `phase`, `startedAt`, `queued`).
- A radio that is plugged in later is found: "no radio" is remembered for 15 s only.

## Routes

| Route | What |
|---|---|
| `GET /api/network/status` | the state (`?fresh=1` reads it again): `available, radio, connected, ip, networks, scannedAt, stale, saved, op, target, phase, startedAt, queued, error` |
| `GET /api/network/events` | Server-Sent Events: the state now, then after every change |
| `GET /api/network/saved` | names of the remembered networks (never passwords) |
| `POST /api/network/scan` | `{ force? }` |
| `POST /api/network/connect` | `{ ssid, password? }`. A protected network never joined and not remembered answers `409 NEEDS_PASSWORD`; a wrong password `422 BAD_PASSWORD` |
| `POST /api/network/disconnect` | leave the network, keep it remembered, no automatic reconnect until the user joins again |
| `POST /api/network/power` | `{ on }` |
| `POST /api/network/forget` | `{ ssid }` |

Connect, disconnect, power and forget are for administrators; every state-changing call is limited to 12 per
10 s (`429`). The old routes (`/api/system/networks`, `/api/system/connect-wifi`, the Wi-Fi switch of
`/api/system/quick-settings`) use the same manager.

## Drivers

`lib/network/manager.js` does not know any operating system. A driver (`lib/network/drivers/`) gives it
`available, status, scan, connect, disconnect, setPower, saved, forget, reconnect, refresh`.
FreeBSD has one (`drivers/freebsd.js`, over `lib/system/freebsd.js` and the root helper). Linux, Windows and
macOS still use the commands in `server.js` and answer "no radio" here; they move in a later step.

## Helper version 4

The root helper gained two verbs: `list` (the names of the remembered networks) and `disconnect`.
**After updating, run the setup again** (`sh freebsd/setup-wifi.sh <user> --country IT --regdomain ETSI`), or the
Wi-Fi panel asks for it.

## The link watcher (`lib/network/watch.js`)

Started by `server.js`. Every 15 s it reads the manager's state (`status({ fresh: true })`). If the link is down, the
radio is up, the person did not disconnect or power Wi-Fi off (`manager.linkWanted()`) and nothing else is running,
it queues `reconnect()`; after a failed try it waits 3 s, 20 s, 1 min, 2 min, 5 min. `radio-off`, `nothing-known` and
`unsupported` pause it until a connect succeeds or `nudge()` is called. While connected it probes the Internet (HTTPS
`HEAD` to `api.github.com`, or `HYADEOS_INTERNET_CHECK_URL`; plain HTTP tells a login page from no Internet) on a new
link and every 2 min, and `manager.setInternet()` puts `internet: unknown | online | offline | captive` in the
snapshot (`GET /api/network/status`). `config.network.internetCheck = false` turns the probe off.
