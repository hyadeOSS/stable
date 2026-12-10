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
#   hyadeos-wifi power on|off         radio on / off (off is remembered: no automatic reconnect)
#   hyadeos-wifi scan                 raw `ifconfig wlanN scan` output
#   hyadeos-wifi connect SSID         join SSID and REMEMBER it. The password (empty for an open
#                                     network) is read from the FIRST LINE OF STANDARD INPUT, never
#                                     from the command line, where `ps` would show it.
#   hyadeos-wifi reconnect            join the best remembered network that is in range (the kernel
#                                     calls it at start). Prints: connected SSID | already SSID |
#                                     none | nothing-known | radio-off
#   hyadeos-wifi forget SSID          remove a remembered network
#   hyadeos-wifi list                 the names of the remembered networks, one per line (never a password)
#   hyadeos-wifi disconnect           leave the current network, keep it remembered. No automatic
#                                     reconnect until the user joins a network or switches the radio on
#
# Remembered networks live in $STATE_DIR/known (root only, mode 0600, one "name<TAB>password" line
# each, newest last, none is ever dropped): the same secret the supplicant's config file already holds.
#
# Exit codes: 0 ok, 2 no adapter / bad use, 3 the network was not joined (wrong password).
# The message for the user is the last line on standard error.

set -eu

VERSION=4
PATH="${HYADEOS_WIFI_PATH:-/sbin:/bin:/usr/sbin:/usr/bin:/usr/local/sbin:/usr/local/bin}"
export PATH
STATE_DIR="${HYADEOS_WIFI_DIR:-/var/db/hyadeos}"
CONF="$STATE_DIR/wpa_supplicant-hyadeos.conf"
PIDFILE="$STATE_DIR/wpa_supplicant-hyadeos.pid"
LOG="${HYADEOS_WIFI_LOG:-/var/log/hyadeos-wpa.log}"
SETTINGS="$STATE_DIR/wlan.conf"          # written by setup-wifi.sh: country=IT, regdomain=ETSI
KNOWN="$STATE_DIR/known"                 # remembered networks
RADIO_OFF="$STATE_DIR/radio-off"         # present while the user has the radio switched off
LEFT="$STATE_DIR/left"                   # present after the user chose "disconnect": no automatic reconnect
TAB="$(printf '\t')"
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
existing_iface() { ifconfig -l | tr ' ' '\n' | grep -m 1 '^wlan[0-9][0-9]*$' || true; }

wlan_iface() {
	existing="$(existing_iface)"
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

# ---- remembered networks ---------------------------------------------------------------------
remember() { # ssid password
	mkdir -p "$STATE_DIR"; chmod 700 "$STATE_DIR"
	umask 077
	{
		if [ -f "$KNOWN" ]; then S="$1" awk -F "$TAB" '$1 != ENVIRON["S"]' "$KNOWN"; fi
		printf '%s\t%s\n' "$1" "$2"
	} > "$KNOWN.new"
	mv "$KNOWN.new" "$KNOWN"
	chmod 600 "$KNOWN"
}

# ---- verbs ----------------------------------------------------------------------------------
cmd_power() {
	case "${1:-}" in on|off) ;; *) fail 2 "usage: power on|off" ;; esac
	# Off takes the interface away (destroy) and on creates it again. Only taking it down and up
	# leaves the Atheros driver in a state where `scan` finds nothing, so a network list that was
	# fine before switching the radio off came back empty.
	existing="$(existing_iface)"
	if [ "$1" = "off" ]; then
		mkdir -p "$STATE_DIR"; chmod 700 "$STATE_DIR"; : > "$RADIO_OFF"
		stop_supplicant
		if [ -n "$existing" ]; then ifconfig "$existing" down || true; ifconfig "$existing" destroy; fi
	else
		rm -f "$RADIO_OFF" "$LEFT"
		# Already joined to a network: leave it alone. Otherwise start from a fresh interface.
		if [ -n "$existing" ] && ifconfig "$existing" | grep -q 'status: associated'; then
			ifconfig "$existing" up
			return 0
		fi
		if [ -n "$existing" ]; then stop_supplicant; ifconfig "$existing" down || true; ifconfig "$existing" destroy; fi
		iface="$(wlan_iface)"
		ifconfig "$iface" up
	fi
}

