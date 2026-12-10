# Wi-Fi on FreeBSD

The Wi-Fi panel of hyadeOS (list of networks, one-click join, password for protected ones, the
WLAN tile) works on FreeBSD since 2.1.26. Since 2.1.28 it needs a **one-time setup as root**, because
of how the kernel runs.

## Why a setup

The kernel runs as a normal user (`hyadeos_user` in `freebsd/rc.d/hyadeos`, `davide` on the test
laptop). Creating the `wlan0` interface, bringing it up and joining a network are root jobs, so in
2.1.26 every Wi-Fi action failed with "refused". Running the whole kernel as root would be the easy
fix and the wrong one: the kernel is a web server.

Instead only **one small script** may run as root, through `doas(1)`:

- `/usr/local/libexec/hyadeos-wifi`: a root-owned **copy** of `freebsd/hyadeos-wifi.sh`. It is a
  copy on purpose: the hyadeOS folder belongs to the user, and a file the user can edit must not run
  as root. It only knows four verbs (`version`, `power on|off`, `scan`, `connect SSID`), checks the
  network name and the password it is given, and reads the password from standard input, never from
  the command line (`ps` would show it).
- one rule in `/usr/local/etc/doas.conf`, between `# hyadeos-wifi begin/end` markers:
  `permit nopass <user> as root cmd /usr/local/libexec/hyadeos-wifi`.

## Set up

As root, once (`<user>` is the user that runs the kernel):

```sh
sh freebsd/setup-wifi.sh <user> --country IT --regdomain ETSI
```

`--country` and `--regdomain` are optional (they are the ones used by hand on the test laptop). The
script installs the `doas` package if it is missing. To check, as that user:

```sh
su <user> -c 'doas -n /usr/local/libexec/hyadeos-wifi version'
```

It must print `3`. To remove everything: `sh freebsd/setup-wifi.sh --undo <user>`.

**After a hyadeOS update that changes `freebsd/hyadeos-wifi.sh`** run the setup again to copy the new
version in. The kernel notices an old copy and says so in the panel.

If the panel says "Wi-Fi needs a one-time setup", the helper or the doas rule is missing. The log of the
kernel (`/var/log/hyadeos.log`) says the real reason on the line that starts with "Wi-Fi". The service
starts with rc's short PATH (no `/usr/local/bin`), so the kernel looks for `doas` at
`/usr/local/bin/doas` and does not rely on the PATH.

## What happens when you join a network

1. An **open** network: `ifconfig wlan0 ssid NAME up`. A **protected** one (WPA/WPA2 with a
   password): a config file (network name as hex, mode 0600, in `/var/db/hyadeos/`) and
   `wpa_supplicant`, whose log is `/var/log/hyadeos-wpa.log`.
2. It waits up to 20 seconds for the radio to join **that** network (a wrong password never does, and
   being joined to another network does not count), then asks for an address with `dhclient`.
3. A wrong password is reported ("Could not join the network: check the password.").

## Remembered networks and reconnecting

- Every network you join successfully is remembered for good (no limit; newest last) in `/var/db/hyadeos/known`,
  readable by root only (it holds the passwords, which never travel on a command line).
- When the kernel starts, a few seconds later, it scans and joins the remembered network with the best
  signal that is in range. If the radio is not ready or nothing is in range it tries again after 20 s and
  after 60 s. If you are already connected it leaves things alone. Nothing in range: nothing
  happens, and the panel still works.
- Switching the Wi-Fi **off** removes the `wlan0` interface and switching it **on** creates it again
  (unless you are already joined, then nothing is touched). Taking it down and up only left the Atheros
  driver unable to scan: the network list came back empty after an off/on.
- If you **switch the Wi-Fi off** in the panel it stays off after a reboot (flag `radio-off`); switching it
  on or joining a network clears the flag.
- To forget one: `doas /usr/local/libexec/hyadeos-wifi forget "Network name"` (as the hyadeOS user), or as
  root `/usr/local/libexec/hyadeos-wifi forget "Network name"`.
- This needs helper version 3 or newer (version 4 adds the list of remembered networks and "disconnect"): **after updating run the setup again**
  (`sh freebsd/setup-wifi.sh <user> --country IT --regdomain ETSI`). Until then the panel keeps working
  with the old helper but says to run the setup, and nothing reconnects by itself.

## A radio that finds nothing

On the Atheros AR9462 of the test laptop the radio can get stuck: it sits on one channel (it showed channel
132, 5 GHz), says `status: no carrier` and `ifconfig wlan0 scan` returns an empty list, for ever. Since
2.1.39 the helper treats a scan with no network at all, on an interface that is neither joined nor being
joined, as that state: it rebuilds the interface (destroy, create, up, the same as switching the radio off
and on) and scans once more. The reconnect at start uses the same scan.

## A call that takes too long

The helper runs as root through `doas`, so the kernel cannot stop it. If a call outlasts its time limit (60 s
for a scan, 30 s for the others) the panel says "The Wi-Fi took too long to answer" (before 2.1.42 it showed
"kill EPERM"); the helper finishes by itself and the next call works. A scan that is often this slow means the
radio is stuck: see the section above.

## Limits

- WPA3, enterprise (802.1X) and hidden networks are not handled.
- The root helper and the doas rule are tested with pretend commands. **Real `doas` and the Atheros
  AR9462 of the test laptop have not been tried with it**, and on that radio a plain `wpa_supplicant`
  once never associated (open networks worked): the log above says why if it happens again.

How the kernel queues and reports Wi-Fi operations: `NETWORK.md`.
