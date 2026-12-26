// The Wi-Fi interface, shared by the Control Panel and Settings > Wi-Fi.
//
//   hyadeOSNetwork.mount(element, { compact?, onChange? })  -> { scan(), destroy() }
//   hyadeOSNetwork.watch(callback)                          -> stop()   (state only, no list: the tray icon)
//
// It talks to the kernel's network manager only (/api/network/*): the state comes from one event stream (with
// polling when the stream is not available) and every action answers with a real result. While hyadeOS works
// the person sees it: a thin progress bar, a line that says what is happening with the seconds that passed, and
// the row that was clicked is locked against a second click.
//
// Everything is built with the DOM (a network name is text from the air, never markup), the colors follow the
// text color of the page (`currentColor`) and the accent, and the list works with the keyboard.
(function () {
  "use strict";

  // i18n.js is on every page that loads this file.

  // ---- the state: one stream for the whole page ------------------------------------------------
  let snapshot = null;
  const listeners = new Set();
  let source = null;
  let pollTimer = null;
  const local = { opKey: "", since: 0 };

  function accept(next) {
    if (!next) return;
    // `startedAt` comes from the server's clock; the seconds shown are counted on this one.
    const key = next.op === "idle" ? "" : next.op + "|" + (next.target || "") + "|" + (next.startedAt || 0);
    if (key !== local.opKey) { local.opKey = key; local.since = key ? Date.now() : 0; }
    snapshot = next;
    listeners.forEach(fn => { try { fn(snapshot); } catch (_) { /* one listener must not stop the others */ } });
  }
  async function poll() {
    try { const r = await fetch("/api/network/status", { cache: "no-store" }); if (r.ok) accept(await r.json()); } catch (_) { /* offline: try again */ }
  }
  function startStream() {
    if (source || pollTimer) return;
    const startPolling = () => { if (!pollTimer) { poll(); pollTimer = setInterval(poll, 3000); } };
    if (!window.EventSource) return startPolling();
    source = new EventSource("/api/network/events");
    source.addEventListener("state", e => { try { accept(JSON.parse(e.data)); } catch (_) { /* ignore a broken frame */ } });
    source.onopen = () => { if (pollTimer) { clearInterval(pollTimer); pollTimer = null; } };
    source.onerror = () => startPolling();   // EventSource retries by itself; polling covers the gap
  }
  function stopStream() {
    if (listeners.size) return;
    if (source) { source.close(); source = null; }
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
  }
  function subscribe(fn) {
    listeners.add(fn);
    startStream();
    if (snapshot) fn(snapshot); else poll();
    return () => { listeners.delete(fn); stopStream(); };
  }

  async function call(path, body) {
    let response;
    try {
      response = await fetch("/api/network/" + path, body === undefined ? { cache: "no-store" } : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    } catch (_) {
      const error = new Error("offline"); error.code = "OFFLINE"; throw error;
    }
    let data = {};
    try { data = await response.json(); } catch (_) { /* not JSON */ }
    if (!response.ok || data.success === false) {
      const error = new Error(data.error || data.reason || "Wi-Fi failed.");
      error.code = data.code || "FAILED"; error.needsPassword = !!data.needsPassword;
      throw error;
    }
    if (data.networks !== undefined || data.connected !== undefined) accept(data);
    return data;
  }

  // The words for a failure. The kernel sends a code; the English fallback is the kernel's own text.
  function errorText(error) {
    switch (error && error.code) {
      case "NO_RADIO": return hyadeOSI18n.t("net.error.no-radio", "No Wi-Fi adapter was found.");
      case "NO_SETUP": return hyadeOSI18n.t("net.error.no-setup", "Wi-Fi is not set up on this computer yet.");
      case "TIMEOUT": return hyadeOSI18n.t("net.error.timeout", "That took too long. Try again.");
      case "BAD_PASSWORD": return hyadeOSI18n.t("net.error.bad-password", "The password is wrong.");
      case "NEEDS_PASSWORD": return hyadeOSI18n.t("net.error.needs-password", "This network needs a password.");
      case "INVALID": return hyadeOSI18n.t("net.error.invalid", "That name or password cannot be used.");
      case "CANCELED": return hyadeOSI18n.t("net.error.canceled", "Canceled.");
      case "UNSUPPORTED": return hyadeOSI18n.t("net.error.unsupported", "This is not available on this system.");
      case "TOO_MANY": return hyadeOSI18n.t("net.error.too-many", "Too many requests. Try again in a moment.");
      case "OFFLINE": return hyadeOSI18n.t("net.error.offline", "hyadeOS is not answering.");
      default: return hyadeOSI18n.t("net.error.failed", "Wi-Fi failed.");
    }
  }

  // The line that says what hyadeOS is doing, or what the connection is.
  function statusLine(s, secondsText) {
    const name = s.target || s.connected || "";
    switch (s.op) {
      case "scanning": return hyadeOSI18n.t("net.status.scanning", "Looking for networks…") + secondsText;
      case "connecting":
        if (s.phase === "verifying") return hyadeOSI18n.t("net.status.verifying", "Checking the connection…") + secondsText;
        if (s.phase === "dhcp") return hyadeOSI18n.t("net.status.address", "Getting an address…") + secondsText;
        return hyadeOSI18n.t("net.status.connecting", "Connecting to {name}…", { name }) + secondsText;
      case "disconnecting": return hyadeOSI18n.t("net.status.disconnecting", "Disconnecting…") + secondsText;
      case "power": return hyadeOSI18n.t("net.status.power", "Switching the Wi-Fi radio…") + secondsText;
      case "forgetting": return hyadeOSI18n.t("net.status.forgetting", "Forgetting {name}…", { name }) + secondsText;
      case "reconnecting": return hyadeOSI18n.t("net.status.reconnecting", "Rejoining a known network…") + secondsText;
      case "reading": return hyadeOSI18n.t("net.status.reading", "Reading the saved networks…") + secondsText;
      default: break;
    }
    if (!s.available) return hyadeOSI18n.t("net.status.unavailable", "Wi-Fi is not available on this system.");
    if (!s.radio) return hyadeOSI18n.t("net.status.off", "Wi-Fi is off.");
    if (s.connected) {
      const ip = s.ip ? " · " + s.ip : "";
      if (s.internet === "offline") return hyadeOSI18n.t("net.status.no-internet", "Connected to {name}, but the Internet does not answer.", { name: s.connected }) + ip;
      if (s.internet === "captive") return hyadeOSI18n.t("net.status.captive", "Connected to {name}. Open its sign-in page to get online.", { name: s.connected }) + ip;
      return hyadeOSI18n.t("net.status.connected", "Connected to {name}", { name: s.connected }) + ip;
    }
    return hyadeOSI18n.t("net.status.not-connected", "Not connected");
  }

  // ---- styles (once) -----------------------------------------------------------------------------
  const STYLE_ID = "hyadeos-network-ui-style";
  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
.nu { --nu-accent: var(--sys-accent-text, var(--m3-accent-active, #168cff)); font-family: inherit; color: inherit; }
.nu * { box-sizing: border-box; }
.nu-bar { height: 3px; border-radius: 3px; overflow: hidden; background: transparent; margin-bottom: 6px; }
.nu-bar.on { background: color-mix(in srgb, currentColor 12%, transparent); }
.nu-bar i { display: block; height: 100%; width: 38%; border-radius: 3px; background: var(--nu-accent); transform: translateX(-100%); }
.nu-bar.on i { animation: nu-slide 1.3s ease-in-out infinite; }
@keyframes nu-slide { from { transform: translateX(-100%); } to { transform: translateX(270%); } }
.nu-status { font-size: 12px; line-height: 1.4; min-height: 17px; padding: 2px 2px 6px; opacity: .85; }
.nu-status.err { color: var(--mw-danger, #ff6b61); opacity: 1; }
.nu-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; outline: none; }
.nu-row { display: flex; align-items: center; gap: 10px; padding: 8px 10px; border-radius: 10px; cursor: pointer; background: color-mix(in srgb, currentColor 8%, transparent); }
.nu-row:hover { background: color-mix(in srgb, currentColor 14%, transparent); }
.nu-list:focus-visible .nu-row[aria-selected="true"] { box-shadow: inset 0 0 0 2px var(--nu-accent); }
.nu-row.joined { background: color-mix(in srgb, var(--nu-accent) 28%, transparent); }
.nu-row[aria-disabled="true"] { cursor: progress; opacity: .6; }
.nu-sig { display: inline-flex; align-items: flex-end; gap: 2px; width: 18px; height: 14px; flex: none; }
.nu-sig b { width: 3px; border-radius: 1px; background: color-mix(in srgb, currentColor 25%, transparent); }
.nu-sig b.f { background: currentColor; }
.nu-sig b:nth-child(1) { height: 4px; } .nu-sig b:nth-child(2) { height: 7px; } .nu-sig b:nth-child(3) { height: 10px; } .nu-sig b:nth-child(4) { height: 14px; }
.nu-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.nu-name { font-size: 13px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nu-sub { font-size: 11px; opacity: .65; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nu-lock { font-size: 16px; opacity: .55; }
.nu-btn { font: inherit; font-size: 12px; color: inherit; cursor: pointer; border: 0; box-shadow: inset 0 0 0 1px color-mix(in srgb, currentColor 25%, transparent); background: transparent; border-radius: 8px; padding: 4px 10px; min-height: 28px; }
.nu-btn:hover { background: color-mix(in srgb, currentColor 12%, transparent); }
.nu-btn.primary { background: var(--sys-accent, #0071e3); box-shadow: none; color: var(--sys-accent-on, #fff); }
.nu-btn.danger { color: var(--mw-danger, #ff6b61); }
.nu-btn:focus-visible { box-shadow: 0 0 0 2px var(--nu-accent); }
.nu-btn:disabled { opacity: .5; cursor: progress; }
.nu-form { display: flex; flex-wrap: wrap; gap: 6px; padding: 8px 10px; border-radius: 10px; background: color-mix(in srgb, currentColor 6%, transparent); }
.nu-form input { flex: 1 1 140px; min-width: 0; font: inherit; font-size: 13px; color: inherit; padding: 6px 10px; border-radius: 8px; border: 0; outline: none; box-shadow: inset 0 0 0 1px color-mix(in srgb, currentColor 25%, transparent); background: color-mix(in srgb, currentColor 8%, transparent); outline: none; }
.nu-form input:focus { box-shadow: inset 0 0 0 2px var(--nu-accent); }
.nu-form .nu-msg { flex: 1 0 100%; font-size: 11px; color: var(--mw-danger, #ff6b61); }
.nu-empty { font-size: 12px; text-align: center; opacity: .7; padding: 14px 6px; }
.nu-foot { display: flex; gap: 6px; justify-content: flex-end; padding-top: 6px; }
@media (prefers-reduced-motion: reduce) { .nu-bar.on i { animation: none; transform: none; width: 100%; opacity: .5; } }
.nu-pulse { animation: nu-pulse 1.1s ease-in-out infinite; }
@keyframes nu-pulse { 50% { opacity: .35; } }
@media (prefers-reduced-motion: reduce) { .nu-pulse { animation: none; } }
`;
    document.head.appendChild(style);
  }

  function el(tag, props, ...children) {
    const node = document.createElement(tag);
    if (props) for (const [k, v] of Object.entries(props)) {
      if (k === "class") node.className = v;
      else if (k === "text") node.textContent = v;
      else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v);
    }
    node.append(...children.filter(Boolean));
    return node;
  }
  const icon = name => el("span", { class: "material-symbols-outlined nu-lock", "aria-hidden": "true", text: name });

  // The networks to show: no empty names, no Windows BSSID leftovers (two hex digits), one row per name,
  // the joined one first, then the strongest.
  function cleanNetworks(list) {
    const seen = new Map();
    for (const net of list || []) {
      const ssid = net && typeof net.ssid === "string" ? net.ssid : "";
      if (!ssid.trim() || /^[0-9a-fA-F]{2}$/.test(ssid)) continue;
      const before = seen.get(ssid);
      if (!before || (net.connected && !before.connected) || (!!net.connected === !!before.connected && (net.signal || 0) > (before.signal || 0))) seen.set(ssid, net);
    }
    return [...seen.values()].sort((a, b) => (b.connected ? 1 : 0) - (a.connected ? 1 : 0) || (b.signal || 0) - (a.signal || 0));
  }

  function signalBars(signal) {
    const level = signal >= 75 ? 4 : signal >= 50 ? 3 : signal >= 25 ? 2 : 1;
    const wrap = el("span", { class: "nu-sig", "aria-hidden": "true" });
    for (let i = 1; i <= 4; i++) wrap.appendChild(el("b", { class: i <= level ? "f" : "" }));
    return wrap;
  }

  // ---- the component -----------------------------------------------------------------------------
  function mount(root, options = {}) {
    ensureStyle();
    const onChange = typeof options.onChange === "function" ? options.onChange : null;
    let selected = 0;          // index in `rows`
    let rows = [];
    let form = null;           // { ssid, open: bool, hidden: bool, message }
    let pending = "";          // a name we sent a connect for and have no answer to yet
    let lastError = null;
    let forgetArmed = "";
    let tick = null;
    let savedNames = [];       // names of the remembered networks (read from the kernel; empty where unsupported)
    let notified = null;

    const bar = el("div", { class: "nu-bar", "aria-hidden": "true" }, el("i"));
    const status = el("div", { class: "nu-status", role: "status", "aria-live": "polite" });
    const list = el("ul", { class: "nu-list", role: "listbox", tabindex: "0", "aria-label": hyadeOSI18n.t("net.list", "Wi-Fi networks") });
    const empty = el("div", { class: "nu-empty", role: "note" });
    const formHost = el("div");
    const rescan = el("button", { type: "button", class: "nu-btn", text: hyadeOSI18n.t("net.rescan", "Search again"), onclick: () => doScan(true) });
    const other = el("button", { type: "button", class: "nu-btn", text: hyadeOSI18n.t("net.other", "Other network…"), onclick: () => openForm({ hidden: true }) });
    const foot = el("div", { class: "nu-foot" }, other, rescan);
    const box = el("div", { class: "nu" }, bar, status, list, empty, formHost, foot);
    root.replaceChildren(box);

    const busy = () => !!(snapshot && snapshot.op !== "idle") || !!pending;

    async function run(fn) {
      lastError = null; forgetArmed = "";
      try { return await fn(); } catch (error) { lastError = error; return null; } finally { pending = ""; render(); loadSaved(); }
    }
    function doScan(force) { return run(() => call("scan", { force })); }
    async function doConnect(ssid, password) {
      pending = ssid; form = form && form.hidden ? form : null; render();
      const result = await run(() => call("connect", { ssid, password: password || "" }));
      if (result) { form = null; render(); return; }
      if (lastError && (lastError.needsPassword || lastError.code === "NEEDS_PASSWORD" || lastError.code === "BAD_PASSWORD")) {
        form = { ssid, hidden: !!(form && form.hidden), message: errorText(lastError) };
        lastError = null; render(); focusForm();
      }
    }
    const doForget = ssid => run(() => call("forget", { ssid }));

    function openForm(next) { form = { ssid: "", hidden: false, message: "", ...next }; render(); focusForm(); }
    function focusForm() { const input = formHost.querySelector("input"); if (input) input.focus(); }

    function activate(net) {
      if (busy()) return;
      if (net.connected) return;
      const known = savedNames.includes(net.ssid);
      if (net.secured && !known) { openForm({ ssid: net.ssid }); return; }
      form = null; doConnect(net.ssid, "");
    }

    function renderForm() {
      if (!form) { formHost.replaceChildren(); return; }
      const ssidInput = form.hidden ? el("input", { type: "text", maxlength: "32", autocomplete: "off", placeholder: hyadeOSI18n.t("net.form.name", "Network name"), "aria-label": hyadeOSI18n.t("net.form.name", "Network name"), value: form.ssid }) : null;
      const pwd = el("input", { type: "password", autocomplete: "off", maxlength: "128", placeholder: hyadeOSI18n.t("net.form.password", "Password for {name}", { name: form.ssid || hyadeOSI18n.t("net.form.the-network", "the network") }), "aria-label": hyadeOSI18n.t("net.form.password", "Password for {name}", { name: form.ssid || hyadeOSI18n.t("net.form.the-network", "the network") }) });
      const submit = () => {
        const ssid = ssidInput ? ssidInput.value : form.ssid;
        if (!ssid) { if (ssidInput) ssidInput.focus(); return; }
        form.ssid = ssid;
        doConnect(ssid, pwd.value);
      };
      const keys = e => { if (e.key === "Enter") { e.preventDefault(); submit(); } else if (e.key === "Escape") { e.stopPropagation(); form = null; render(); list.focus(); } };
      [ssidInput, pwd].forEach(input => input && input.addEventListener("keydown", keys));
      const join = el("button", { type: "button", class: "nu-btn primary", text: hyadeOSI18n.t("net.join", "Connect"), onclick: submit });
      if (busy()) join.disabled = true;
      const cancel = el("button", { type: "button", class: "nu-btn", text: hyadeOSI18n.t("net.cancel", "Cancel"), onclick: () => { form = null; render(); } });
      formHost.replaceChildren(el("div", { class: "nu-form" }, ssidInput, pwd, join, cancel, form.message ? el("div", { class: "nu-msg", role: "alert", text: form.message }) : null));
    }

    function render() {
      const s = snapshot;
      const working = busy();
      bar.classList.toggle("on", working);
      // status line
      let text = "", isError = false;
      if (!s) text = hyadeOSI18n.t("net.status.reading-state", "Reading the Wi-Fi state…");
      else if (pending && s.op === "idle") text = hyadeOSI18n.t("net.status.connecting", "Connecting to {name}…", { name: pending });
      else if (lastError) { text = errorText(lastError); isError = true; }
      else if (s.error && s.op === "idle" && !s.connected) { text = errorText({ code: (s.error.code || "FAILED") }); isError = true; }
      else {
        const seconds = working && local.since ? Math.max(0, Math.floor((Date.now() - local.since) / 1000)) : 0;
        text = statusLine(s, working && seconds >= 2 ? " (" + hyadeOSI18n.t("net.seconds", "{n} s", { n: seconds }) + ")" : "");
      }
      status.textContent = text;
      status.classList.toggle("err", isError);
      if (tick) { clearInterval(tick); tick = null; }
      if (working) tick = setInterval(render, 1000);

      // the list
      const usable = !!(s && s.available && s.radio);
      const nets = usable ? cleanNetworks(s.networks) : [];
      const saved = savedNames;
      rows = nets;
      if (selected >= rows.length) selected = Math.max(0, rows.length - 1);
      list.replaceChildren();
      nets.forEach((net, index) => {
        const joined = !!net.connected;
        const isSaved = saved.includes(net.ssid);
        const lock = busy() || (pending && pending === net.ssid);
        const row = el("li", { class: "nu-row" + (joined ? " joined" : ""), role: "option", id: "nu-opt-" + index, "aria-selected": index === selected ? "true" : "false", "aria-disabled": lock ? "true" : "false" });
        const sub = joined ? hyadeOSI18n.t("net.connected", "Connected") + (s.ip ? " · " + s.ip : "") : (isSaved ? hyadeOSI18n.t("net.saved", "Saved") : (net.secured ? hyadeOSI18n.t("net.secured", "Protected") : hyadeOSI18n.t("net.open", "Open")));
        row.append(signalBars(net.signal || 0), el("span", { class: "nu-text" }, el("span", { class: "nu-name", text: net.ssid }), el("span", { class: "nu-sub", text: sub })));
        if (net.secured) row.appendChild(icon("lock"));
        if (isSaved) {
          const armed = forgetArmed === net.ssid;
          const forget = el("button", {
            type: "button", class: "nu-btn danger", text: armed ? hyadeOSI18n.t("net.forget-sure", "Forget?") : hyadeOSI18n.t("net.forget", "Forget"),
            "aria-label": hyadeOSI18n.t("net.forget-aria", "Forget {name}", { name: net.ssid }),
            onclick: e => { e.stopPropagation(); if (busy()) return; if (!armed) { forgetArmed = net.ssid; render(); return; } doForget(net.ssid); },
          });
          if (lock) forget.disabled = true;
          row.appendChild(forget);
        }
        row.addEventListener("click", () => { selected = index; activate(net); });
        list.appendChild(row);
      });
      if (rows.length) list.setAttribute("aria-activedescendant", "nu-opt-" + selected); else list.removeAttribute("aria-activedescendant");

      // empty states, each with its own words
      let note = "";
      if (s && !nets.length) {
        if (!s.available) note = hyadeOSI18n.t("net.empty.unavailable", "This computer has no Wi-Fi adapter, or it is not set up.");
        else if (!s.radio) note = hyadeOSI18n.t("net.empty.off", "Wi-Fi is turned off.");
        else if (s.op === "scanning") note = "";
        else if (s.error && s.error.op === "scan") note = hyadeOSI18n.t("net.empty.scan-failed", "The search failed. Use “Search again”.");
        else if (s.scannedAt) note = hyadeOSI18n.t("net.empty.none", "No networks found nearby.");
      }
      empty.textContent = note;
      empty.hidden = !note;
      foot.hidden = !(s && s.available && s.radio);
      rescan.disabled = working;
      renderForm();
      if (onChange && s && s !== notified) { notified = s; onChange(s); }
    }
    function loadSaved() {
      call("saved").then(data => {
        if (data && Array.isArray(data.saved) && data.saved.join("\n") !== savedNames.join("\n")) { savedNames = data.saved; render(); }
      }, () => {});
    }

    list.addEventListener("keydown", e => {
      if (!rows.length) return;
      const move = delta => { selected = (selected + delta + rows.length) % rows.length; render(); e.preventDefault(); };
      if (e.key === "ArrowDown") move(1);
      else if (e.key === "ArrowUp") move(-1);
      else if (e.key === "Home") { selected = 0; render(); e.preventDefault(); }
      else if (e.key === "End") { selected = rows.length - 1; render(); e.preventDefault(); }
      else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); activate(rows[selected]); }
      else if (e.key === "Escape" && form) { form = null; render(); }
    });

    const stop = subscribe(() => render());
    // Remembered networks are read once (names only); the manager keeps them until a connect or a forget.
    loadSaved();
    render();

    return {
      scan: force => (snapshot && (!snapshot.available || !snapshot.radio) ? Promise.resolve() : doScan(!!force)),
      destroy() { stop(); if (tick) clearInterval(tick); root.replaceChildren(); },
    };
  }

  window.hyadeOSNetwork = {
    mount,
    watch: fn => subscribe(fn),
    // For tests and for pages that want to turn the radio on or off.
    power: on => call("power", { on: !!on }),
    errorText, cleanNetworks, statusLine,
  };
})();
