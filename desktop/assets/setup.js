// First-run setup screens. A page sets <body class="setup-page" data-step="N"> and an
// <h1 class="setup-title" data-words="English|Italiano|Română|中文">; this script does the rest:
// the word carried over from the previous screen warps into this screen's title, then the
// title keeps cycling through its languages like the greeting on the welcome screen.
//   MWSetup.go(url)            -> leaves the screen, handing the current word to the next one
//   MWSetup.flyToTitle(source) -> welcome screen only: moves a word into the title corner
(function () {
    const CARRY_KEY = "mwSetupCarry";
    const TOTAL_STEPS = 6;
    const CYCLE_MS = 2500;
    const LEAVE_MS = 700;
    let leaving = false;
    // Only a real request for less motion turns the flight off. The automatic one of a computer without a graphics
    // card (i18n.js sets it, and answers "reduce" to matchMedia) does not: the flight is one 2D canvas, cheap
    // enough there, and it stops by itself if the frames come too slowly (see fly).
    const a11y = window.hyadeOSA11y && hyadeOSA11y.effective();
    const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches && !(a11y && a11y.reduceMotionAuto);
    // A computer that draws without a graphics card (i18n.js noted it as "soft"; the welcome screen or a flight
    // measured it as "lite"): the same screens without blur or glass, with fewer stars (see "Light mode" in setup.css).
    const store = key => { try { return localStorage.getItem(key); } catch (e) { return null; } };
    const lite = reducedMotion || !!(a11y && a11y.reduceMotionAuto) || store("hyadeosGpu") === "soft" || store("hyadeosLite") === "1";
    if (lite) document.documentElement.classList.add("lite");

    const STAR_PATHS = [
        "M72.9748 4.25183C75.5281 -1.41728 83.4575 -1.41728 86.0108 4.25183L106.728 50.2512C107.428 51.806 108.645 53.061 110.165 53.796L154.899 75.4297C160.347 78.0649 160.347 85.9423 154.899 88.5774L110.165 110.211C108.645 110.946 107.428 112.201 106.728 113.757L86.0108 159.756C83.4575 165.425 75.5281 165.425 72.9748 159.756L52.2574 113.757C51.5571 112.201 50.3404 110.946 48.8206 110.211L4.08662 88.5774C-1.36221 85.9423 -1.36221 78.0649 4.08662 75.4297L48.8206 53.796C50.3404 53.061 51.5571 51.806 52.2574 50.2512L72.9748 4.25183Z",
        "M98.1534 300.321C100.782 294.908 108.382 294.908 111.01 300.321L131.75 343.038C132.494 344.569 133.744 345.788 135.283 346.477L178.735 365.97C184.431 368.526 184.431 376.736 178.735 379.292L135.283 398.785C133.744 399.474 132.494 400.692 131.75 402.224L111.01 444.94C108.382 450.354 100.782 450.354 98.1534 444.94L77.4139 402.224C76.67 400.692 75.4196 399.474 73.8812 398.785L30.4288 379.292C24.7327 376.736 24.7328 368.526 30.4288 365.97L73.8812 346.477C75.4196 345.788 76.67 344.569 77.4139 343.038L98.1534 300.321Z",
        "M269.613 33.8688C275.108 21.4695 292.44 21.4695 297.935 33.8688L343.608 136.923C345.105 140.3 347.723 143.035 351.005 144.648L450.201 193.399C461.889 199.144 461.889 216.055 450.201 221.799L351.005 270.55C347.723 272.163 345.105 274.898 343.608 278.275L297.935 381.329C292.44 393.729 275.108 393.729 269.613 381.329L223.94 278.275C222.443 274.898 219.825 272.163 216.543 270.55L117.347 221.799C105.659 216.055 105.659 199.144 117.347 193.399L216.543 144.648C219.825 143.035 222.443 140.3 223.94 136.923L269.613 33.8688Z"
    ];

    const svgStar = (path, viewBox = "0 0 459 449") => `<svg viewBox="${viewBox}" aria-hidden="true"><path d="${path}"/></svg>`;

    function addWord(title, text, state) {
        const word = document.createElement("span");
        word.className = `setup-word ${state}`;
        word.textContent = text;
        word.setAttribute("aria-hidden", "true");
        title.appendChild(word);
        const room = title.clientWidth;
        if (word.offsetWidth * 1.08 > room) {
            word.style.fontSize = `${parseFloat(getComputedStyle(word).fontSize) * room / (word.offsetWidth * 1.08)}px`;
        }
        return word;
    }

    function warp(title, text) {
        const current = title.querySelector(".setup-word.active");
        const next = addWord(title, text, "enter");
        void next.offsetWidth;
        if (current) {
            current.classList.replace("active", "leave");
            setTimeout(() => current.remove(), 800);
        }
        next.classList.replace("enter", "active");
    }

    function startTitle() {
        const title = document.querySelector(".setup-title");
        const words = title.dataset.words.split("|");
        const language = (window.hyadeOSI18n && hyadeOSI18n.language) || "en";
        let index = language === "it" ? 1 : 0;
        title.textContent = "";
        title.setAttribute("aria-label", words[index]);

        const carried = sessionStorage.getItem(CARRY_KEY);
        sessionStorage.removeItem(CARRY_KEY);
        if (carried && !reducedMotion) {
            addWord(title, carried, "active");
            setTimeout(() => warp(title, words[index]), LEAVE_MS);
        } else if (reducedMotion) {
            addWord(title, words[index], "active");
            return;
        } else {
            warp(title, words[index]);
        }
        setInterval(() => {
            index = (index + 1) % words.length;
            warp(title, words[index]);
        }, CYCLE_MS + 1000);
    }

    // Same seed on every page: the sky must not change between screens.
    function seededRandom(seed) {
        return () => {
            seed = (seed + 0x6D2B79F5) | 0;
            let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    // THE FLIGHT. The sky is a real 3D field of stars, the same on every screen. Each step is a place in it:
    // going on flies the camera forward to the next one (and "Back" flies back), the stars streaming past.
    // The page that is left runs the first half of the trip, accelerating; the page that opens runs the second
    // half, slowing down, so the two pages are one movement.
    const STEP_OF = { welcome: 0, license: 1, password: 2, preferences: 3, updates: 4, highlights: 5, lastpart: 6 };
    const FLIGHT_KEY = "mwFlight";
    const HALF = 0.5; // each page covers half a step of the trip
    const camAt = step => ({ z: step, x: Math.sin(step * 1.7) * 0.38, y: Math.cos(step * 1.3) * 0.26 });
    const sky = { canvas: null, ctx: null, stars: [], w: 0, h: 0, dpr: 1, z: 0 };

    function buildSky() {
        const canvas = document.createElement("canvas");
        canvas.className = "setup-deep";
        canvas.setAttribute("aria-hidden", "true");
        sky.canvas = canvas;
        sky.ctx = canvas.getContext("2d");
        const random = seededRandom(7);
        const COUNT = lite ? 900 : 1800;
        for (let i = 0; i < COUNT; i++) {
            const white = random() < 0.62;
            sky.stars.push({
                x: (random() * 2 - 1) * 2.6, y: (random() * 2 - 1) * 1.8, z: -1.2 + random() * 9.4,
                size: 0.6 + 2.2 * random() ** 3, white, shape: i % 3,
                tint: random() < 0.25 ? "#bcd0ff" : random() < 0.12 ? "#d8c4ff" : "#ffffff",
            });
        }
        sky.paths = STAR_PATHS.map(path => new Path2D(path));
        document.body.prepend(canvas);
        resizeSky();
        window.addEventListener("resize", () => { resizeSky(); paintSky(sky.z, sky.z); });
    }

    function resizeSky() {
        sky.dpr = Math.min(window.devicePixelRatio || 1, lite ? 1 : 1.5);
        sky.w = innerWidth; sky.h = innerHeight;
        sky.canvas.width = Math.round(sky.w * sky.dpr);
        sky.canvas.height = Math.round(sky.h * sky.dpr);
    }

    // The camera is at "z" (in steps); "before" is where it was a moment ago, to draw the streaks.
    function paintSky(z, before) {
        const ctx = sky.ctx, F = Math.min(sky.w, sky.h) * 0.62;
        const cam = (zz) => {
            const lo = Math.max(0, Math.min(6, Math.floor(zz))), t = zz - lo, p = camAt(lo), q = camAt(Math.min(6, lo + 1));
            const k = t * t * (3 - 2 * t);
            return { z: zz, x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k };
        };
        const c = cam(z), c0 = cam(before);
        const speed = Math.abs(z - before);
        sky.z = z;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, sky.canvas.width, sky.canvas.height);
        ctx.setTransform(sky.dpr, 0, 0, sky.dpr, sky.w * sky.dpr / 2, sky.h * sky.dpr / 2);
        for (const s of sky.stars) {
            const d = s.z - c.z;
            if (d < 0.12 || d > 3.2) continue;
            const px = (s.x - c.x) / d * F, py = (s.y - c.y) / d * F;
            if (px < -sky.w / 2 - 40 || px > sky.w / 2 + 40 || py < -sky.h / 2 - 40 || py > sky.h / 2 + 40) continue;
            const near = Math.min(1, (d - 0.12) / 0.3), far = Math.min(1, (3.2 - d) / 1.6);
            const alpha = (s.white ? 0.95 : 0.4) * near * far;
            const size = Math.min(26, s.size * 7 / (d + 0.35));
            ctx.globalAlpha = alpha;
            if (speed > 0.002) {
                // a streak from where the star was a moment ago, toward the centre of the flight
                const d0 = s.z - c0.z;
                if (d0 > 0.1) {
                    const qx = (s.x - c0.x) / d0 * F, qy = (s.y - c0.y) / d0 * F;
                    ctx.strokeStyle = s.tint;
                    ctx.lineWidth = Math.max(0.8, size * 0.18);
                    ctx.beginPath(); ctx.moveTo(qx, qy); ctx.lineTo(px, py); ctx.stroke();
                }
            }
            if (size < 3.2) {
                ctx.fillStyle = s.tint;
                ctx.fillRect(px - size / 2, py - size / 2, size, size);
            } else {
                const k = size / 459;
                ctx.setTransform(sky.dpr * k, 0, 0, sky.dpr * k, sky.dpr * (sky.w / 2 + px - size / 2), sky.dpr * (sky.h / 2 + py - size / 2));
                ctx.fillStyle = s.tint;
                ctx.fill(sky.paths[s.shape]);
                ctx.setTransform(sky.dpr, 0, 0, sky.dpr, sky.w * sky.dpr / 2, sky.h * sky.dpr / 2);
            }
        }
        ctx.globalAlpha = 1;
    }

    // Runs the camera from one z to another with an easing; resolves when done.
    function fly(from, to, ms, ease) {
        if (reducedMotion || !ms) { paintSky(to, to); return Promise.resolve(); }
        return new Promise(resolve => {
            const t0 = performance.now();
            let last = from, lastNow = t0, slow = 0;
            const tick = now => {
                // Four slow frames in a row (under about 10 per second): this computer cannot do it. Jump to the end
                // and remember, so the next screens start in light mode.
                slow = now - lastNow > 100 ? slow + 1 : 0;
                lastNow = now;
                if (slow >= 4) {
                    try { localStorage.setItem("hyadeosLite", "1"); } catch (e) {}
                    document.documentElement.classList.add("lite");
                    paintSky(to, to);
                    resolve();
                    return;
                }
                const k = Math.min(1, (now - t0) / ms);
                const z = from + (to - from) * ease(k);
                paintSky(z, last);
                last = z;
                if (k < 1) requestAnimationFrame(tick); else resolve();
            };
            requestAnimationFrame(tick);
        });
    }
    const easeIn = k => k * k * k;
    const easeOut = k => 1 - (1 - k) ** 3;

    // Opens a screen: the sky settles at this step, coming in from the flight of the page before.
    function arrive(step) {
        let dir = 0;
        try {
            const saved = JSON.parse(sessionStorage.getItem(FLIGHT_KEY) || "null");
            if (saved && saved.step === step) dir = saved.dir;
            sessionStorage.removeItem(FLIGHT_KEY);
        } catch (e) {}
        if (!dir) { paintSky(step, step); return; }
        const start = step - dir * HALF;
        paintSky(start, start);
        fly(start, step, 1100, easeOut);
        if (!lite && !reducedMotion) setTimeout(idleDrift, 1300, step);
    }

    // A very slow drift when nothing else moves, so the sky is alive.
    function idleDrift(step) {
        if (leaving) return;
        const t0 = performance.now();
        const tick = now => {
            if (leaving) return;
            const z = step + Math.sin((now - t0) / 6000) * 0.05;
            paintSky(z, z);
            requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
    }

    // Progress: six small stars joined by a line; the ones passed are lit, the current one has a ring.
    function drawProgress(step) {
        const WIDTH = 230, HEIGHT = 30, PAD = 12;
        const gap = (WIDTH - PAD * 2) / (TOTAL_STEPS - 1);
        const box = document.createElement("div");
        box.className = "setup-progress";
        box.setAttribute("role", "img");
        box.setAttribute("aria-label", hyadeOSI18n.t("setup.step", "Step {current} of {total}", { current: step, total: TOTAL_STEPS }));
        let marks = "";
        for (let i = 1; i < TOTAL_STEPS; i++) {
            const x1 = PAD + (i - 1) * gap + 9, x2 = PAD + i * gap - 9;
            marks += `<line class="line${i < step ? " done" : ""}" x1="${x1}" y1="${HEIGHT / 2}" x2="${x2}" y2="${HEIGHT / 2}"/>`;
        }
        for (let i = 1; i <= TOTAL_STEPS; i++) {
            const cx = PAD + (i - 1) * gap, cy = HEIGHT / 2, r = i === step ? 8 : 6.5;
            const state = i === step ? "current" : i < step ? "done" : "";
            if (i === step) marks += `<circle class="halo" cx="${cx}" cy="${cy}" r="11"/>`;
            // a four-pointed star of radius r
            marks += `<path class="star ${state}" d="M${cx} ${cy - r}L${cx + r * 0.3} ${cy - r * 0.3}L${cx + r} ${cy}L${cx + r * 0.3} ${cy + r * 0.3}L${cx} ${cy + r}L${cx - r * 0.3} ${cy + r * 0.3}L${cx - r} ${cy}L${cx - r * 0.3} ${cy - r * 0.3}Z"/>`;
        }
        box.innerHTML = `<svg viewBox="0 0 ${WIDTH} ${HEIGHT}" aria-hidden="true">${marks}</svg>`;
        document.body.appendChild(box);
    }

    // The buttons live together at the bottom: "Back" where there is somewhere sensible to go back to (before the
    // account exists), and the one pill to go on, with its words.
    const BACK_TO = { 1: "/desktop/welcome.html", 2: "/desktop/license.html" };
    function wireActions(step) {
        const next = document.querySelector(".setup-next");
        const bar = document.createElement("div");
        bar.className = "setup-actions";
        if (BACK_TO[step]) {
            const back = document.createElement("a");
            back.className = "setup-back";
            back.href = BACK_TO[step];
            back.textContent = hyadeOSI18n.t("setup.back", "Back");
            back.addEventListener("click", event => { event.preventDefault(); go(back.getAttribute("href")); });
            bar.appendChild(back);
        }
        if (next) {
            if (!next.querySelector(".setup-next-label")) {
                const label = document.createElement("span");
                label.className = "setup-next-label";
                label.textContent = hyadeOSI18n.t("setup.next", "Next");
                next.insertBefore(label, next.firstChild);
            }
            bar.appendChild(next);
        }
        document.body.appendChild(bar);
    }

    function wireToggles() {
        document.querySelectorAll(".toggle-container").forEach(toggle => {
            const sync = () => toggle.setAttribute("aria-checked", toggle.classList.contains("active"));
            sync();
            new MutationObserver(sync).observe(toggle, { attributes: true, attributeFilter: ["class"] });
            toggle.addEventListener("keydown", event => {
                if (event.key === " " || event.key === "Enter") {
                    event.preventDefault();
                    toggle.click();
                }
            });
        });
    }

    const stepOfUrl = url => { const m = /\/([a-z]+)\.html/.exec(url); return m && m[1] in STEP_OF ? STEP_OF[m[1]] : null; };
    function go(url) {
        if (leaving) return;
        leaving = true;
        const here = Number(document.body.dataset.step) || 0;
        const target = stepOfUrl(url);
        const dir = target !== null && target < here ? -1 : 1;
        try { if (target !== null) sessionStorage.setItem(FLIGHT_KEY, JSON.stringify({ step: target, dir })); } catch (e) {}
        const word = document.querySelector(".setup-title .setup-word.active");
        if (word) sessionStorage.setItem(CARRY_KEY, word.textContent);
        document.body.classList.add("setup-leaving");
        if (sky.canvas && !reducedMotion) fly(sky.z, sky.z + dir * HALF, LEAVE_MS, easeIn);
        setTimeout(() => { window.location.href = url; }, reducedMotion ? 0 : LEAVE_MS);
    }

    // Lands exactly where the next page shows its title, so the hand-over can't be seen.
    function flyToTitle(source) {
        const range = document.createRange();
        range.selectNodeContents(source);
        const from = range.getBoundingClientRect();
        const title = document.createElement("div");
        title.className = "setup-title";
        title.setAttribute("aria-hidden", "true");
        document.body.appendChild(title);
        const word = addWord(title, source.textContent, "active");
        const colour = addWord(title, source.textContent, "active");
        colour.classList.add("rainbow");
        const sourceShine = source.getAnimations().find(a => a.animationName === "shine");
        const shine = colour.getAnimations().find(a => a.animationName === "setup-shine");
        if (sourceShine && shine) shine.currentTime = sourceShine.currentTime;
        colour.animate([{ opacity: 1 }, { opacity: 0 }], { duration: reducedMotion ? 0 : 1000, easing: "ease-in", fill: "forwards" });
        const to = word.getBoundingClientRect();
        const dx = from.left - to.left;
        const dy = (from.top + from.height / 2) - (to.top + to.height / 2);
        const size = parseFloat(getComputedStyle(source).fontSize) / parseFloat(getComputedStyle(word).fontSize);
        source.style.visibility = "hidden";
        return title.animate(
            [{ transform: `translate(${dx}px, ${dy}px) scale(${size})` }, { transform: "none" }],
            { duration: reducedMotion ? 0 : 1000, easing: "cubic-bezier(0.16, 1, 0.3, 1)" }
        ).finished;
    }

    function init() {
        // The welcome screen draws its own intro; it only borrows the sky.
        if (document.body.hasAttribute("data-welcome")) {
            document.body.classList.add("setup-welcome");
            buildSky();
            paintSky(0, 0);
            return;
        }
        const step = Number(document.body.dataset.step);
        if (!step) return;
        buildSky();
        arrive(step);
        drawProgress(step);
        wireActions(step);
        startTitle();
        wireToggles();
        document.querySelectorAll("a.setup-next").forEach(link => link.addEventListener("click", event => {
            event.preventDefault();
            go(link.getAttribute("href"));
        }));

        // The last step: the three stars of the logo gather out of the dark, one after the other.
        const logo = document.querySelector(".setup-logo");
        if (logo) {
            logo.innerHTML = STAR_PATHS.map(path => svgStar(path)).join("");
            const pieces = [...logo.children];
            [1, 2, 0].forEach((piece, order) => setTimeout(() => pieces[piece].classList.add("show"), reducedMotion ? 0 : 700 + order * 380));
            setTimeout(() => logo.classList.add("show"), reducedMotion ? 0 : 2000);
        }
    }

    // Coming back from the privacy notice restores the page as it was left.
    window.addEventListener("pageshow", event => {
        if (event.persisted) { leaving = false; document.body.classList.remove("setup-leaving"); }
    });

    window.MWSetup = { go, flyToTitle, CYCLE_MS };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
    else init();
})();
