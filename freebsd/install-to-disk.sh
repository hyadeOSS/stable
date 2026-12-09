#!/bin/sh
#
# Installs the running hyadeOS system (a USB stick, a VM disk) onto a computer's internal disk.
# Run as root, from the system you want to copy, on the computer that should receive it:
#
#   sh freebsd/install-to-disk.sh --list                  show the disks it could install on
#   sh freebsd/install-to-disk.sh --dry-run               show every step, change nothing
#   sh freebsd/install-to-disk.sh                         choose a disk, confirm, install
#   sh freebsd/install-to-disk.sh --disk ada0 [--yes]     name the disk (--yes: do not ask)
#
# Options:  --pool NAME   name of the new ZFS pool (default hyadeos; must differ from the running one)
#           --swap SIZE   swap partition: 4g (default), 2048m, or 0 for none
#
# THE WHOLE TARGET DISK IS ERASED. The script never touches the disk the system is running from,
# or a disk with a mounted file system, and asks you to type the disk's name before it starts.
#
# What it does (the steps of docs/freebsd/REAL-HARDWARE.md, done by hand once on an Acer laptop):
#   1. partitions the disk (GPT): freebsd-boot (BIOS), efi (UEFI), swap, freebsd-zfs (the rest),
#      so the same disk starts in Legacy and in UEFI mode
#   2. creates a new ZFS pool, copies the running system into it (zfs send | zfs recv)
#   3. points swap in the copy's /etc/fstab at the new swap partition (the copy would otherwise
#      keep the old disk's swap device and write on the wrong disk)
#   4. writes the BIOS boot code and puts loader.efi on the EFI partition
#
# Whatever works on this computer right now (graphics driver, X configuration, packages) is copied
# as it is: run it from a system that already starts hyadeOS well on THIS machine. The copy also
# carries the hyadeOS configuration and accounts of the source system.
# See docs/freebsd/INSTALL-TO-DISK.md.

set -eu

DRY=0
YES=0
LIST=0
DISK=""
POOL="hyadeos"
SWAP="4g"
MNT="/mnt"
FSTAB="${HYADEOS_FSTAB:-}"      # preview source for --dry-run (tests); the real run reads the copy's
BOOT_BYTES=524288               # 512 KB freebsd-boot
ESP_BYTES=272629760             # 260 MB efi
MIN_BYTES=8000000000            # smaller disks are refused

die() { echo "install-to-disk: $*" >&2; exit 1; }
say() { echo "$*"; }

while [ $# -gt 0 ]; do
	case "$1" in
		--list) LIST=1 ;;
		--dry-run) DRY=1 ;;
		--yes) YES=1 ;;
		--disk) [ $# -ge 2 ] || die "--disk needs a disk name (for example ada0)"; DISK="$2"; shift ;;
		--pool) [ $# -ge 2 ] || die "--pool needs a name"; POOL="$2"; shift ;;
		--swap) [ $# -ge 2 ] || die "--swap needs a size (4g, 2048m or 0)"; SWAP="$2"; shift ;;
		-h|--help) sed -n '2,29p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
		*) die "unknown option: $1 (try --help)" ;;
	esac
	shift
done

# ---- checks ---------------------------------------------------------------------------------
[ "$(uname -s)" = "FreeBSD" ] || die "this runs on FreeBSD only."
[ "$(id -u)" = "0" ] || die "run this as root (su -)."
case "$POOL" in
	''|*[!A-Za-z0-9_-]*|[0-9-]*) die "the pool name must be letters, digits, - or _ and not start with a digit." ;;
	mirror|raidz*|spare|log|cache) die "'$POOL' is a reserved ZFS word." ;;
esac
case "$SWAP" in
	0) SWAP_BYTES=0 ;;
	*[gG]) n=${SWAP%?}; case "$n" in ''|*[!0-9]*) die "bad --swap: $SWAP" ;; esac; SWAP_BYTES=$((n * 1073741824)) ;;
	*[mM]) n=${SWAP%?}; case "$n" in ''|*[!0-9]*) die "bad --swap: $SWAP" ;; esac; SWAP_BYTES=$((n * 1048576)) ;;
	*) die "bad --swap: $SWAP (use 4g, 2048m or 0)" ;;
