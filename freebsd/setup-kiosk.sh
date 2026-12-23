#!/bin/sh
#
# Turns a FreeBSD machine with hyadeOS into a "closed" appliance: after power on it goes
# straight to the hyadeOS desktop. Run as root:
#
#   sh freebsd/setup-kiosk.sh <user>          set it up
#   sh freebsd/setup-kiosk.sh --undo <user>   put every file back as it was
#
# What it changes (each file is first copied to <file>.hyadeos-orig, once):
#   /boot/loader.conf   silent boot: no menu, no logo, no countdown, no loader or kernel text
#                       and the hyadeOS star instead of the FreeBSD logo while it starts (boot_mute shows
#                       the picture in splash=; the file is /boot/images/hyadeos-splash.png)
#   /etc/rc.conf       no "Starting ..." lines from the services
#   /etc/gettytab       an automatic-login entry for <user>, without the "FreeBSD/amd64 (host) (ttyv0)" banner
#   /etc/ttys           the first console (ttyv0) uses it. The other consoles (Alt+F2 ...) and
#                       SSH keep the normal login, so you can always get in to repair things
#   ~<user>/.hushlogin  no "Last login" and no message of the day
#   ~<user>/.profile    on ttyv0 only: clear the screen and start X right after the automatic login,
#                       its messages go to ~/.startx.log. If X stops 3 times within 2 minutes it
#                       stops retrying and leaves you at the console prompt, so a broken graphics
#                       driver does not become an endless loop of black screens
#   swap                if the machine has no swap at all (a hand install, or install-to-disk.sh --swap 0)
#                       it adds 2 GB: a ZFS volume on a ZFS root, otherwise a file /usr/swap0 listed
#                       in /etc/fstab (HYADEOS_SWAP=4g for another size, HYADEOS_SWAP=0 to skip)
#   ~<user>/.xinitrc    openbox + surf full screen on the hyadeOS start page (/boot: the star and its
#                       animation), after waiting for the kernel
#
# The kernel itself is started by the rc.d service (freebsd/rc.d/hyadeos, see AUTOSTART.md).
# See docs/freebsd/KIOSK.md. HYADEOS_ROOT=/some/dir runs it against a copy of the files (for tests).

set -eu

UNDO=0
if [ "${1:-}" = "--undo" ]; then UNDO=1; shift; fi
USER_NAME="${1:-}"
[ -n "$USER_NAME" ] || { echo "usage: sh setup-kiosk.sh [--undo] <user>" >&2; exit 2; }
PORT="${HYADEOS_PORT:-3000}"
BOOT_ANIM="${HYADEOS_BOOT_ANIM:-pulse}"   # zoom | pulse | orbit (same as Settings > Functions Lab > Boot animation)
BOOT_MIN="${HYADEOS_BOOT_MIN:-3000}"      # milliseconds the logo stays at least
BOOT_DELAY="${HYADEOS_BOOT_DELAY:-0}"     # seconds the loader waits for a key: 0 or -1 = none (-1: it cannot be interrupted at all)
SWAP="${HYADEOS_SWAP:-2g}"               # swap added when the machine has none: 2g, 1024m, or 0 for none
ROOT="${HYADEOS_ROOT:-}"
CLASS="hyadeoslogin"
MARK="hyadeos-kiosk"

if [ -z "$ROOT" ]; then
	[ "$(id -u)" = "0" ] || { echo "Run this as root (su -)." >&2; exit 1; }
	id "$USER_NAME" >/dev/null 2>&1 || { echo "User $USER_NAME does not exist." >&2; exit 1; }
	HOME_DIR="$(eval echo "~$USER_NAME")"
else
	HOME_DIR="$ROOT/home/$USER_NAME"
