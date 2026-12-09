# Installing hyadeOS on a computer's internal disk

`freebsd/install-to-disk.sh` copies the running hyadeOS system (a USB stick, a VM disk) onto a
computer's internal disk. It does by script what was done by hand on the Acer laptop (see
`REAL-HARDWARE.md`, section "Installing to the internal disk").

> **It erases the whole target disk.** Status: the logic (which disks are refused, the order of the
> commands, the `fstab` rewrite) is covered by tests with pretend FreeBSD commands. **It has not
> been run on a real disk yet.** Try `--dry-run` first, and do the first real run on a machine you
> can afford to wipe.

## Use

Start the computer from the stick (any computer that starts it well), log in as root and run:

```sh
sh freebsd/install-to-disk.sh --list        # which disks it could install on
sh freebsd/install-to-disk.sh --dry-run     # every step, nothing executed
sh freebsd/install-to-disk.sh               # choose the disk, type its name, install
```

Then `poweroff`, **remove the stick**, and start the computer from its internal disk.

Options: `--disk ada0` (name it yourself), `--yes` (do not ask; needs `--disk`), `--pool NAME`
(default `hyadeos`; it must differ from the running pool), `--swap 4g|2048m|0`.

## What it does

1. Partitions the disk (GPT): `hboot` (`freebsd-boot`, 512 KB), `hesp` (`efi`, 260 MB), `hswap`
   (swap, 4 GB by default), `hzfs` (ZFS, all the rest). With both a boot partition and an EFI
   partition the same disk starts in **Legacy/BIOS and in UEFI** mode.
2. Creates a new ZFS pool (`hyadeos`, lz4, no atime) and copies the running system into it with
   `zfs send -R | zfs recv`, then sets it as the boot dataset.
3. Rewrites `/etc/fstab` **in the copy**: the old swap line and the old EFI mount go, the new swap
   partition comes in (the old file is kept as `fstab.hyadeos-orig`).
4. Writes the BIOS boot code (`pmbr` + `gptzfsboot`) and puts `loader.efi` on the EFI partition as
   `EFI/BOOT/BOOTX64.EFI`, the path every UEFI firmware tries.

## What keeps it safe

- It never offers (or accepts) the disk the system is running from (found through the pool's
  devices, also when they are `gpt/...` labels), or a disk with a mounted file system, or an empty
  disk (a card reader), or one smaller than 8 GB or than the system plus 10%.
- It shows what is on the disk and asks you to **type the disk's name**. Anything else changes
  nothing. `--yes` is only accepted together with `--disk`.
- It turns off swap that the running system keeps on the target disk first. (On the Acer the stick's
  `fstab` pointed swap at the internal disk, which made `gpart` answer "Device busy".)
- If it fails after creating the pool, it exports the pool again and says the disk is half written;
  run it again, it erases the disk first.

## Things to know

- **It copies what works now.** The graphics driver (`kld_list`, `20-intel.conf`), the packages and
  the configuration of the system you run it from. Run it from a system that already starts hyadeOS
  well **on this computer**: on a computer with other graphics, fix X first (see
  `REAL-HARDWARE.md`, section 3), then install.
- **It also copies the hyadeOS configuration and accounts** of the source system. Do not hand out a
  stick that has your account on it without cleaning it, or make a clean image first.
- **Never start with the stick and the new disk connected and import both pools**: they are copies
  with related identities. Remove the stick after the install.
- The UEFI path (the EFI partition) is written but, like the rest, **not yet tried on a UEFI
  computer**. Secure Boot has to be off: the loader is not signed.
