#!/bin/sh
#
# hyadeos-wifi: the root side of Wi-Fi for hyadeOS on FreeBSD.
#
# The hyadeOS kernel runs as a normal user (hyadeos_user in freebsd/rc.d/hyadeos) and cannot create
# a wlan interface, bring it up or join a network. It calls this script through doas(1), and the
# doas rule (see setup-wifi.sh) allows exactly this one file. So this file is the whole privileged
# surface: it is owned by root, installed by setup-wifi.sh into /usr/local/libexec (NOT run from the
# user-owned hyadeOS folder), and it checks everything it is given.
#
#   hyadeos-wifi version              prints the interface version
#   hyadeos-wifi power on|off         radio on / off
#   hyadeos-wifi scan                 raw `ifconfig wlanN scan` output
#   hyadeos-wifi connect SSID         join SSID. The password (empty for an open network) is read
#                                     from the FIRST LINE OF STANDARD INPUT, never from the command
#                                     line, where `ps` would show it.
#
# Exit codes: 0 ok, 2 no adapter / bad use, 3 the network was not joined (wrong password).
# The message for the user is the last line on standard error.

set -eu

VERSION=1
PATH="${HYADEOS_WIFI_PATH:-/sbin:/bin:/usr/sbin:/usr/bin:/usr/local/sbin:/usr/local/bin}"
export PATH
STATE_DIR="${HYADEOS_WIFI_DIR:-/var/db/hyadeos}"
CONF="$STATE_DIR/wpa_supplicant-hyadeos.conf"
PIDFILE="$STATE_DIR/wpa_supplicant-hyadeos.pid"
LOG="${HYADEOS_WIFI_LOG:-/var/log/hyadeos-wpa.log}"
SETTINGS="$STATE_DIR/wlan.conf"          # written by setup-wifi.sh: country=IT, regdomain=ETSI
WAIT_SECONDS="${HYADEOS_WIFI_WAIT:-20}"

fail() { code="$1"; shift; echo "hyadeos-wifi: $*" >&2; exit "$code"; }

[ "$(id -u)" = "0" ] || fail 2 "must run as root (through doas)."

# ---- the wlan interface ---------------------------------------------------------------------
create_args() {
	country=""; regdomain=""
	if [ -f "$SETTINGS" ]; then
		country="$(sed -n 's/^country=//p' "$SETTINGS" | head -n 1)"
		regdomain="$(sed -n 's/^regdomain=//p' "$SETTINGS" | head -n 1)"
	fi
	out=""
	case "$country" in [A-Z][A-Z]) out="country $country" ;; esac
	case "$regdomain" in ''|*[!A-Za-z0-9]*) ;; *) out="$out regdomain $regdomain" ;; esac
	echo "$out"
}

# Prints the name of the wlan interface, creating wlan0 on the first radio if there is none.
wlan_iface() {
	existing="$(ifconfig -l | tr ' ' '\n' | grep -m 1 '^wlan[0-9][0-9]*$' || true)"
	if [ -n "$existing" ]; then echo "$existing"; return 0; fi
	dev="$(sysctl -n net.wlan.devices 2>/dev/null | awk '{ print $1 }')"
	[ -n "$dev" ] || fail 2 "No Wi-Fi adapter found."
	case "$dev" in *[!a-z0-9]*|'') fail 2 "Unexpected adapter name." ;; esac
	# shellcheck disable=SC2046
	ifconfig wlan0 create wlandev "$dev" $(create_args) >/dev/null
	echo wlan0
}

stop_supplicant() {
	if [ -f "$PIDFILE" ]; then
		pid="$(cat "$PIDFILE" 2>/dev/null || true)"
		case "$pid" in ''|*[!0-9]*) ;; *) kill "$pid" 2>/dev/null || true ;; esac
		rm -f "$PIDFILE"
	fi
	killall wpa_supplicant >/dev/null 2>&1 || true
}

# ---- checks on what the kernel passes -------------------------------------------------------
# Control characters would add lines to the supplicant's config file.
has_control() { [ "$(printf '%s' "$1" | LC_ALL=C tr -d '[:cntrl:]' | wc -c)" != "$(printf '%s' "$1" | wc -c)" ]; }
byte_length() { printf '%s' "$1" | wc -c | tr -d ' '; }