fi
LOADER="$ROOT/boot/loader.conf"
GETTYTAB="$ROOT/etc/gettytab"
TTYS="$ROOT/etc/ttys"
RCCONF="$ROOT/etc/rc.conf"
PROFILE="$HOME_DIR/.profile"
XINITRC="$HOME_DIR/.xinitrc"
HUSH="$HOME_DIR/.hushlogin"
SPLASH="$ROOT/boot/images/hyadeos-splash.png"
SPLASH_SRC="$(cd "$(dirname "$0")" && pwd)/boot-splash.png"
FSTAB="$ROOT/etc/fstab"
SWAP_MARK="$ROOT/etc/hyadeos-swap"   # says what the script created, for --undo
FILES="$LOADER $RCCONF $GETTYTAB $TTYS $PROFILE $XINITRC $FSTAB"

backup() {
	if [ -f "$1" ] && [ ! -f "$1.hyadeos-orig" ]; then cp -p "$1" "$1.hyadeos-orig"; fi
	return 0
}
fix_owner() {
	if [ -z "$ROOT" ]; then chown "$USER_NAME" "$1"; fi
	return 0
}

if [ "$UNDO" = "1" ]; then
	for f in $FILES; do
		if [ -f "$f.hyadeos-orig" ]; then
			cat "$f.hyadeos-orig" > "$f" && rm -f "$f.hyadeos-orig" && echo "restored $f"
		elif [ -f "$f" ] && { [ "$f" = "$XINITRC" ] || [ "$f" = "$PROFILE" ]; } && grep -q "$MARK" "$f"; then
			rm -f "$f" && echo "removed $f (it did not exist before)"
		fi
	done
	if [ -f "$SPLASH" ]; then rm -f "$SPLASH" && echo "removed $SPLASH"; fi
	if [ -f "$SWAP_MARK" ]; then
		kind="$(cat "$SWAP_MARK")"
		if [ -z "$ROOT" ]; then
			case "$kind" in
				zvol:*) swapoff "/dev/zvol/${kind#zvol:}" 2>/dev/null || true; zfs destroy "${kind#zvol:}" 2>/dev/null && echo "removed the swap volume ${kind#zvol:}" ;;
				file) swapoff -a 2>/dev/null || true; rm -f /usr/swap0 && echo "removed /usr/swap0"; swapon -a 2>/dev/null || true ;;
			esac
		fi
		rm -f "$SWAP_MARK"
	fi
	if [ -f "$HUSH" ] && grep -q "$MARK" "$HUSH"; then rm -f "$HUSH" && echo "removed $HUSH (it did not exist before)"; fi
	echo "Done. The boot menu, the console login and X are back as before."
	exit 0
fi

# --- what has to be installed ---
if [ -z "$ROOT" ]; then
	for tool in openbox surf startx fetch; do
		command -v "$tool" >/dev/null 2>&1 || echo "WARNING: $tool not found (pkg install openbox surf-browser xorg-minimal xinit gstreamer1-plugins-good)" >&2
	done
fi

# --- boot: nothing to see (no menu, no logo, no countdown, no loader or kernel text) ---
touch "$LOADER"; backup "$LOADER"
set_kv() { # file key value: key="value", replacing the line if the key is already there
	if grep -q "^$2=" "$1"; then
		sed "s|^$2=.*|$2=\"$3\"|" "$1" > "$1.new" && cat "$1.new" > "$1" && rm -f "$1.new"
	else
		printf '%s="%s"\n' "$2" "$3" >> "$1"
	fi
}
set_kv "$LOADER" beastie_disable YES
set_kv "$LOADER" loader_logo none
set_kv "$LOADER" loader_color NO
set_kv "$LOADER" verbose_loading NO
set_kv "$LOADER" autoboot_delay "$BOOT_DELAY"
set_kv "$LOADER" boot_mute YES
# boot_mute shows the picture named in splash= (FreeBSD's own logo by default): use the hyadeOS star, in the same
# format (240x200 PNG, RGBA). Without the file the loader keeps FreeBSD's.
if [ -f "$SPLASH_SRC" ]; then
	mkdir -p "$(dirname "$SPLASH")"
	cp "$SPLASH_SRC" "$SPLASH" && chmod 444 "$SPLASH"
	set_kv "$LOADER" splash /boot/images/hyadeos-splash.png
	set_kv "$LOADER" shutdown_splash /boot/images/hyadeos-splash.png