# A supplicant of ours is running (a join is under way or done): the interface is not ours to rebuild.
supplicant_running() {
	[ -f "$PIDFILE" ] || return 1
	pid="$(cat "$PIDFILE" 2>/dev/null || true)"
	case "$pid" in ''|*[!0-9]*) return 1 ;; esac
	kill -0 "$pid" 2>/dev/null
}

# The raw `ifconfig wlanN scan`. The Atheros radio can get stuck (parked on one channel, "no carrier") and
# then finds nothing, for ever, while it looks fine. A list with no network at all, on an interface that is
# neither joined nor being joined, means stuck: the interface is rebuilt (the same remedy as switching the
# radio off and on) and the scan is tried once more.
raw_scan() {
	iface="$(wlan_iface)"
	ifconfig "$iface" up
	out="$(ifconfig "$iface" scan 2>/dev/null || true)"
	if ! printf '%s\n' "$out" | grep -Eq '([0-9a-fA-F]{2}:){5}[0-9a-fA-F]{2}' \
		&& ! ifconfig "$iface" | grep -q 'status: associated' && ! supplicant_running; then
		ifconfig "$iface" down >/dev/null 2>&1 || true
		ifconfig "$iface" destroy >/dev/null 2>&1 || true
		iface="$(wlan_iface)"
		ifconfig "$iface" up
		sleep "${HYADEOS_WIFI_SETTLE:-3}"
		out="$(ifconfig "$iface" scan 2>/dev/null || true)"
	fi
	printf '%s\n' "$out"
}

cmd_scan() {
	raw_scan
}

# The network name `ifconfig` shows once joined: ssid "Home Net" channel 6 / ssid Home channel 6.
joined_ssid() {
	ifconfig "$1" | grep -q 'status: associated' || return 1
	ifconfig "$1" | sed -n 's/^[[:space:]]*ssid \(.*\) channel [0-9].*/\1/p' | head -n 1 | sed 's/^"\(.*\)"$/\1/'
}

# Joins a network and gets an address. Returns 0, or 1 with the reason in $JOIN_ERROR.
join_network() { # ssid password
	ssid="$1"; password="$2"
	iface="$(wlan_iface)"
	JOIN_ERROR=""

	stop_supplicant
	# Leave whatever the radio was joined to: otherwise "associated" below could be the OLD network
	# and a wrong password would look like a success.
	ifconfig "$iface" down >/dev/null 2>&1 || true
	ifconfig "$iface" up

	if [ -n "$password" ]; then
		mkdir -p "$STATE_DIR"; chmod 700 "$STATE_DIR"
		hex="$(printf '%s' "$ssid" | od -An -tx1 | tr -d ' \n')"
		if printf '%s' "$password" | grep -Eq '^[0-9a-fA-F]{64}$'; then psk="$password"; else psk="\"$password\""; fi
		( umask 077
		{
			echo "# Written by hyadeOS. Holds a Wi-Fi password: readable by root only."
			echo "ctrl_interface=/var/run/wpa_supplicant"
			echo "update_config=0"
			echo "network={"
			printf '\tssid=%s\n' "$hex"
			printf '\tpsk=%s\n' "$psk"
			echo "	key_mgmt=WPA-PSK"
			echo "}"
		} > "$CONF" )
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
			if dhclient "$iface" >/dev/null 2>&1; then return 0; fi
			JOIN_ERROR="Joined the network but got no address from it."
			return 1
		fi
		n=$((n + 1))
		sleep 1
	done
	stop_supplicant
	ifconfig "$iface" down >/dev/null 2>&1 || true
	ifconfig "$iface" up >/dev/null 2>&1 || true
	if [ -n "$password" ]; then JOIN_ERROR="Could not join the network: check the password."; else JOIN_ERROR="Could not join the network."; fi
	return 1
}

