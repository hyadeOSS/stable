# Straight to the hyadeOS desktop (FreeBSD)

Status: **the script is tested here against a copy of the files (setup, running it twice, undo), but not yet run on FreeBSD.** The steps under "Try it on the VM" are the test.

After power on, the machine goes by itself: no boot menu, automatic login on the console, X starts, the browser opens hyadeOS full screen. The hyadeOS login screen is still the lock: the automatic login is only the FreeBSD user that runs the desktop.

The chain is:

1. `/boot/loader.conf` (silent boot): `beastie_disable="YES"`, `loader_logo="none"`, `loader_color="NO"`, `verbose_loading="NO"`, `boot_mute="YES"` and `autoboot_delay="0"` (no menu, no FreeBSD logo, no countdown, no loader or kernel text). `/etc/rc.conf`: `rc_startmsgs="NO"` (no "Starting ..." lines). `HYADEOS_BOOT_DELAY=-1` makes the loader not wait at all and not accept a key; the default `0` is the safer one. Also silent: the `FreeBSD/amd64 (host) (ttyv0)` banner (`im=:` in the automatic-login entry), "Last login" and the message of the day (`~/.hushlogin`), and the text of `startx` (it goes to `~/.startx.log`). The screen is cleared before X starts.
2. `rc.d` service `hyadeos` (`freebsd/rc.d/hyadeos`, see `AUTOSTART.md`): starts the kernel.
3. `/etc/gettytab` + `/etc/ttys`: the first console (`ttyv0`) logs `<user>` in automatically (class `hyadeoslogin`).
4. `~<user>/.profile`: on `ttyv0` only, `exec startx` right after that login. A crash-loop guard keeps a broken X from restarting forever: after 3 starts within 2 minutes it stops, prints where to look (`~/.startx.log`, `/var/log/Xorg.0.log`) and leaves you at the console prompt; `startx` tries again.
5. Swap: if the machine has none (`swapinfo` empty and no swap line in `/etc/fstab`) the script adds 2 GB: a ZFS volume (`<pool>/hyadeos-swap`, turned on at boot by the `zvol` service) on a ZFS root, otherwise the file `/usr/swap0` with an `md99` line in `/etc/fstab`. `HYADEOS_SWAP=4g` picks another size, `HYADEOS_SWAP=0` skips it, and `--undo` removes what it made.
5. `~<user>/.xinitrc`: `openbox`, wait up to 60 s for the kernel to answer, then `surf -F http://127.0.0.1:3000/boot`: the hyadeOS start page (the star and its animation), which opens the desktop when everything is ready. It stays at least 3 seconds (`?min=3000`, change with `HYADEOS_BOOT_MIN`) and plays the `pulse` animation (`HYADEOS_BOOT_ANIM=zoom|pulse|orbit`, the same three as in Settings > Functions Lab > Boot animation), because on this system everything is ready within half a second and the logo would otherwise be a flash.

`freebsd/setup-kiosk.sh <user>` does 1, 3, 4 and 5. Each file it touches is first copied once to `<file>.hyadeos-orig`, and `--undo` puts them all back.

## Safety

- Only `ttyv0` is changed. The other consoles (Alt+F2, Alt+F3 ...) and SSH keep the normal login, so you can always get in to repair or undo.
- If X or the browser stops, the session ends and FreeBSD logs in again and restarts it. If it keeps failing, init slows it down ("getty repeating too quickly") instead of spinning.
- Needs the packages `openbox surf-browser xorg-minimal xinit gstreamer1-plugins-good` (the last one: without GStreamer's audio module the shell's WebKit crashed on pages that touch media, GitHub for one) (the script warns if one is missing), and the user in the `video` and `operator` groups (`operator` for Shutdown / Reboot).
- The user's shell must be `sh` (the default). With another shell, put the `exec startx` block in that shell's login file instead.

## Try it on the VM

As `davide`, get the branch (git as root is refused: "dubious ownership"):

```sh
cd hyadeos
git fetch origin
git checkout feat/freebsd-kiosk
git pull
```

As root (`su -`):

```sh
sh /home/davide/hyadeos/freebsd/setup-kiosk.sh davide
shutdown -r now
```

Expected: no boot menu, the machine logs in by itself and opens the hyadeOS login screen full screen with nothing typed. If the screen stays black or on a text console, press Alt+F2, log in, and run `sh /home/davide/hyadeos/freebsd/setup-kiosk.sh --undo davide` (as root), then send what you saw and the end of `~/.xorg.log` / `/var/log/Xorg.0.log`.

## What the star animation can and cannot cover

The animated star is a web page, so it can only play once X and the browser are running. Before that, FreeBSD itself is starting (loader, kernel, services); the settings above make that a black screen. The FreeBSD logo that `boot_mute` shows is replaced by the hyadeOS star (`/boot/images/hyadeos-splash.png`, `splash=` and `shutdown_splash=` in `loader.conf`; same format as FreeBSD's own: 240x200 PNG, RGBA). On a machine that boots in BIOS mode the first lines (`BTX loader`, `BIOS drive C: is disk0`) are printed before `loader.conf` is read and stay. Two things cannot be hidden from here: the logo of the computer's firmware (BIOS/UEFI, drawn before FreeBSD starts), and a real kernel panic or a failing disk, which still print their text. Not tried on a real machine yet: the exact loader behaviour comes from `loader.conf(5)`; if something is off, `sh freebsd/setup-kiosk.sh --undo <user>` puts every file back. A still picture at that stage (a boot splash image for the console) is possible but is not done here and is not tested on this VM.

## What the VM actually uses (measured)

On the VirtualBox VM (BIOS boot, 15.2-RC2) Xorg uses the `vesa` driver, not `scfb` (`scfb` is dropped: "no matching config section"), draws in software (`DRISWRAST`) and the screen is 1024x768. Windows are therefore kept inside the screen by the desktop. A real PC with UEFI may use a different driver; that is not measured yet.

## Not covered yet

A boot splash image for the first seconds, a real shutdown/logout path from inside the browser kiosk (Shutdown and Reboot already work), and Wi-Fi/Bluetooth/battery on real hardware.

## Stale ZFS pool name in the boot messages

If the boot shows `cannot import 'zroot': no such pool or dataset` and `Import of zpool cache /boot/zfs/zpool.cache failed`, the pool cache still remembers a pool that has another name now (the disk was installed as `zroot` and later renamed). Do not remove `zfs_load` (the system is on ZFS). Rewrite the cache with the pool that is really there (`zpool list` gives its name):

```sh
cp -p /boot/zfs/zpool.cache /root/zpool.cache.bak
zpool set cachefile=/boot/zfs/zpool.cache <pool>
strings /boot/zfs/zpool.cache | grep -c <old name>   # 0
```
