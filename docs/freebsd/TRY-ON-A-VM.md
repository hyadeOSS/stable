# Try hyadeOS on a FreeBSD virtual machine

For developers who want to run hyadeOS on FreeBSD without real hardware. Follow the steps in order; each one says what you should see.

Status: the steps were run by hand on **FreeBSD 15.2-RC2 in VirtualBox (BIOS boot, 2 CPUs)**. Other FreeBSD versions, other hypervisors and UEFI are not tested. Wi-Fi, Bluetooth and battery do not exist in a VM, so they are not covered (see `SYSTEM-CALLS.md`).

You do **not** need the Tauri installer or the Windows installer for this: on FreeBSD the window is a browser (`surf`), the kernel is `node server.js`.

## What you need

- A FreeBSD VM with a normal user (below `<user>`) and root access (`su -` or `doas`/`sudo`). The user must be in the `video` and `operator` groups (`operator` is what allows Shutdown and Reboot from hyadeOS):

  ```sh
  pw groupmod video -m <user>
  pw groupmod operator -m <user>
  ```

  Log out and in again for the groups to apply.
- Network access from the VM (to install packages and clone the repository).
- RAM: measured on this VM, the login screen uses about 500 MB in total, the desktop about 515 MB, and with a heavy web page (GitHub in the browser) about 800 MB. The Node kernel alone is about 70-77 MB. Give the VM **at least 1 GB**; 2 GB is comfortable. These numbers are from one VM, not a guarantee for other machines.
- Disk: a few hundred MB for the packages plus the repository.

## 1. Install the packages (as root)

```sh
pkg install -y node22 git
pkg install -y openbox surf-browser xorg-minimal xinit gstreamer1-plugins-good
```

If `npm` is missing afterwards, also `pkg install -y npm-node22`. The `bcrypt` module is compiled on the VM, so `gmake` and `python3` may be needed if `npm ci` complains (`pkg install -y gmake python3`).

## 2. Get hyadeOS (as `<user>`, not root)

Git as root is refused ("dubious ownership"), so use the normal user:

```sh
git clone https://github.com/hyadeOSS/stable.git hyadeos
cd hyadeos
npm ci --omit=dev
```

Check that the kernel starts:

```sh
HYADEOS_PORT=3000 node server.js
```

Expected: `kernel booted on [freebsd] at http://127.0.0.1:3000`. In a second console (or after Ctrl+Z / `bg`): `fetch -qo - http://127.0.0.1:3000/api/system/health` answers with `ok`. Stop it with Ctrl+C.

(The kernel also opens a second port, 3000 + 1, for apps. If a restart says `EADDRINUSE`, an old copy is still alive: `pkill -f "node server.js"`.)

## 3. Start the kernel at boot (as root)

```sh
cp /home/<user>/hyadeos/freebsd/rc.d/hyadeos /usr/local/etc/rc.d/hyadeos
chmod 555 /usr/local/etc/rc.d/hyadeos
sysrc hyadeos_enable=YES hyadeos_user=<user> hyadeos_dir=/home/<user>/hyadeos
service hyadeos start
service hyadeos status
```

Expected: `hyadeos is running as pid ...`. Log: `tail -5 /var/log/hyadeos.log`. Details and settings: `AUTOSTART.md`.

## 4. Open the desktop

Easy way, by hand: as `<user>` on the console,

```sh
startx
```

If `~/.xinitrc` does not exist yet, create one with `openbox &` followed by `exec surf -F http://127.0.0.1:3000/`, or go to step 5 and let the script write it.

The hyadeOS login screen opens full screen. Create the first account there.

## 5. Optional: straight to the desktop at power on (kiosk)

As root:

```sh
sh /home/<user>/hyadeos/freebsd/setup-kiosk.sh <user>
shutdown -r now
```

After the reboot: no boot menu, automatic login on the first console, X, then the star animation and the hyadeOS login. Only the first console (`ttyv0`) is changed; Alt+F2 and SSH still give a normal login. To go back:

```sh
sh /home/<user>/hyadeos/freebsd/setup-kiosk.sh --undo <user>
```

Details: `KIOSK.md`.

## Reaching hyadeOS from your own browser (optional)

The kernel listens only on `127.0.0.1` inside the VM. To use it from the host, the simplest safe way is an SSH tunnel:

```sh
ssh -L 3000:127.0.0.1:3000 <user>@<vm-address>
```

then open `http://127.0.0.1:3000` on the host. Do not open the kernel to the network (`HYADEOS_BIND_HOST=0.0.0.0`) on a machine other people can reach.

## What works and what to expect

| Thing | In a VM |
| --- | --- |
| Login, desktop, apps, Store, files, settings | works |
| Shutdown / Reboot from hyadeOS | works if `<user>` is in `operator` |
| Volume (mixer) | works if the VM has a sound device |
| Wi-Fi, Bluetooth, battery | not available (the VM has none); the screens say so |
| Speed | the VM draws in software; the desktop turns on **Reduce motion** by itself when it detects that (Settings > Accessibility) |
| Window size | kept inside the screen (1024x768 on the test VM) |

## If something fails

| Symptom | Likely cause | What to do |
| --- | --- | --- |
| `npm ci` fails building `bcrypt` | missing build tools | `pkg install -y gmake python3`, then again |
| `EADDRINUSE` on 3000/3001 | an old kernel is running | `pkill -f "node server.js"` |
| `daemon: ppidfile ... Permission denied` | old copy of the rc.d script | copy `freebsd/rc.d/hyadeos` again from the current repository |
| "this account may not turn the computer off" | user not in `operator` | `pw groupmod operator -m <user>`, log in again |
| "could not connect" after `startx` | the kernel is not running yet | `service hyadeos status`; wait a few seconds and reload |
| Black screen or text console after the kiosk reboot | X or the browser failed | Alt+F2, log in, run the `--undo` command above, then read `/var/log/Xorg.0.log` and `/var/log/hyadeos.log` |

When you report a problem, include the FreeBSD version, the hypervisor, the output of the failing command, and the end of `/var/log/hyadeos.log`.

## Rules for contributors

Changes to hyadeOS code come with a version bump and tests; documents like this one do not. Open one pull request per task; do not merge, tag or publish without the owner's OK.
