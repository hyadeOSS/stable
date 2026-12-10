// Which network interfaces are a real wired connection. One list, used by every route that needs it: wireless
// adapters have their own Wi-Fi panel, and virtual ones (VMs, WSL, VPNs) are not the computer's own link.
"use strict";

const NOT_ETHERNET = ["wi-fi", "wlan", "wireless", "virtual", "vbox", "vmware", "vethernet", "wsl", "hyper-v", "tailscale", "zerotier", "vpn", "bluetooth"];

function isWiredInterface(name, platform = process.platform) {
  const lower = String(name || "").toLowerCase();
  if (NOT_ETHERNET.some(word => lower.includes(word))) return false;
  if (platform === "darwin" && lower === "en0") return false;   // on a Mac en0 is usually the Wi-Fi card
  return true;
}

// [{ name, ip }] of the wired interfaces that have an IPv4 address (`interfaces` is os.networkInterfaces()).
function wiredInterfaces(interfaces, platform = process.platform) {
  const found = [];
  for (const [name, nets] of Object.entries(interfaces || {})) {
    if (!isWiredInterface(name, platform)) continue;
    const net = (nets || []).find(n => n.family === "IPv4" && !n.internal);
    if (net) found.push({ name, ip: net.address });
  }
  return found;
}

module.exports = { isWiredInterface, wiredInterfaces, NOT_ETHERNET };