esac

# The running system must be on ZFS: that is what gets copied.
ROOT_DS="$(mount | awk '$3 == "/" { print $1 }')"
case "$ROOT_DS" in
	/dev/*|'') die "the running system is not on ZFS ('$ROOT_DS'): this script copies a ZFS system." ;;
esac
SRC_POOL="${ROOT_DS%%/*}"
[ "$POOL" != "$SRC_POOL" ] || die "the new pool cannot be called '$SRC_POOL': that is the running one. Use --pool."
if zpool list -H -o name 2>/dev/null | grep -qx "$POOL"; then
	die "a pool called '$POOL' is already imported. Choose another name with --pool."
fi
NEW_ROOT="$POOL/${ROOT_DS#*/}"

# ---- which disks are safe ---------------------------------------------------------------------
# A device name (da0p3, gpt/zfs0, ada0s1a) -> its disk (da0, ada0).
base_disk() {
	n="$1"
	case "$n" in
		gpt/*|diskid/*|label/*|ufs/*|ufsid/*|msdosfs/*)
			c="$(glabel status 2>/dev/null | awk -v n="$n" '$1 == n { print $3 }')"
			if [ -n "$c" ]; then n="$c"; fi ;;
	esac
	echo "$n" | sed 's/p[0-9][0-9]*$//; s/s[0-9][0-9]*[a-z]*$//'
}

# Disks the system is running from (its pool) or that have a mounted file system.
busy_disks() {
	{
		zpool status -LP "$SRC_POOL" 2>/dev/null | awk '$1 ~ /^\/dev\// { sub("^/dev/", "", $1); print $1 }'
		mount | awk '$1 ~ /^\/dev\// { sub("^/dev/", "", $1); print $1 }'
	} | while read -r dev; do base_disk "$dev"; done | sort -u
}

disk_bytes() { diskinfo "$1" 2>/dev/null | awk '{ print $3 }'; }

BUSY="$(busy_disks)"
is_busy() { echo "$BUSY" | grep -qx "$1"; }

candidates() {
	for d in $(sysctl -n kern.disks 2>/dev/null); do
		echo "$d" | grep -Eq '^(ada|da|nda|nvd|vtbd|mmcsd)[0-9]+$' || continue
		is_busy "$d" && continue
		b="$(disk_bytes "$d")"
		[ -n "$b" ] && [ "$b" -gt 0 ] 2>/dev/null || continue
		echo "$d"
	done
}

describe() {
	b="$(disk_bytes "$1")"
	model="$(geom disk list "$1" 2>/dev/null | awk -F': ' '/descr:/ { print $2; exit }')"
	echo "$1  $((b / 1000000000)) GB  $model"
}

CANDIDATES="$(candidates)"

if [ "$LIST" = "1" ]; then
	say "Running from: $ROOT_DS (pool $SRC_POOL, disks: $(echo $BUSY | tr '\n' ' '))"
	if [ -z "$CANDIDATES" ]; then say "No disk to install on."; exit 0; fi
	say "Disks it could install on (all their data would be erased):"
	for d in $CANDIDATES; do say "  $(describe "$d")"; done
	exit 0
fi

[ -n "$CANDIDATES" ] || die "no disk to install on: every disk is the one the system runs from, is in use, or is empty."

if [ -z "$DISK" ]; then
	[ "$YES" = "0" ] || die "--yes needs --disk: it will not choose an erasable disk for you."
	say "Disks it could install on (all their data would be erased):"
	for d in $CANDIDATES; do say "  $(describe "$d")"; done
	printf 'Install on which disk? '
	read -r DISK || die "no answer."
fi
if ! echo "$CANDIDATES" | grep -qx "$DISK"; then
	if is_busy "$DISK"; then die "$DISK is the disk the system runs from, or has a mounted file system: refused."; fi
	die "$DISK is not a disk this can install on (try --list)."
fi

BYTES="$(disk_bytes "$DISK")"
[ "$BYTES" -ge "$MIN_BYTES" ] || die "$DISK is too small ($((BYTES / 1000000000)) GB): at least 8 GB."
AVAIL=$((BYTES - 2097152 - BOOT_BYTES - ESP_BYTES - SWAP_BYTES))
USED="$(zpool list -Hp -o allocated "$SRC_POOL" 2>/dev/null || echo 0)"
case "$USED" in ''|*[!0-9]*) USED=0 ;; esac
if [ $((USED + USED / 10)) -gt "$AVAIL" ]; then
	die "the system uses $((USED / 1000000000)) GB and $DISK would have only $((AVAIL / 1000000000)) GB for it: too small."
fi

# A partition label already used on ANOTHER disk would clash with the new ones.
for l in hboot hesp hswap hzfs; do
	if [ -e "/dev/gpt/$l" ] && ! gpart show -l "$DISK" 2>/dev/null | awk -v l="$l" '$4 == l { f = 1 } END { exit !f }'; then
		die "another disk already has a partition labelled '$l': disconnect it or rename the label first."
	fi
done

# ---- show and confirm -----------------------------------------------------------------------
MODE="$(sysctl -n machdep.bootmethod 2>/dev/null || echo unknown)"
say "Running from:  $ROOT_DS   (this computer booted in $MODE mode)"
say "Install on:    $(describe "$DISK")"
say "New pool:      $POOL   (swap: $SWAP)"
say ""
say "What is on $DISK now (ALL OF IT WILL BE ERASED):"
gpart show "$DISK" 2>/dev/null || say "  (no partition table)"
say ""
if [ "$DRY" = "1" ]; then
	say "[dry run: nothing below is executed]"
elif [ "$YES" = "0" ]; then
	printf 'Type the disk name (%s) to erase it and install: ' "$DISK"
	read -r answer || die "no answer, nothing changed."
	[ "$answer" = "$DISK" ] || die "not confirmed, nothing changed."
fi

# ---- steps ----------------------------------------------------------------------------------
run() {
	echo "+ $*"
	if [ "$DRY" = "0" ]; then "$@"; fi
}
run_sh() {
	echo "+ $1"
	if [ "$DRY" = "0" ]; then sh -c "$1"; fi
}

SWAPLINE="/dev/gpt/hswap	none	swap	sw	0	0"
# The copy's fstab: old swap lines and the old EFI mount go; the new swap partition comes in.
fstab_for_copy() {
	awk '/^[ \t]*#/ { print; next } NF >= 3 && ($3 == "swap" || $2 == "/boot/efi") { next } { print }' "$1"
	if [ "$SWAP_BYTES" -gt 0 ]; then printf '%s\n' "$SWAPLINE"; fi
}

SNAP="hyadeos-install-$(date +%Y%m%d%H%M%S)"
CREATED=0
cleanup() {
	status=$?
	if [ "$status" -ne 0 ] && [ "$DRY" = "0" ] && [ "$CREATED" = "1" ]; then
		echo "install-to-disk: failed. Trying to leave the new pool closed (zpool export -f $POOL)." >&2
		zpool export -f "$POOL" >/dev/null 2>&1 || true
		echo "install-to-disk: $DISK may be half written: run the script again (it erases it first)." >&2
	fi
}
trap cleanup EXIT

# 1. Anything the running system uses as swap on the target disk (the old fstab may point there).
for sw in $(swapinfo 2>/dev/null | awk 'NR > 1 && $1 ~ /^\/dev\// { print $1 }'); do
	if [ "$(base_disk "${sw#/dev/}")" = "$DISK" ]; then run swapoff "$sw"; fi
done

# 2. Partitions. Old ZFS labels on the disk are cleared so an old pool cannot come back.
for p in $(gpart show -p "$DISK" 2>/dev/null | awk '$3 ~ /p[0-9]+$/ { print $3 }'); do
	if [ "$DRY" = "1" ]; then echo "+ zpool labelclear -f /dev/$p"; else zpool labelclear -f "/dev/$p" >/dev/null 2>&1 || true; fi
done
if [ "$DRY" = "1" ]; then echo "+ gpart destroy -F $DISK   (if it has a table)"; else gpart destroy -F "$DISK" >/dev/null 2>&1 || true; fi
run gpart create -s gpt "$DISK"
run gpart add -t freebsd-boot -b 40 -s 512k -l hboot "$DISK"
run gpart add -t efi -b 2048 -s 260m -l hesp "$DISK"
if [ "$SWAP_BYTES" -gt 0 ]; then run gpart add -t freebsd-swap -a 1m -s "$SWAP" -l hswap "$DISK"; fi
run gpart add -t freebsd-zfs -a 1m -l hzfs "$DISK"

# 3. The EFI partition: loader.efi at the fallback path every UEFI firmware looks for.
run newfs_msdos -F 32 -c 1 -L HYADEOSESP /dev/gpt/hesp
if [ "$DRY" = "1" ]; then ESP_DIR="/tmp/hyadeos-esp.XXXXXX"; else ESP_DIR="$(mktemp -d /tmp/hyadeos-esp.XXXXXX)"; fi
run mount -t msdosfs /dev/gpt/hesp "$ESP_DIR"
run mkdir -p "$ESP_DIR/EFI/BOOT"
run cp /boot/loader.efi "$ESP_DIR/EFI/BOOT/BOOTX64.EFI"
run umount "$ESP_DIR"
rmdir "$ESP_DIR" 2>/dev/null || true

# 4. The new pool and the copy of the running system.
run zpool create -f -o altroot="$MNT" -o ashift=12 -O compression=lz4 -O atime=off -m none "$POOL" /dev/gpt/hzfs
CREATED=1
run zfs snapshot -r "$SRC_POOL@$SNAP"
run_sh "zfs send -R $SRC_POOL@$SNAP | zfs recv -Fdu $POOL"
if [ "$DRY" = "0" ]; then
	zfs list -H -o name "$NEW_ROOT" >/dev/null 2>&1 || die "the copy is incomplete: $NEW_ROOT is missing. Nothing was set to boot from it."
fi
run zpool set bootfs="$NEW_ROOT" "$POOL"

# 5. The copy's fstab.
run zfs mount "$NEW_ROOT"
if [ "$DRY" = "1" ]; then
	echo "+ rewrite $MNT/etc/fstab; it would become:"
	src="${FSTAB:-/etc/fstab}"
	if [ -f "$src" ]; then fstab_for_copy "$src" | sed 's/^/    /'; fi
else
	[ -f "$MNT/etc/fstab" ] || : > "$MNT/etc/fstab"
	fstab_for_copy "$MNT/etc/fstab" > "$MNT/etc/fstab.hyadeos-new"
	cat "$MNT/etc/fstab" > "$MNT/etc/fstab.hyadeos-orig"
	mv "$MNT/etc/fstab.hyadeos-new" "$MNT/etc/fstab"
	echo "+ rewrote $MNT/etc/fstab (the old one is kept as fstab.hyadeos-orig)"
fi

# 6. BIOS boot code, in the partition labelled hboot.
if [ "$DRY" = "1" ]; then
	echo "+ gpart bootcode -b /boot/pmbr -p /boot/gptzfsboot -i <index of hboot> $DISK"
else
	IDX="$(gpart show -l "$DISK" | awk '$4 == "hboot" { print $3 }')"
	[ -n "$IDX" ] || die "cannot find the hboot partition on $DISK."
	run gpart bootcode -b /boot/pmbr -p /boot/gptzfsboot -i "$IDX" "$DISK"
fi

# 7. Clean up and close the pool, so it starts clean from the new disk.
run zfs destroy -r "$SRC_POOL@$SNAP"
if [ "$DRY" = "1" ]; then echo "+ zfs destroy -r $POOL@$SNAP"; else zfs destroy -r "$POOL@$SNAP" >/dev/null 2>&1 || true; fi
run zpool export "$POOL"
CREATED=0

say ""
if [ "$DRY" = "1" ]; then
	say "Dry run finished: nothing was changed."
else
	say "Done. hyadeOS is on $DISK."
	say "Shut down (poweroff), REMOVE THE USB STICK, then start the computer from its internal disk."
	say "Never start with the stick and the new disk both connected and import both pools: they are"
	say "copies of each other."
fi