cmd_connect() {
	ssid="${1:-}"
	IFS= read -r password || password=""
	check_ssid "$ssid"
	check_password "$password"
	rm -f "$RADIO_OFF" "$LEFT"
	join_network "$ssid" "$password" || fail 3 "$JOIN_ERROR"
	remember "$ssid" "$password"
	ifconfig "$(wlan_iface)"
}

# Visible networks, strongest first, one name per line.
visible_networks() {
	raw_scan | awk '
		NR > 1 && match($0, /[0-9a-fA-F][0-9a-fA-F]:[0-9a-fA-F][0-9a-fA-F]:[0-9a-fA-F][0-9a-fA-F]:[0-9a-fA-F][0-9a-fA-F]:[0-9a-fA-F][0-9a-fA-F]:[0-9a-fA-F][0-9a-fA-F]/) {
			ssid = substr($0, 1, RSTART - 1); sub(/[ \t]+$/, "", ssid)
			rest = substr($0, RSTART + RLENGTH); split(rest, f, " "); split(f[3], sn, ":")
			if (ssid != "") printf "%s\t%s\n", sn[1], ssid
		}' | sort -rn | awk -F "$TAB" '!seen[$2]++' | cut -f2-
}

cmd_reconnect() {
	if [ -f "$RADIO_OFF" ]; then echo "radio-off"; return 0; fi
	if [ -f "$LEFT" ]; then echo "disconnected"; return 0; fi
	if [ ! -s "$KNOWN" ]; then echo "nothing-known"; return 0; fi
	iface="$(wlan_iface)"
	current="$(joined_ssid "$iface" || true)"
	if [ -n "$current" ] && ifconfig "$iface" | grep -q '^[[:space:]]*inet '; then echo "already $current"; return 0; fi
	ifconfig "$iface" up
	list="$(visible_networks "$iface")"
	tried=0
	while IFS= read -r ssid; do
		[ -n "$ssid" ] || continue
		entry="$(S="$ssid" awk -F "$TAB" '$1 == ENVIRON["S"] { print "x" $2; exit }' "$KNOWN")"
		[ -n "$entry" ] || continue
		tried=1
		if join_network "$ssid" "${entry#x}"; then echo "connected $ssid"; return 0; fi
	done <<EOF
$list
EOF
	if [ "$tried" = "1" ]; then fail 3 "Could not join any remembered network."; fi
	echo "none"
}

cmd_forget() {
	ssid="${1:-}"
	check_ssid "$ssid"
	if [ -f "$KNOWN" ]; then
		S="$ssid" awk -F "$TAB" '$1 != ENVIRON["S"]' "$KNOWN" > "$KNOWN.new" || true
		mv "$KNOWN.new" "$KNOWN"; chmod 600 "$KNOWN"
	fi
}

# The names of the remembered networks (the file also holds their passwords: only the names go out).
cmd_list() {
	if [ -s "$KNOWN" ]; then cut -f1 "$KNOWN"; fi
}

# Leave the current network but keep it remembered, and do not rejoin by itself until asked.
cmd_disconnect() {
	iface="$(existing_iface)"
	mkdir -p "$STATE_DIR"; chmod 700 "$STATE_DIR"; : > "$LEFT"
	stop_supplicant
	killall dhclient >/dev/null 2>&1 || true
	if [ -n "$iface" ]; then
		ifconfig "$iface" down >/dev/null 2>&1 || true
		ifconfig "$iface" up >/dev/null 2>&1 || true
	fi
}

case "${1:-}" in
	version) echo "$VERSION" ;;
	power) shift; cmd_power "$@" ;;
	scan) cmd_scan ;;
	connect) shift; cmd_connect "$@" ;;
	reconnect) cmd_reconnect ;;
	forget) shift; cmd_forget "$@" ;;
	list) cmd_list ;;
	disconnect) cmd_disconnect ;;
	*) fail 2 "usage: hyadeos-wifi version | power on|off | scan | connect SSID (password on stdin) | reconnect | forget SSID | list | disconnect" ;;
esac
