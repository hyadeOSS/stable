# hyadeOS on FreeBSD: a guide for everyone

hyadeOS on FreeBSD is a small, closed system: the computer starts, logs in by itself and shows the hyadeOS
desktop full screen. There is no other desktop behind it. This page explains, in plain words, what you
can do with it, how to start it and what to do when something goes wrong. The details live in the other
pages of `docs/freebsd/` (linked at the end).

> Status: it runs on an Acer Aspire V5-57x (Legacy/BIOS, internal SSD) and on a VirtualBox VM
> (FreeBSD 15.2-RC2). It is **not** a finished product: see "What is not proven yet".

## What works

- Start from a USB stick or a virtual machine, straight into the hyadeOS login and desktop.
- The hyadeOS apps (Files, Notes, Store, Settings, ...), volume, shutdown and restart.
- **Wi-Fi**: list of networks, join with one click, remembered networks, reconnect after a restart
  (needs a one-time setup, below).
- **Browser**: the tabs open inside hyadeOS, never in a separate window (since 2.1.38).
- **Updates** from Settings > Updates, like on every other system.
- Installing the system on the computer's internal disk (script, see `INSTALL-TO-DISK.md`).

## What is not proven yet

- Installing on a real internal disk and starting in UEFI mode (the script exists and is tested with pretend
  commands only).
- Wi-Fi networks with a WPA password on the Atheros AR9462 of the test laptop; WPA3, enterprise and hidden
  networks are not handled at all.
- Bluetooth and the battery on real hardware.
- In the Browser: page zoom, find in page, the media controls of a tab, extensions and site icons are not
  there yet; some heavy sites may be slow or not work. Pages on `localhost` and on your home network are
  blocked on purpose.

## What you need

- A 64-bit PC (Intel/AMD). Tested: Legacy/BIOS boot.
- **RAM**: 1 GB is the minimum, 2 GB is comfortable (measured: the desktop about 515 MB, a heavy page such as
  GitHub about 800 MB). A swap area is used when memory runs low; the installer makes 4 GB of it.
- A network cable or a Wi-Fi card that FreeBSD supports.
- A USB stick with the hyadeOS image, or a VM (`TRY-ON-A-VM.md`).

## Start it

1. Start the computer from the stick (the boot menu key depends on the computer: F12, Esc, F2...).
2. The star appears, then the hyadeOS login. The first time, create your account and password.
3. To keep it on the computer, install it on the internal disk with `INSTALL-TO-DISK.md`. **That erases the
   whole disk** you choose; try `--dry-run` first.

Console keys: **Alt+F2** (and F3...) opens a text login, **Alt+F1** goes back to the desktop. Use them to
repair things. On the console, `su -` gives you root.

## Wi-Fi

The first time, as root, run the setup once (`<user>` is the user that runs hyadeOS, for example `davide`):

```sh
sh freebsd/setup-wifi.sh <user> --country IT --regdomain ETSI
```

Then use the Wi-Fi panel as usual. Networks you join are remembered and joined again after a restart.
Run the setup again after an update that changes `freebsd/hyadeos-wifi.sh` (the panel tells you). More in
`WIFI.md`.

## The Browser

Open the Browser app and type an address or a search. Each tab is a page of the hyadeOS proxy: the web
page is fetched by the computer and shown inside the tab, so nothing opens outside hyadeOS. The first page
after a start takes a few seconds while the engine starts. Back, forward, reload and stop work as usual.

The package `gstreamer1-plugins-good` must be installed: without it the web engine crashed on pages that
play or prepare media (GitHub did). `pkg install gstreamer1-plugins-good` fixes it. More in `WEB-PROXY.md`.

## Updating

Settings > Updates. The kernel restarts by itself. If a FreeBSD-specific part changed (the Wi-Fi helper), the
release notes say what to run again.

## Memory and swap

`swapinfo -h` shows the swap. A system installed with the script has a 4 GB swap partition. A stick running
without swap can get one for a test (as root): `zfs create -V 2g -o org.freebsd:swap=on -o compression=off -o sync=disabled <pool>/swap`
then `swapon /dev/zvol/<pool>/swap` (it does not survive a restart). Swap on a USB stick is slow and wears it.

## When something goes wrong

| What you see | What to do |
|---|---|
| Black screen or a text console after the boot | Alt+F2, log in, as root `sh freebsd/setup-kiosk.sh --undo <user>`, then send what you saw (`KIOSK.md`) |
| "Wi-Fi needs a one-time setup" in the panel | Run the Wi-Fi setup above |
| The list of networks is empty after switching Wi-Fi off and on | Update to 2.1.31 or later and run the Wi-Fi setup again |
| The browser closes when a page opens | Install `gstreamer1-plugins-good`, start again |
| A browser tab stays empty | Reload it; if it stays empty, send the end of `/var/log/hyadeos.log` and a photo |
| `EADDRINUSE` when starting the kernel by hand | An old copy is alive: `pkill -f "node server.js"` |
| `git` says "dubious ownership" | Run it as the normal user, not as root: `su <user> -c 'cd ~/hyadeos && git pull'` |
| Shutdown or Restart say "this account may not turn the computer off" | Put the user in the `operator` group: `pw groupmod operator -m <user>` |

## Good habits

- Choose a strong password for your account and for your Wi-Fi, and never post a photo that shows them.
- An image of the system made from a computer that has your account on it **includes that account**: clean it
  before you give it to someone.
- Keep a second console login (Alt+F2) working: it is how you repair the system.

## The other pages

`ROADMAP.md` (where this is going), `TRY-ON-A-VM.md`, `KIOSK.md` and `AUTOSTART.md` (how it starts),
`WIFI.md`, `WEB-PROXY.md` and `SHELL-CHECK.md` (the browser), `INSTALL-TO-DISK.md`, `SYSTEM-CALLS.md`
(what the kernel asks FreeBSD to do).
