// Holiday surprises: on a holiday a small, flat shower of shapes falls over the screen once, with a
// greeting. The same file runs on the hyadeOS desktop and on the website (hyadeoss.github.io).
//
//   holidayFor(date)          the holiday of that day, or null
//   play(holiday, options)    the shower; options.reduced = true draws nothing (the greeting still shows)
//   HOLIDAYS                  the list (id, how the date is found, names and greetings in en/it, shape, colours)
//
// The dates are the Italian calendar plus a few international days. Easter moves, so Carnival (Shrove
// Tuesday), Easter and Easter Monday are worked out from it; Mother's Day is the second Sunday of May.
// Everything is drawn with plain filled shapes: no glow, no gradients, no images.
(function (root) {
  "use strict";

  // Easter Sunday (Gregorian calendar), the "anonymous Gregorian" algorithm.
  function easter(year) {
    const a = year % 19, b = Math.floor(year / 100), c = year % 100;
    const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
    return { month, day };
  }
  // month/day of Easter + offset days
  function fromEaster(year, offset) {
    const e = easter(year), d = new Date(Date.UTC(year, e.month - 1, e.day + offset));
    return { month: d.getUTCMonth() + 1, day: d.getUTCDate() };
  }
  // the n-th (1-based) given weekday (0 = Sunday) of a month
  function nthWeekday(year, month, weekday, n) {
    const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
    return { month, day: 1 + ((weekday - first + 7) % 7) + (n - 1) * 7 };
  }

  const HOLIDAYS = [
    { id: "new-year", fixed: [1, 1], shape: "fireworks", colors: ["#ffd60a", "#ff5d73", "#00d4ff", "#f4f1fb"],
      en: { name: "New Year", hi: "Happy New Year!" }, it: { name: "Capodanno", hi: "Buon anno!" } },
    { id: "epiphany", fixed: [1, 6], shape: "stars", colors: ["#ffd60a", "#ffe680", "#f4f1fb"],
      en: { name: "Epiphany", hi: "Happy Epiphany!" }, it: { name: "Epifania", hi: "Buona Epifania!" } },
    { id: "carnival", easter: -47, shape: "confetti", colors: ["#ff5d73", "#ffd60a", "#00d4ff", "#7ee081", "#b388ff"],
      en: { name: "Carnival", hi: "Happy Carnival!" }, it: { name: "Martedì grasso", hi: "Buon Carnevale!" } },
    { id: "valentine", fixed: [2, 14], shape: "hearts", colors: ["#ff5d73", "#ff8fa3", "#ffc2d1"],
      en: { name: "Valentine's Day", hi: "Happy Valentine's Day!" }, it: { name: "San Valentino", hi: "Buon San Valentino!" } },
    { id: "womens-day", fixed: [3, 8], shape: "dots", colors: ["#ffd60a", "#ffe680", "#7ee081"],
      en: { name: "International Women's Day", hi: "Happy Women's Day!" }, it: { name: "Festa della donna", hi: "Buona Festa della donna!" } },
    { id: "pi-day", fixed: [3, 14], shape: "pi", colors: ["#00d4ff", "#f4f1fb", "#b388ff"],
      en: { name: "Pi Day", hi: "Happy Pi Day! 3.14159…" }, it: { name: "Giorno del Pi greco", hi: "Buon Pi Day! 3,14159…" } },
    { id: "fathers-day", fixed: [3, 19], shape: "confetti", colors: ["#4da3ff", "#00d4ff", "#f4f1fb"],
      en: { name: "Father's Day (Italy)", hi: "Happy Father's Day!" }, it: { name: "Festa del papà", hi: "Auguri a tutti i papà!" } },
    { id: "easter", easter: 0, shape: "eggs", colors: ["#ffd60a", "#ff8fa3", "#7ee081", "#4da3ff", "#b388ff"],
      en: { name: "Easter", hi: "Happy Easter!" }, it: { name: "Pasqua", hi: "Buona Pasqua!" } },
    { id: "easter-monday", easter: 1, shape: "eggs", colors: ["#ffd60a", "#ff8fa3", "#7ee081", "#4da3ff", "#b388ff"],
      en: { name: "Easter Monday", hi: "Happy Easter Monday!" }, it: { name: "Pasquetta", hi: "Buona Pasquetta!" } },
    { id: "liberation", fixed: [4, 25], shape: "confetti", colors: ["#2fb36b", "#f4f1fb", "#e5484d"],
      en: { name: "Liberation Day (Italy)", hi: "Happy Liberation Day!" }, it: { name: "Festa della Liberazione", hi: "Buona Festa della Liberazione!" } },
    { id: "labour-day", fixed: [5, 1], shape: "confetti", colors: ["#e5484d", "#f4f1fb", "#ffd60a"],
      en: { name: "Labour Day", hi: "Happy Labour Day!" }, it: { name: "Festa dei lavoratori", hi: "Buon Primo Maggio!" } },
    { id: "may-4th", fixed: [5, 4], shape: "stars", colors: ["#f4f1fb", "#00d4ff", "#ffd60a"],
      en: { name: "May the 4th", hi: "May the 4th be with you." }, it: { name: "4 maggio", hi: "Che la Forza sia con te." } },
    { id: "mothers-day", nth: [5, 0, 2], shape: "hearts", colors: ["#ff8fa3", "#ffc2d1", "#ffd60a", "#7ee081"],
      en: { name: "Mother's Day (Italy)", hi: "Happy Mother's Day!" }, it: { name: "Festa della mamma", hi: "Auguri a tutte le mamme!" } },
    { id: "republic", fixed: [6, 2], shape: "confetti", colors: ["#2fb36b", "#f4f1fb", "#e5484d"],
      en: { name: "Republic Day (Italy)", hi: "Happy Republic Day!" }, it: { name: "Festa della Repubblica", hi: "Viva la Repubblica!" } },
    { id: "ferragosto", fixed: [8, 15], shape: "dots", colors: ["#ffd60a", "#ffb800", "#ff8a3d"],
      en: { name: "Ferragosto", hi: "Happy Ferragosto!" }, it: { name: "Ferragosto", hi: "Buon Ferragosto!" } },
    { id: "halloween", fixed: [10, 31], shape: "pumpkins", colors: ["#ff8a3d", "#ff6a00", "#b388ff"],
      en: { name: "Halloween", hi: "Happy Halloween!" }, it: { name: "Halloween", hi: "Dolcetto o scherzetto?" } },
    { id: "all-saints", fixed: [11, 1], shape: "leaves", colors: ["#d9822b", "#b5651d", "#e8b04a"],
      en: { name: "All Saints' Day", hi: "Happy All Saints' Day." }, it: { name: "Ognissanti", hi: "Buon Ognissanti." } },
    { id: "immaculate", fixed: [12, 8], shape: "stars", colors: ["#4da3ff", "#8ec5ff", "#f4f1fb"],
      en: { name: "Immaculate Conception", hi: "Happy holiday!" }, it: { name: "Immacolata", hi: "Buona Immacolata!" } },
    { id: "christmas-eve", fixed: [12, 24], shape: "snow", colors: ["#f4f1fb", "#c9e4ff", "#ffffff"],
      en: { name: "Christmas Eve", hi: "Merry Christmas Eve!" }, it: { name: "Vigilia di Natale", hi: "Buona Vigilia!" } },
    { id: "christmas", fixed: [12, 25], shape: "snow", colors: ["#f4f1fb", "#c9e4ff", "#ffffff", "#e5484d", "#2fb36b"],
      en: { name: "Christmas", hi: "Merry Christmas!" }, it: { name: "Natale", hi: "Buon Natale!" } },
    { id: "boxing-day", fixed: [12, 26], shape: "snow", colors: ["#f4f1fb", "#c9e4ff", "#2fb36b"],
      en: { name: "St Stephen's Day", hi: "Happy St Stephen's Day!" }, it: { name: "Santo Stefano", hi: "Buon Santo Stefano!" } },
    { id: "new-years-eve", fixed: [12, 31], shape: "fireworks", colors: ["#ffd60a", "#ff5d73", "#00d4ff", "#f4f1fb"],
      en: { name: "New Year's Eve", hi: "Happy New Year's Eve!" }, it: { name: "San Silvestro", hi: "Buon San Silvestro!" } }
  ];

  function dateOf(h, year) {
    if (h.fixed) return { month: h.fixed[0], day: h.fixed[1] };
    if (h.easter != null) return fromEaster(year, h.easter);
    if (h.nth) return nthWeekday(year, h.nth[0], h.nth[1], h.nth[2]);
    return null;
  }
  function holidayFor(date) {
    const d = date || new Date(), year = d.getFullYear(), month = d.getMonth() + 1, day = d.getDate();
    for (const h of HOLIDAYS) { const x = dateOf(h, year); if (x && x.month === month && x.day === day) return h; }
    return null;
  }
  function byId(id) { return HOLIDAYS.find(h => h.id === id) || null; }
  // the language of the greeting: "it" for Italian, English for everything else
  function textFor(h, lang) { return (h[String(lang || "en").slice(0, 2) === "it" ? "it" : "en"]); }

  // ---- the shower ----
  const TAU = Math.PI * 2;
  function drawShape(ctx, shape, p) {
    ctx.fillStyle = p.color;
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
    const s = p.size;
    switch (shape) {
      case "snow": case "dots":
        ctx.beginPath(); ctx.arc(0, 0, s * 0.5, 0, TAU); ctx.fill(); break;
      case "hearts":
        ctx.beginPath(); ctx.moveTo(0, s * 0.45);
        ctx.bezierCurveTo(-s * 0.9, -s * 0.1, -s * 0.5, -s * 0.8, 0, -s * 0.3);
        ctx.bezierCurveTo(s * 0.5, -s * 0.8, s * 0.9, -s * 0.1, 0, s * 0.45); ctx.fill(); break;
      case "stars": case "fireworks": {
        ctx.beginPath();
        for (let i = 0; i < 10; i++) { const r = i % 2 ? s * 0.22 : s * 0.55, a = (i * Math.PI) / 5 - Math.PI / 2; ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
        ctx.closePath(); ctx.fill(); break;
      }
      case "eggs":
        ctx.beginPath(); ctx.ellipse(0, 0, s * 0.36, s * 0.5, 0, 0, TAU); ctx.fill();
        ctx.fillStyle = "rgba(255,255,255,.7)"; ctx.fillRect(-s * 0.36, -s * 0.06, s * 0.72, s * 0.12); break;
      case "leaves":
        ctx.beginPath(); ctx.ellipse(0, 0, s * 0.5, s * 0.25, 0, 0, TAU); ctx.fill(); break;
      case "pumpkins":
        ctx.beginPath(); ctx.ellipse(0, 0, s * 0.5, s * 0.42, 0, 0, TAU); ctx.fill();
        ctx.fillStyle = "#2fb36b"; ctx.fillRect(-s * 0.06, -s * 0.62, s * 0.12, s * 0.22); break;
      case "pi":
        ctx.font = "700 " + Math.round(s) + "px 'Bricolage Grotesque', system-ui, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText("π", 0, 0); break;
      default: // confetti
        ctx.fillRect(-s * 0.5, -s * 0.2, s, s * 0.4);
    }
    ctx.restore();
  }

  // Returns a function that stops the shower early. Nothing is drawn when options.reduced is true.
  function play(holiday, options) {
    const o = options || {};
    if (o.reduced || !holiday || typeof document === "undefined") return function () {};
    const small = Math.min(innerWidth, innerHeight) < 600;
    const count = o.count || (small ? 50 : 110), duration = o.duration || 7000;
    const dpr = Math.min(2, devicePixelRatio || 1);
    const canvas = document.createElement("canvas");
    canvas.setAttribute("aria-hidden", "true"); canvas.setAttribute("data-holiday", "");
    canvas.style.cssText = "position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:2147483000";
    canvas.width = Math.round(innerWidth * dpr); canvas.height = Math.round(innerHeight * dpr);
    document.body.appendChild(canvas);
    const ctx = canvas.getContext("2d"); ctx.scale(dpr, dpr);
    const colors = holiday.colors, shape = holiday.shape, burstShape = shape === "fireworks";
    const rnd = (a, b) => a + Math.random() * (b - a), pick = arr => arr[Math.floor(Math.random() * arr.length)];
    const parts = [];
    function fall() {
      parts.push({ x: rnd(0, innerWidth), y: rnd(-innerHeight * 0.6, -10), vx: rnd(-30, 30), vy: rnd(70, 190), rot: rnd(0, TAU), vr: rnd(-3, 3),
        size: shape === "snow" ? rnd(5, 11) : shape === "pi" ? rnd(18, 34) : rnd(12, 24), color: pick(colors), sway: rnd(0, TAU), life: 1 });
    }
    function burst(x, y) {
      const n = small ? 14 : 26, c = pick(colors);
      for (let i = 0; i < n; i++) { const a = (i / n) * TAU, v = rnd(110, 260);
        parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, rot: rnd(0, TAU), vr: rnd(-4, 4), size: rnd(8, 15), color: c, sway: 0, life: 1, grav: 160 }); }
    }
    if (burstShape) { for (let i = 0; i < 5; i++) setTimeout(() => burst(rnd(innerWidth * 0.15, innerWidth * 0.85), rnd(innerHeight * 0.12, innerHeight * 0.5)), i * 650); }
    else for (let i = 0; i < count; i++) fall();

    let last = performance.now(), start = last, raf = 0, done = false;
    function stop() { if (done) return; done = true; cancelAnimationFrame(raf); canvas.remove(); }
    function frame(now) {
      if (done) return;
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      const t = now - start;
      ctx.clearRect(0, 0, innerWidth, innerHeight);
      let alive = 0;
      for (const p of parts) {
        p.sway += dt * 2; p.x += (p.vx + (p.grav == null ? Math.sin(p.sway) * 22 : 0)) * dt; p.y += p.vy * dt; if (p.grav) p.vy += p.grav * dt; p.rot += p.vr * dt;
        if (p.grav) p.life -= dt * 0.7;
        if (t > duration * 0.75 && !p.grav) p.life -= dt * 2;
        if (p.life <= 0 || p.y > innerHeight + 40) continue;
        alive++;
        ctx.globalAlpha = Math.max(0, Math.min(1, p.life));
        drawShape(ctx, shape, p);
      }
      ctx.globalAlpha = 1;
      if (t > duration || (!alive && t > 1200)) return stop();
      raf = requestAnimationFrame(frame);
    }
    raf = requestAnimationFrame(frame);
    return stop;
  }

  const api = { HOLIDAYS, holidayFor, byId, textFor, play, easter, fromEaster, nthWeekday, dateOf };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.hyadeOSHolidays = api;
})(typeof window !== "undefined" ? window : globalThis);
