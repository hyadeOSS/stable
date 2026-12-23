#!/bin/sh
#
# Lets the hyadeOS kernel use Wi-Fi on FreeBSD. Run as root, once:
#
#   sh freebsd/setup-wifi.sh <user> [--country IT] [--regdomain ETSI]    set it up
#   sh freebsd/setup-wifi.sh --undo <user>                               take it all away
#
# <user> is the one that runs the kernel (hyadeos_user in freebsd/rc.d/hyadeos).
#
# Why: the kernel runs as a normal user, and creating a wlan interface, bringing it up and joining a
# network are root jobs. Instead of running the whole kernel as root, only ONE small script is
# allowed to run as root, through doas(1):
#
#   /usr/local/libexec/hyadeos-wifi          a copy of freebsd/hyadeos-wifi.sh, owned by root. It is
#                                            a COPY on purpose: the hyadeOS folder belongs to the user,
#                                            and a file the user can edit must not run as root.
#   /usr/local/etc/doas.conf                 one rule between "# hyadeos-wifi" markers:
#                                            permit nopass <user> as root cmd /usr/local/libexec/hyadeos-wifi
#   /var/db/hyadeos/wlan.conf                country and regulatory domain for the radio (optional)
#   /var/db/hyadeos/known                    the networks joined before (made by the helper, root only)
#
# It installs the doas package if it is missing (pkg install doas). When hyadeOS is updated and
# freebsd/hyadeos-wifi.sh changed, run this again to copy the new version in (the kernel says so).
# HYADEOS_ROOT=/some/dir runs it against a copy of the files, without pkg (for tests).

set -eu

UNDO=0
COUNTRY=""
REGDOMAIN=""
USER_NAME=""
while [ $# -gt 0 ]; do
	case "$1" in
		--undo) UNDO=1 ;;
		--country) [ $# -ge 2 ] || { echo "--country needs a code like IT" >&2; exit 2; }; COUNTRY="$2"; shift ;;
		--regdomain) [ $# -ge 2 ] || { echo "--regdomain needs a name like ETSI" >&2; exit 2; }; REGDOMAIN="$2"; shift ;;
		-*) echo "unknown option: $1" >&2; exit 2 ;;
		*) USER_NAME="$1" ;;
	esac
	shift
done
[ -n "$USER_NAME" ] || { echo "usage: sh setup-wifi.sh [--undo] <user> [--country IT] [--regdomain ETSI]" >&2; exit 2; }
case "$COUNTRY" in ''|[A-Z][A-Z]) ;; *) echo "--country must be two capital letters (IT)" >&2; exit 2 ;; esac
case "$REGDOMAIN" in *[!A-Za-z0-9]*) echo "--regdomain must be letters and digits (ETSI)" >&2; exit 2 ;; esac
case "$USER_NAME" in *[!A-Za-z0-9._-]*) echo "bad user name: $USER_NAME" >&2; exit 2 ;; esac

ROOT="${HYADEOS_ROOT:-}"
HERE="$(cd "$(dirname "$0")" && pwd)"
HELPER_SRC="$HERE/hyadeos-wifi.sh"
HELPER="$ROOT/usr/local/libexec/hyadeos-wifi"
DOAS_CONF="$ROOT/usr/local/etc/doas.conf"
STATE_DIR="$ROOT/var/db/hyadeos"
BEGIN="# hyadeos-wifi begin"
END="# hyadeos-wifi end"

if [ -z "$ROOT" ]; then
	[ "$(id -u)" = "0" ] || { echo "Run this as root (su -)." >&2; exit 1; }
	id "$USER_NAME" >/dev/null 2>&1 || { echo "User $USER_NAME does not exist." >&2; exit 1; }
fi

# Removes the marked block from doas.conf, leaving the rest.
strip_block() {
	[ -f "$DOAS_CONF" ] || return 0
	awk -v b="$BEGIN" -v e="$END" '$0 == b { skip = 1; next } $0 == e { skip = 0; next } !skip { print }' "$DOAS_CONF" > "$DOAS_CONF.hyadeos-new"
	cat "$DOAS_CONF.hyadeos-new" > "$DOAS_CONF"
	rm -f "$DOAS_CONF.hyadeos-new"
}

if [ "$UNDO" = "1" ]; then
	strip_block
	rm -f "$HELPER" "$STATE_DIR/wlan.conf" "$STATE_DIR/known" "$STATE_DIR/radio-off" "$STATE_DIR"/wpa_supplicant-hyadeos.conf
	echo "Done. The Wi-Fi helper and its doas rule are gone (the doas package, if it was installed, stays)."
	exit 0
fi

[ -f "$HELPER_SRC" ] || { echo "Cannot find $HELPER_SRC." >&2; exit 1; }

# --- doas ---
if [ -z "$ROOT" ] && ! command -v doas >/dev/null 2>&1; then
	echo "Installing doas (pkg install doas)..."
	pkg install -y doas
fi

# --- the helper: a root-owned copy ---
mkdir -p "$(dirname "$HELPER")"
cp "$HELPER_SRC" "$HELPER.new"
if [ -z "$ROOT" ]; then chown root:wheel "$HELPER.new"; fi
chmod 755 "$HELPER.new"
mv "$HELPER.new" "$HELPER"
echo "installed $HELPER"

# --- the doas rule ---
mkdir -p "$(dirname "$DOAS_CONF")"
touch "$DOAS_CONF"
strip_block
{
	echo "$BEGIN"
	echo "permit nopass $USER_NAME as root cmd /usr/local/libexec/hyadeos-wifi"
	echo "$END"
} >> "$DOAS_CONF"
if [ -z "$ROOT" ]; then chown root:wheel "$DOAS_CONF"; fi
chmod 644 "$DOAS_CONF"
echo "updated $DOAS_CONF"

# --- country / regulatory domain (optional) ---
mkdir -p "$STATE_DIR"
chmod 700 "$STATE_DIR"
if [ -n "$COUNTRY" ]; then
	{ echo "country=$COUNTRY"; if [ -n "$REGDOMAIN" ]; then echo "regdomain=$REGDOMAIN"; fi; } > "$STATE_DIR/wlan.conf"
	echo "wrote $STATE_DIR/wlan.conf"
fi

# --- check ---
if [ -z "$ROOT" ]; then
	echo "Done. In hyadeOS the Wi-Fi panel can now join networks. To check as $USER_NAME:"
	echo "    su $USER_NAME -c 'doas -n $HELPER version'      (it must print $(sed -n 's/^VERSION=//p' "$HELPER_SRC" | head -n 1))"
else
	echo "Done (test root)."
fi
