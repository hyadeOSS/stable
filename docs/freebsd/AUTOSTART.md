# Start the hyadeOS kernel at boot (FreeBSD)

Status: **written from the FreeBSD manual pages and checked for shell syntax only. Not yet run on FreeBSD.** The commands under "Try it on the VM" are the test.

`freebsd/rc.d/hyadeos` is an `rc.d` service: FreeBSD starts the kernel (`node run.js`, which runs `server.js`) by itself when the computer turns on, and starts it again if it stops.

## What it does

- Runs `node run.js` under `daemon(8)` as the configured user (never root). rc.subr does the user switch itself (`hyadeos_user`); `daemon -u` is not used because on 15.2-RC2 it failed with `failed to set user environment` once already running as that user.
- `run.js` restarts the kernel after an update, a reboot or a crash, and goes back to the previous version if an update does not start. `-r -R 5`: should `run.js` itself end, `daemon(8)` starts it again after 5 seconds.
- A service file installed before 2.1.62 still runs `server.js` directly. Copy the new one again (command below).
- Output goes to `/var/log/hyadeos.log`. The pid file lives in `/var/run/hyadeos/`, a folder owned by the user: the service already runs as that user and root's `/var/run` is not writable by it (first run on 15.2-RC2 failed with `ppidfile ... Permission denied` until this was fixed).
- Starts after the network and the login services (`REQUIRE: LOGIN NETWORKING`), stops cleanly at shutdown.
- Refuses to start, with a clear message, if the user, `server.js` or `node` is missing.

## Settings (`/etc/rc.conf`)

| Setting | Default | Meaning |
| --- | --- | --- |
| `hyadeos_enable` | `NO` | turn the service on |
| `hyadeos_user` | `hyadeos` | user that runs the kernel. Must be in the `operator` group, or Shutdown / Reboot answer "this account may not turn the computer off" (`/sbin/shutdown` is `root:operator`) |
| `hyadeos_dir` | `/usr/local/hyadeos` | folder with `server.js` and `run.js`. The user must be able to write there (config, accounts, apps) |
| `hyadeos_port` | `3000` | kernel port |
| `hyadeos_node` | `/usr/local/bin/node` | node program |
| `hyadeos_log` | `/var/log/hyadeos.log` | log file |

## Try it on the VM (as root, `su -`)

```sh
service hyadeos stop 2>/dev/null; pkill -f "node run.js"; pkill -f "node server.js"
cp /home/davide/hyadeos/freebsd/rc.d/hyadeos /usr/local/etc/rc.d/hyadeos
chmod 555 /usr/local/etc/rc.d/hyadeos
sysrc hyadeos_enable=YES hyadeos_user=davide hyadeos_dir=/home/davide/hyadeos
service hyadeos start
service hyadeos status
tail -5 /var/log/hyadeos.log
```

Expected: `hyadeos is running as pid ...` and `kernel booted on [freebsd] at http://127.0.0.1:3000` in the log. Then reboot the VM: after `startx` the desktop must open **without** starting the kernel by hand. `service hyadeos stop` stops it.

If `daemon -u` cannot write the log, or `service hyadeos status` does not find the process, send the output of `service hyadeos start` and the log: those are the two places this script could be wrong.

## What is still missing for the closed system

Start X and the browser by themselves after boot (automatic login on the console, then `startx` and `surf`). That is a separate piece.
