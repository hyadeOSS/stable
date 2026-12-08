# hyadeOS on real hardware: what we found on a 2012 laptop

Notes from putting hyadeOS on FreeBSD on a real, old laptop, first from a USB stick and then on the internal disk, replacing Windows. Read `TRY-ON-A-VM.md` first: this page only covers what is different on real hardware.

Status: everything below was done by hand, once, on **one machine** and **FreeBSD 15.2-RC2**. It is a record of what worked, not a tested installer. Items we did not try are listed at the end.

## The test machine

| Part | What it is |
| --- | --- |
| Laptop | Acer Aspire V5-57x, BIOS Phoenix SecureCore Tiano |
| Disk | Kingston SA400 SSD, 240 GB (`ada0`) |
| Graphics | Intel HD 4000 (`8086:0166`) **and** NVIDIA GF108M (Optimus, two GPUs) |
| Ethernet | Realtek (`re0`) |
| Wi-Fi | Atheros AR9462 (`ath0`) |
| Install source | 32 GB USB stick (`da0`), a copy of the VM disk |

## 1. Making the USB stick from the VM

The VM disk was cloned to a raw image and written to the stick with Rufus in DD mode:

```powershell
& "C:\Program Files\Oracle\VirtualBox\VBoxManage.exe" clonemedium disk <vm>.vdi hyadeos.img --format RAW
```

The VM must be fully powered off first, or the clone fails with "Failed to lock source media". Allow plenty of free space on the target drive: the raw file is as large as the whole virtual disk (about 17.7 GB here) and the copy takes a while.

## 2. Booting it: BIOS or UEFI

The VM was installed in BIOS mode, so the disk only had a `freebsd-boot` partition and no EFI System Partition (ESP). The laptop's boot menu (F12) did not offer the stick at all.

What we did:

1. Added a 260 MB `efi` partition to the stick, formatted FAT32, with `loader.efi` copied to `EFI/BOOT/BOOTX64.EFI`.
2. Disabled Secure Boot in the BIOS (the BIOS also has a "select an UEFI file as trusted for executing" option, which we did not need in the end).

After that the stick booted. One thing to know: `sysctl machdep.bootmethod` reported **`BIOS`**, not UEFI. So on this machine the stick ended up booting in Legacy mode, through the `freebsd-boot` partition. We did not verify that the new ESP was used at all. Check your own machine with that sysctl before assuming either way.

Consequence: `efibootmgr` answers "efi variables not supported on this system" when booted this way, even with `efirt` in the kernel. That is expected in BIOS mode, it is not a bug in the setup.

## 3. Graphics: the part that took longest

On the VM, Xorg works with the `vesa` driver. On the laptop it does not: `vesa` needs a BIOS call, `scfb` found "no devices", and `modesetting` failed with no `/dev/dri/card0`.

What worked:

```sh
pkg install drm-kmod
sysrc kld_list="i915kms"
```

`drm-kmod` pulls in many firmware packages. After a reboot `kldstat` should show `i915kms.ko` and `drm.ko`, and `/dev/dri/card0` should exist.

Then Xorg failed with:

```text
Fatal server error:
(EE) Cannot run in framebuffer mode. Please specify busIDs for all framebuffer devices
```

Cause: the laptop has two GPUs, and X tried both `modesetting` and `scfb` without knowing which device each should use. The fix is to name the driver and the device. Find the Intel card:

```sh
pciconf -lv | grep -A3 vgapci
```

(it was `pci0:0:2:0` here) and create `/usr/local/etc/X11/xorg.conf.d/20-intel.conf`:

```text
Section "Device"
    Identifier "intel"
    Driver "modesetting"
    BusID "PCI:0:2:0"
EndSection
```

Remove any `scfb` configuration you added while experimenting (`10-scfb.conf` here): with it present X fails with the busID error above. A configuration that forces `scfb` would also break the BIOS VM, so do not leave it in an image that is meant to run in both places.

The NVIDIA GPU is not used. We never loaded an NVIDIA driver.

Things that went wrong on the way, so you can recognise them:

- `kldload i915kms` while X was running blanked the screen and the system looked dead. Load it at boot through `kld_list` instead.
- If X fails, the kiosk (see `KIOSK.md`) loops and the console prints `getty repeating too quickly on port /dev/ttyv0, sleeping 30 secs`. Use **Alt+F2** to get a login on another console and read `/var/log/Xorg.0.log`.

## 4. Network

