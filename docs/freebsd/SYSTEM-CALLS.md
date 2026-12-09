# System calls of the kernel and their FreeBSD counterparts

Read from `server.js` at the time of writing (line numbers drift: search for the command).
`process.platform` is `freebsd` on FreeBSD. The code has branches only for `win32`, `darwin` and
`linux`, so **every `linux`-only branch is skipped on FreeBSD** and a few `else` branches run a
Linux tool by accident (for example `iwgetid`, `nmcli`). A FreeBSD branch is needed in each row.

> **Nothing in the "FreeBSD" column has been run.** There is no FreeBSD machine in the
> development environment. Every entry is a starting point to check on a real FreeBSD 14.x
> install, and is marked *to verify*.

## Status (2.1.16)

`lib/system/freebsd.js` now holds volume (`mixer`), battery (`sysctl hw.acpi.battery.life`) and power-off
(`shutdown -p`), run with `execFile` (no shell), and `server.js` uses it when `process.platform` is
`freebsd`. Bluetooth answers "not available" there (HTTP 501, empty lists) instead of running Linux
tools. **Wi-Fi (2.1.26, root helper since 2.1.28)** is real: `ifconfig wlanN scan` lists networks, an open
network is joined with `ifconfig wlanN ssid NAME up`, a protected one through `wpa_supplicant`
(config in `/var/db/hyadeos/`, mode 0600, password never on a command line, log in
`/var/log/hyadeos-wpa.log`), then `dhclient`. The kernel runs as a normal user, so every change goes
through `doas` to one root-owned script (`freebsd/hyadeos-wifi.sh`, set up once with
`freebsd/setup-wifi.sh`): see `WIFI.md`. Covered by unit tests with a fake runner and an end-to-end
run with fake `ifconfig`/`wpa_supplicant`; **not yet tried with real `doas` or on the Atheros AR9462
of the test laptop**, where a plain `wpa_supplicant` once never associated. Linux, Windows and macOS code is unchanged. These
commands are covered by unit tests with a fake runner. Tried on a FreeBSD 15.2-RC2 VM (VirtualBox): kernel boots, `bcrypt` builds with `npm ci`, `/api/system/health` answers, `mixer` works (0-1 scale, fixed), no battery and no Wi-Fi in the VM. Wi-Fi, Bluetooth and a real battery are **not yet tried on hardware**.

`bcrypt` has no prebuilt binary for `freebsd`, but it compiles during `npm ci` (needs `gmake` and `python3`): `bcryptjs` is not needed.

## Hardware and system state

