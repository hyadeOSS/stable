## hyadeOS 2.1.33

### Changes
- **FreeBSD: web proxy test page.** To show web pages inside the hyadeOS browser without Electron's `<webview>` (which the FreeBSD shell does not have), hyadeOS now carries the Scramjet web proxy: a service worker rewrites pages and the kernel forwards the connections (only for a logged-in session, only ports 80 and 443, never to this machine or your home network). It is on only on FreeBSD and the Browser app does not use it yet: open `/~/test.html` to try it. Details in `docs/freebsd/WEB-PROXY.md`. Scramjet and its parts are AGPL-3.0 (licenses in `desktop/assets/vendor/scramjet/README.md`). Nothing changes on Windows, macOS or Linux.

---

## hyadeOS 2.1.33 (italiano)

### Novità
- **FreeBSD: pagina di prova del proxy web.** Per mostrare le pagine web dentro il browser di hyadeOS senza il `<webview>` di Electron (che la shell FreeBSD non ha), hyadeOS ora include il proxy web Scramjet: un service worker riscrive le pagine e il kernel inoltra le connessioni (solo con una sessione aperta, solo porte 80 e 443, mai verso questo computer o la tua rete di casa). È attivo solo su FreeBSD e l'app Browser non lo usa ancora: apri `/~/test.html` per provarlo. Dettagli in `docs/freebsd/WEB-PROXY.md`. Scramjet e i suoi componenti sono AGPL-3.0 (licenze in `desktop/assets/vendor/scramjet/README.md`). Su Windows, macOS e Linux non cambia nulla.

---

