// hyadeOS translations for system apps. See TRANSLATING.md.
//
// Load it at the top of <head>, after the server-made language data:
//   <script src="/desktop/assets/i18n-data.js"></script>
//   <script src="/desktop/assets/i18n.js"></script>
// Then the translations are ready before any other script runs.
//
// English stays written in the pages and is the fallback; other languages live in
// /desktop/assets/locales/<lang>.json as { "key": "translation" }, and are listed in
// /desktop/assets/locales/languages.json ({ "<lang>": "Native name" }).
//  - HTML: data-i18n="key" (text), data-i18n-placeholder / -title / -aria-label (attributes).
//    Elements added later (innerHTML, templates) are translated automatically.
//  - Scripts: hyadeOSI18n.t("key", "English text") or, with values,
//    hyadeOSI18n.t("key", "Hello {name}", { name }).
//  - Kernel answers: hyadeOSI18n.kernel(data, "English fallback") translates the `code` of an error.
//  - Dates and numbers: pass hyadeOSI18n.locale to toLocaleString / Intl.
// The language is Settings › General › Language (default English; "auto" follows the computer).
// Accessibility (Settings → Accessibility). This file loads first on every hyadeOS page (the desktop,
// every app, Settings, setup), so the choices apply everywhere before anything is drawn, and change
// live in every open window when they are changed (the "storage" event).
// Saved in localStorage "hyadeosA11y": { reduceMotion, reduceTransparency }.
// Reduce motion starts ON by itself on a computer that draws without a graphics card (no GPU: the
// processor draws every frame, and animations are what make windows crawl). It only applies until
// the person chooses: once reduceMotion is saved (on or off) their choice always wins.
(function () {
  const KEY = "hyadeosA11y";
  const isShell = window.top === window;
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch (e) { return {}; } };
  // Software drawing: the renderer is a CPU one, or the page cannot get any graphics context at all.
  const SOFTWARE = /llvmpipe|swiftshader|softpipe|software|basic render/i;
  const isSoftwareRenderer = name => !name || SOFTWARE.test(String(name));
  const GPU_KEY = "hyadeosGpu"; // "soft" | "hw", asked once per browser and remembered
  function softwareDrawing() {
    let known = null;
    try { known = localStorage.getItem(GPU_KEY); } catch (e) {}
    if (known === "soft" || known === "hw") return known === "soft";
    let renderer = "";
    try {
      const gl = document.createElement("canvas").getContext("webgl") || document.createElement("canvas").getContext("experimental-webgl");
      if (gl) {
        const info = gl.getExtension("WEBGL_debug_renderer_info");
        renderer = String((info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) || "");
        const lose = gl.getExtension("WEBGL_lose_context"); if (lose) lose.loseContext();
      }
    } catch (e) {}
    const soft = isSoftwareRenderer(renderer);
    try { localStorage.setItem(GPU_KEY, soft ? "soft" : "hw"); } catch (e) {}
    return soft;
  }
  // What is really in force: the person's saved choice, or (only for Reduce motion) the automatic one.
  function effective() {
    const saved = read();
    if (typeof saved.reduceMotion === "boolean") return saved;
    let auto = false;
    try { auto = softwareDrawing(); } catch (e) {}
    return Object.assign({}, saved, { reduceMotion: auto, reduceMotionAuto: auto });
  }
  const CSS = `
    html.a11y-motion *, html.a11y-motion *::before, html.a11y-motion *::after {
      animation-duration: .001ms !important; animation-delay: 0s !important; animation-iteration-count: 1 !important;
      transition-duration: .001ms !important; transition-delay: 0s !important; scroll-behavior: auto !important; }
    html.a11y-solid *, html.a11y-solid *::before, html.a11y-solid *::after { -webkit-backdrop-filter: none !important; backdrop-filter: none !important; }
    /* Outranks the desktop's own glass rules (one of them uses an #id), hence the repeated class. */
    html.a11y-solid.a11y-solid.a11y-solid.a11y-solid body :is(.popup, .dropdown, .status-bar-bg, .toast, .nc-card, .cal-card, .mw-panel, .spotlight-box-wrapper) { background-color: var(--mw-glass-solid, rgba(20, 24, 32, 0.97)) !important; }
    /* The browser's own menus are dark in both themes. */
    html.a11y-solid.a11y-solid.a11y-solid.a11y-solid body :is(.browser-menu, .bsb-popover) { background-color: rgba(20, 24, 32, 0.97) !important; }
    html.a11y-solid #popup2 { background: var(--bs-solid, #17191e) !important; }
  `;
  let style = null;
  function apply() {
    const s = effective(), root = document.documentElement;
    if (!style) { style = document.createElement("style"); style.id = "hyadeos-a11y"; style.textContent = CSS; (document.head || root).appendChild(style); }
    root.classList.toggle("a11y-motion", !!s.reduceMotion);
    root.classList.toggle("a11y-solid", !!s.reduceTransparency);
    pauseMovingWallpapers(!!s.reduceMotion);
  }
  // Reduce motion also tells the page's own scripts (window effects, credits, animations started from
  // code) that motion is reduced: they all ask matchMedia("(prefers-reduced-motion: reduce)").
  const realMatchMedia = window.matchMedia.bind(window);
  window.matchMedia = query => {
    const result = realMatchMedia(query);
    if (!/prefers-reduced-motion:\s*reduce/.test(query) || !effective().reduceMotion) return result;
    const noop = () => {};
    return { matches: true, media: result.media, onchange: null, addListener: noop, removeListener: noop,
      addEventListener: noop, removeEventListener: noop, dispatchEvent: () => false };
  };
  // Live wallpapers (videos) stop moving while Reduce motion is on.
  function pauseMovingWallpapers(paused) {
    if (!isShell || !document.body) return;
    document.querySelectorAll("#desktop-wallpaper video, .wallpaper video, video.live-wallpaper").forEach(v => {
      if (paused && !v.paused) { v.dataset.a11yPaused = "1"; v.pause(); }
      else if (!paused && v.dataset.a11yPaused) { delete v.dataset.a11yPaused; v.play().catch(() => {}); }
    });
  }
  try { apply(); } catch (e) {}
  document.addEventListener("DOMContentLoaded", () => { try { apply(); } catch (e) {} });
  window.addEventListener("storage", event => { if (event.key === KEY) try { apply(); } catch (e) {} });
  window.hyadeOSA11y = { read, effective, apply, isSoftwareRenderer, KEY };
})();