else
	echo "WARNING: $SPLASH_SRC not found, the FreeBSD logo stays." >&2
fi
# --- services: no "Starting ..." lines on the console ---
touch "$RCCONF"; backup "$RCCONF"
set_kv "$RCCONF" rc_startmsgs NO

# --- automatic login entry ---
touch "$GETTYTAB"; backup "$GETTYTAB"
if ! grep -q "^$CLASS:" "$GETTYTAB"; then
	printf '\n# %s\n%s:\\\n\t:im=:al=%s:tc=Pc:\n' "$MARK" "$CLASS" "$USER_NAME" >> "$GETTYTAB"
else
	sed -e "s|:im=:al=|:al=|" -e "s|:al=[^:]*:|:im=:al=$USER_NAME:|" "$GETTYTAB" > "$GETTYTAB.new" && cat "$GETTYTAB.new" > "$GETTYTAB" && rm -f "$GETTYTAB.new"
fi

# --- first console uses it (the others stay as they are) ---
if [ -f "$TTYS" ]; then
	backup "$TTYS"
	sed "s|^ttyv0[[:space:]].*|ttyv0	\"/usr/libexec/getty $CLASS\"	xterm	on	secure|" "$TTYS" > "$TTYS.new" && cat "$TTYS.new" > "$TTYS" && rm -f "$TTYS.new"
else
	echo "WARNING: $TTYS not found, the console login was not changed." >&2
fi

# --- start X after the automatic login, on ttyv0 only ---
mkdir -p "$HOME_DIR"
touch "$PROFILE"; backup "$PROFILE"
# (an older block from a previous run is replaced, so a second run brings it up to date)
if grep -q "$MARK" "$PROFILE"; then
	awk -v mark="# $MARK" 'index($0, mark) == 1 { skip = 1 } !skip { print } skip && /^fi$/ { skip = 0 }' "$PROFILE" > "$PROFILE.new" && cat "$PROFILE.new" > "$PROFILE" && rm -f "$PROFILE.new"
fi
if ! grep -q "$MARK" "$PROFILE"; then
	cat >> "$PROFILE" <<EOP
# $MARK: start the hyadeOS desktop after the automatic login on the first console
if [ -z "\${DISPLAY:-}" ] && [ "\$(tty)" = "/dev/ttyv0" ]; then
	clear
	# getty logs in again the moment X exits, so a crashing X would restart forever. After 3 starts
	# within 2 minutes, stay at the prompt instead (run startx to try again).
	tries="\$HOME/.startx.tries"
	now=\$(date +%s)
	recent=""
	n=0
	for t in \$(cat "\$tries" 2>/dev/null); do
		if [ \$((now - t)) -lt 120 ]; then recent="\$recent \$t"; n=\$((n + 1)); fi
	done
	if [ \$n -ge 3 ]; then
		rm -f "\$tries"
		echo "hyadeOS: the desktop stopped 3 times in 2 minutes, so it is not restarting."
		echo "Look at ~/.startx.log and /var/log/Xorg.0.log, then run: startx"
	else
		echo "\$recent \$now" > "\$tries"
		exec startx > "\$HOME/.startx.log" 2>&1
	fi
fi
EOP
fi
fix_owner "$PROFILE"
# no "Last login" and no message of the day before the desktop
if [ ! -f "$HUSH" ]; then printf '# %s\n' "$MARK" > "$HUSH"; fix_owner "$HUSH"; fi