- Ethernet (`re0`) is the easy path.
- Wi-Fi with `wpa_supplicant` did **not** work on the AR9462: the scan returned no networks and association never happened (ioctl "Invalid argument"), with and without `ap_scan=2`.
- An **open** network worked with plain `ifconfig`, which is how we got online to install packages (a phone hotspot without a password, switched off afterwards):

  ```sh
  ifconfig wlan0 create wlandev ath0 country IT regdomain ETSI
  ifconfig wlan0 ssid "<name>" up
  killall dhclient; dhclient wlan0
  ```

  If name resolution fails, write `/etc/resolv.conf` by hand (`nameserver 1.1.1.1`).

So on this laptop Wi-Fi inside hyadeOS is not proven. Plan on Ethernet or an open network until it is.

## 5. Installing to the internal disk

This **erases the whole disk**. Back up first. It was done from the running stick, with the laptop on mains power.

Layout we used on `ada0` (224 GB):

| Partition | Type | Size | Why |
| --- | --- | --- | --- |
| `hboot` | `freebsd-boot` | 512 KB | needed because the machine boots in BIOS mode |
| `hesp` | `efi` | 260 MB | for a later UEFI boot, not used so far |
| `hzfs` | `freebsd-zfs` | 218 GB | the system |
| `hswap` | `freebsd-swap` | 4 GB | swap |

Steps, in order:

```sh
# 1. partitions (check `mount | grep ada0` is empty first)
gpart destroy -F ada0          # or delete the partitions one by one
gpart create -s gpt ada0
gpart add -t freebsd-boot -b 40 -s 512k -l hboot ada0
gpart add -t efi -b 2048 -s 260M -l hesp ada0
gpart add -t freebsd-zfs -s 218G -l hzfs ada0
gpart add -t freebsd-swap -s 4G -l hswap ada0

# 2. a new pool with a DIFFERENT name from the running one (zroot is taken)
zpool create -f -o altroot=/mnt -o ashift=12 -O compression=lz4 -O atime=off -m none hyadeos /dev/gpt/hzfs

# 3. copy the whole system from the stick
zfs snapshot -r zroot@migra
zfs send -R zroot@migra | zfs recv -Fdu hyadeos
zpool set bootfs=hyadeos/ROOT/default hyadeos

# 4. point swap at the new partition (see the trap below)
zfs mount hyadeos/ROOT/default
echo '/dev/gpt/hswap none swap sw 0 0' > /mnt/etc/fstab

# 5. boot code for BIOS mode (use the index `gpart add` printed for hboot)
gpart bootcode -b /boot/pmbr -p /boot/gptzfsboot -i 2 ada0

zfs umount hyadeos/ROOT/default
zpool export hyadeos
poweroff
```

Then remove the stick and boot. It started hyadeOS by itself.

### Traps we hit

- **The `fstab` swap line follows the VM.** On the VM disk the swap was `/dev/ada0p2`. On the laptop `ada0` is a different disk, so the running system turned the old Windows ESP into swap and wrote on it. That is why `gpart delete -i 2 ada0` kept answering "Device busy" and `mount` answered "Operation not permitted". `swapinfo` showed it. Run `swapoff -a` before touching the partition, and fix `fstab` in the copy.
- **Same pool name on both disks.** The stick and the VM disk are clones with the same pool name and GUID, so never connect both to one machine and import them. The copy on the laptop got a new name (`hyadeos`) for the same reason.
- **UEFI-only setup is not enough in Legacy mode.** With only an ESP on the disk the laptop said "operating system not found" until `freebsd-boot` and the `gptzfsboot` code were written.
- Typing on a different keyboard layout over a photo of a screen produces `l` for `|`, `ect` for `etc`, `unmount` for `umount`. If a command fails oddly, check the characters first.

## What works and what is not tested

Works (on this laptop, internal disk, no stick): power on, BIOS, `gptzfsboot`, FreeBSD, automatic login, X on the Intel GPU and the hyadeOS desktop in the kiosk.

Not tested yet:

- the hyadeOS updater: it replaces its own files and exits so `rc.d` restarts it; never run on FreeBSD;
- Wi-Fi from inside hyadeOS (see section 4);
- battery, brightness and volume on the real laptop (`lib/system/freebsd.js` returns "not available" where it could not check);
- suspend and resume, lid switch, the NVIDIA GPU, Bluetooth, audio output;
- UEFI boot of the internal disk (the ESP is there but was never used);
- a second reboot cycle after a kernel update.

When any of these is tried, add the result here and in `SYSTEM-CALLS.md`.