| What | Where (server.js) | Linux today | Windows / macOS today | FreeBSD candidate (to verify) |
| --- | --- | --- | --- | --- |
| Volume | `/api/system/set-volume` (~771) | `amixer -D pulse sset Master N%` | macOS `osascript`; Windows: no-op echo | `mixer vol=0.NN:0.NN` (mixer(8); **verified on 15.2-RC2: the scale is 0.00-1.00**, `vol=42:42` is clamped to 100%); `sysctl hw.snd.default_unit` to pick the card |
| Wi-Fi power | `setWifiPower` (~936) | `nmcli radio wifi on/off` | `networksetup`; PowerShell | `ifconfig wlan0 up/down` |
| Wi-Fi scan | `/api/system/networks` (~1055) | `nmcli ... dev wifi list --rescan yes` | `netsh wlan show networks`; macOS `airport -s` | `ifconfig wlan0 scan` (needs the interface up) |
| Wi-Fi status | (~886) | `iwgetid -r` | `netsh wlan show interfaces`; `airport -I` | `ifconfig wlan0` (`ssid`, `status`) |
| Wi-Fi connect | (~1159) | `nmcli dev wifi connect "SSID" password "..."` | `netsh wlan connect`; `networksetup` | `wpa_supplicant` + `/etc/wpa_supplicant.conf`, `service wpa_supplicant`, `dhclient wlan0`. Remembered networks and reconnect at start: helper verbs `reconnect` and `forget` (see `WIFI.md`) |
| Bluetooth power | `setBluetoothPower` (~942) | `rfkill unblock/block bluetooth` | `blueutil -p`; PowerShell | `service bluetooth start/stop`; `hccontrol` (netgraph) |
| Bluetooth list / connect | (~1179, ~1255) | `bluetoothctl devices / info / connect / disconnect` | `blueutil --paired` | `hccontrol inquiry`, `bthidd`, `hccontrol create_connection`. FreeBSD has no `bluetoothctl`; this is the largest gap |
| Battery present | `detectBattery` (~993) | `/sys/class/power_supply/BAT*` | `pmset`; PowerShell WMI | `sysctl hw.acpi.battery.life` (**on a VM without battery: `unknown oid`, handled as "no battery"; still to verify on a laptop**) and `acpiconf -i 0` |
| Brightness | quick settings (stored value only) | not applied by the kernel today | - | `backlight(8)` (`backlight -f /dev/backlight/backlight0 50`) or `sysctl hw.acpi.video` |
| Shutdown (rule) | automation rule `shutdown` (~3022) | `shutdown -h +1` | `shutdown.exe /s /t 60` | `shutdown -p +1` (`-p` powers off; `-h` only halts on FreeBSD) |
| Kernel stop / reboot | `/api/system/shutdown`, `/reboot` (~599) | exit the kernel process only | same | same: they do not touch the machine. For the PC itself see the next row |
| Power off / restart the computer | `GET/POST /api/system/power` (FreeBSD only) | not available | not available | `shutdown -p now` / `shutdown -r now`. `/sbin/shutdown` is `root:operator` mode 4554 (checked on 15.2-RC2): the kernel's user must be in the `operator` group. Not yet tried end to end on the VM |
| Process kill | `taskkill /pid N /T /F` (~3189) | process group kill | `taskkill` | `kill -TERM -<pgid>` (or `process.kill(-pid)`); already portable on Node |
| Disk volumes list | (~4654) | none (only Windows drive letters) | drive letters `A:`..`Z:` | `mount -p` / `getmntinfo`; ZFS: `zfs list` |

## Helpers the kernel runs

| What | Where | Command | FreeBSD |
| --- | --- | --- | --- |
| Unzip (Store apps, sandbox) | ~3315 | `unzip -o -q` | in base (`unzip` is in the base system on 14.x; *to verify* on the target image) |
| Zip export of a sandbox disk | ~3535 | `zip -r -q` | `pkg install zip`, or write it in the kernel (JSZip is already a dependency elsewhere) |
| `git pull`, `git clone` | ~2353, ~3547 | `git` | `pkg install git` |
| Node check of an app file | ~3562 | `process.execPath --check` | portable |
| Sandbox guest | ~3221 | `node sandbox-wrapper.js` | portable if `node` is on `PATH` |
| Kernel update helper | ~3945, ~3973 | `process.execPath` | portable |
| Terminal and remote exec | ~1434, ~4598 | `exec(command)` (user commands, password protected) | `/bin/sh` on FreeBSD: behaviour differs from Linux `bash`; check the Terminal app's expectations |

## Dependencies

| Package | Issue on FreeBSD | Plan |
| --- | --- | --- |
| `bcrypt` | native module, needs a build or a prebuilt binary for `freebsd` | build in place (`pkg install gmake python3`) or switch to `bcryptjs` (pure JS, slower but no build) |
| `express`, `multer`, `node-cron`, `@tomphttp/bare-server-node` | pure JS | none expected |
| Node.js | in the FreeBSD ports/pkg (`pkg install node22`) | check the version matches `engines` |

## Design consequence

Put every call in this file behind one module (for example `lib/system-layer.js`) with one
implementation per platform, so that adding FreeBSD means adding one file, and so that the future
Rust backend has a single list of capabilities to reimplement. Today the calls are spread over
about 20 places in `server.js`.