# --- what X runs: window manager, wait for the kernel, then the browser full screen ---
backup "$XINITRC"
cat > "$XINITRC" <<EOX
#!/bin/sh
# $MARK: written by freebsd/setup-kiosk.sh
export WEBKIT_DISABLE_COMPOSITING_MODE=1
export LIBGL_ALWAYS_SOFTWARE=1
openbox &
# The kernel starts at boot (service hyadeos). Wait up to 60 seconds for it to answer.
i=0
while [ \$i -lt 60 ]; do
	fetch -q -o /dev/null http://127.0.0.1:$PORT/api/system/health && break
	i=\$((i + 1))
	sleep 1
done
# /boot is the hyadeOS start page (the star and its animation): it stays at least $BOOT_MIN ms, then opens the desktop.
exec surf -F "http://127.0.0.1:$PORT/boot?anim=$BOOT_ANIM&min=$BOOT_MIN"
EOX
chmod 755 "$XINITRC"
fix_owner "$XINITRC"

# --- swap: only if the machine has none (install-to-disk.sh makes a partition; a hand install may not) ---
swap_mb() { # 2g / 1024m -> megabytes, or nothing if it is not a size
	case "$1" in
		*[gG]) n=${1%?}; case "$n" in ''|*[!0-9]*) return 1 ;; esac; echo $((n * 1024)) ;;
		*[mM]) n=${1%?}; case "$n" in ''|*[!0-9]*) return 1 ;; esac; echo "$n" ;;
		*) return 1 ;;
	esac
}
if [ "$SWAP" != "0" ]; then
	MB="$(swap_mb "$SWAP")" || { echo "WARNING: bad HYADEOS_SWAP=$SWAP (use 2g, 1024m or 0), swap left alone." >&2; MB=""; }
	have_swap=0
	if [ -z "$ROOT" ]; then
		if [ -n "$(swapinfo 2>/dev/null | sed 1d)" ]; then have_swap=1; fi
	fi
	if [ -f "$FSTAB" ] && grep -Eq '^[^#]*[[:space:]]swap[[:space:]]' "$FSTAB"; then have_swap=1; fi
	if [ -n "$MB" ] && [ "$have_swap" = "0" ] && [ ! -f "$SWAP_MARK" ]; then
		ROOTFS=""
		if [ -z "$ROOT" ]; then ROOTFS="$(mount -p | awk '$2 == "/" && $3 == "zfs" { print $1 }')"; fi
		if [ -n "$ROOTFS" ]; then
			VOL="${ROOTFS%%/*}/hyadeos-swap"
			if zfs create -V "${MB}m" -o org.freebsd:swap=on -o checksum=off -o compression=off -o dedup=off -o sync=disabled -o primarycache=none "$VOL"; then
				swapon "/dev/zvol/$VOL" || true
				echo "zvol:$VOL" > "$SWAP_MARK"
				echo "swap: added ${MB} MB as the ZFS volume $VOL (it is turned on at every boot)."
			else
				echo "WARNING: could not create the swap volume $VOL, no swap added." >&2
			fi
		else
			touch "$FSTAB"; backup "$FSTAB"
			if [ -z "$ROOT" ]; then
				if dd if=/dev/zero of=/usr/swap0 bs=1m count="$MB" 2>/dev/null && chmod 0600 /usr/swap0; then
					printf 'md99\tnone\tswap\tsw,file=/usr/swap0,late\t0\t0\n' >> "$FSTAB"
					swapon -aL || true
					echo "file" > "$SWAP_MARK"
					echo "swap: added ${MB} MB as /usr/swap0 (listed in /etc/fstab)."
				else
					rm -f /usr/swap0
					echo "WARNING: could not create /usr/swap0, no swap added." >&2
				fi
			else
				printf 'md99\tnone\tswap\tsw,file=/usr/swap0,late\t0\t0\n' >> "$FSTAB"
				echo "file" > "$SWAP_MARK"
			fi
		fi
	fi
fi

echo "Done. Reboot: a black screen, then the hyadeOS star, then the desktop. No FreeBSD text."
echo "If something is wrong: Alt+F2 (another console) or SSH, then: sh freebsd/setup-kiosk.sh --undo $USER_NAME"