check_ssid() {
	[ -n "$1" ] || fail 2 "Invalid network name."
	has_control "$1" && fail 2 "Invalid network name."
	[ "$(byte_length "$1")" -le 32 ] || fail 2 "Invalid network name."
	return 0
}
check_password() {
	[ -n "$1" ] || return 0
	has_control "$1" && fail 2 "Invalid password."
	len="$(byte_length "$1")"
	if [ "$len" -ge 8 ] && [ "$len" -le 63 ]; then return 0; fi
	if [ "$len" -eq 64 ] && printf '%s' "$1" | grep -Eq '^[0-9a-fA-F]{64}$'; then return 0; fi
	fail 2 "The password must have 8 to 63 characters."
}

# ---- verbs ----------------------------------------------------------------------------------
cmd_power() {
	case "${1:-}" in on|off) ;; *) fail 2 "usage: power on|off" ;; esac
	iface="$(wlan_iface)"
	if [ "$1" = "off" ]; then stop_supplicant; ifconfig "$iface" down; else ifconfig "$iface" up; fi
}

cmd_scan() {
	iface="$(wlan_iface)"
	ifconfig "$iface" up
	ifconfig "$iface" scan
}

# The network name `ifconfig` shows once joined: ssid "Home Net" channel 6 / ssid Home channel 6.
joined_ssid() {
	ifconfig "$1" | grep -q 'status: associated' || return 1
	ifconfig "$1" | sed -n 's/^[[:space:]]*ssid \(.*\) channel [0-9].*/\1/p' | head -n 1 | sed 's/^"\(.*\)"$/\1/'
}

cmd_connect() {
	ssid="${1:-}"
	IFS= read -r password || password=""
	check_ssid "$ssid"
	check_password "$password"
	iface="$(wlan_iface)"

	stop_supplicant
	# Leave whatever the radio was joined to: otherwise "associated" below could be the OLD network
	# and a wrong password would look like a success.
	ifconfig "$iface" down >/dev/null 2>&1 || true
	ifconfig "$iface" up

	if [ -n "$password" ]; then
		mkdir -p "$STATE_DIR"; chmod 700 "$STATE_DIR"
		hex="$(printf '%s' "$ssid" | od -An -tx1 | tr -d ' \n')"
		if printf '%s' "$password" | grep -Eq '^[0-9a-fA-F]{64}$'; then psk="$password"; else psk="\"$password\""; fi
		umask 077
		{
			echo "# Written by hyadeOS. Holds a Wi-Fi password: readable by root only."
			echo "ctrl_interface=/var/run/wpa_supplicant"
			echo "update_config=0"
			echo "network={"
			printf '\tssid=%s\n' "$hex"
			printf '\tpsk=%s\n' "$psk"
			echo "	key_mgmt=WPA-PSK"
			echo "}"
		} > "$CONF"
		wpa_supplicant -B -i "$iface" -D bsd -c "$CONF" -P "$PIDFILE" -f "$LOG" >/dev/null
	else
		ifconfig "$iface" ssid "$ssid" up
	fi

	# Wait for the radio to join THIS network (a wrong password never does), then get an address.
	n=0
	while [ "$n" -lt "$WAIT_SECONDS" ]; do
		now="$(joined_ssid "$iface" || true)"
		if [ "$now" = "$ssid" ]; then
			killall dhclient >/dev/null 2>&1 || true
			dhclient "$iface" >/dev/null 2>&1 || fail 3 "Joined the network but got no address from it."
			ifconfig "$iface"
			return 0
		fi
		n=$((n + 1))
		sleep 1
	done
	stop_supplicant
	ifconfig "$iface" down >/dev/null 2>&1 || true
	ifconfig "$iface" up >/dev/null 2>&1 || true
	if [ -n "$password" ]; then fail 3 "Could not join the network: check the password."; fi
	fail 3 "Could not join the network."
}

case "${1:-}" in
	version) echo "$VERSION" ;;
	power) shift; cmd_power "$@" ;;
	scan) cmd_scan ;;
	connect) shift; cmd_connect "$@" ;;
	*) fail 2 "usage: hyadeos-wifi version | power on|off | scan | connect SSID (password on stdin)" ;;
esac