(function () {
  const ATTRIBUTES = [["placeholder", "placeholder"], ["title", "title"], ["aria-label", "aria-label"]];
  let languages = { en: "English" };
  let dictionary = {};
  let language = "en";

  // English unless the user picked a language; "auto" (opt-in) follows the computer.
  function resolve(preference) {
    if (preference !== "auto") return Object.hasOwn(languages, preference) ? preference : "en";
    const fromSystem = String(navigator.language || "en").toLowerCase();
    if (Object.hasOwn(languages, fromSystem)) return fromSystem;
    const base = fromSystem.split("-")[0];
    return Object.hasOwn(languages, base) ? base : "en";
  }

  function t(key, fallback, params) {
    let text = dictionary[key] !== undefined ? dictionary[key] : (fallback !== undefined ? fallback : key);
    if (params) text = String(text).replace(/\{(\w+)\}/g, (match, name) => (params[name] !== undefined ? params[name] : match));
    return text;
  }

  // The words for an answer of the kernel: { code, params } is translated as "kernel.<code>"; an answer
  // without a code (an older kernel, a page that is not JSON) shows its own text or the fallback.
  function kernel(data, fallback) {
    const text = (data && data.error) || fallback;
    return data && typeof data.code === "string" ? t("kernel." + data.code, text, data.params) : text;
  }

  // Icon fonts write their icons as words ("skip_next"), which screen readers would read aloud. An icon is
  // hidden from them, unless it is a control itself or the only name its button has.
  const ICONS = ".material-symbols-outlined, .ms";
  const CONTROL = "button, a, [onclick], [role], [aria-label], [data-i18n-aria-label], [tabindex]";
  function hideIcon(icon) {
    if (icon.hasAttribute("aria-hidden") || icon.matches(CONTROL)) return;
    const control = icon.parentElement && icon.parentElement.closest("button, a, [role='button'], [onclick]");
    if (control && !control.matches("[title], [aria-label], [data-i18n-title], [data-i18n-aria-label]") && control.textContent.trim() === icon.textContent.trim()) return;
    icon.setAttribute("aria-hidden", "true");
  }

  function translateElement(element) {
    if (element.dataset.i18n !== undefined) {
      if (element.dataset.i18nSource === undefined) element.dataset.i18nSource = element.textContent;
      const text = t(element.dataset.i18n, element.dataset.i18nSource);
      if (element.textContent !== text) element.textContent = text;
    }
    for (const [name, property] of ATTRIBUTES) {
      const key = element.getAttribute(`data-i18n-${name}`);
      if (key === null) continue;
      const sourceAttribute = `data-i18n-source-${name}`;
      if (!element.hasAttribute(sourceAttribute)) element.setAttribute(sourceAttribute, element.getAttribute(property) || "");
      const text = t(key, element.getAttribute(sourceAttribute));
      if (element.getAttribute(property) !== text) element.setAttribute(property, text);
    }
  }

  const SELECTOR = ["[data-i18n]", ...ATTRIBUTES.map(([name]) => `[data-i18n-${name}]`)].join(",");
  function apply(root = document) {
    if (root.nodeType === 1 && root.matches(SELECTOR)) translateElement(root);
    root.querySelectorAll(SELECTOR).forEach(translateElement);
    if (root.nodeType === 1 && root.matches(ICONS)) hideIcon(root);
    root.querySelectorAll(ICONS).forEach(hideIcon);
  }

  function useData(data) {
    languages = { en: "English", ...(data.languages || {}) };
    language = Object.hasOwn(languages, data.language) ? data.language : "en";
    dictionary = language === "en" ? {} : (data.dictionary || {});
    document.documentElement.lang = language;
  }

  // Normally the data is already on the page (i18n-data.js); otherwise fetch it.
  async function fetchData() {
    const data = { preference: "en" };
    try { data.languages = await (await fetch("/desktop/assets/locales/languages.json")).json(); } catch (e) {}
    try { data.preference = (await (await fetch("/get-settings")).json()).language || "en"; } catch (e) {}
    languages = { en: "English", ...(data.languages || {}) };
    data.language = resolve(data.preference);
    if (data.language !== "en") {
      try { data.dictionary = await (await fetch(`/desktop/assets/locales/${data.language}.json`)).json(); } catch (e) {}
    }
    useData(data);
  }

  function start() {
    apply(document);
    // Translate whatever the page adds later.
    new MutationObserver(mutations => {
      for (const mutation of mutations) {
        for (const node of mutation.addedNodes) if (node.nodeType === 1) apply(node);
      }
    }).observe(document.documentElement, { childList: true, subtree: true });
  }

  const preloaded = window.__hyadeOSI18nData;
  if (preloaded) useData(preloaded);
  const ready = (preloaded ? Promise.resolve() : fetchData()).then(() => {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
    else start();
    return language;
  });

  window.hyadeOSI18n = Object.freeze({
    ready,
    t,
    kernel,
    apply,
    get languages() { return { ...languages }; },
    get language() { return language; },
    // For toLocaleString / Intl: the chosen language; undefined in English, so dates and
    // numbers keep the computer's own format as before.
    get locale() { return language === "en" ? undefined : language; }
  });
})();
