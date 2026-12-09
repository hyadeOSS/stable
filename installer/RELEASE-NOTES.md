## hyadeOS 2.1.32

### Changes
- **FreeBSD: a check page for the shell engine.** The Browser app shows pages with Electron's `<webview>` tag, which the FreeBSD shell (`surf`) does not have, so its tabs stay blank. `desktop/sw-test.html` tells what the engine can do (service worker, WebAssembly, iframe) so we can pick how to embed web pages there. Steps in `docs/freebsd/SHELL-CHECK.md`. Nothing changes on Windows, macOS or Linux.

---

## hyadeOS 2.1.32 (italiano)

### Novità
- **FreeBSD: una pagina di prova per il motore della shell.** Il browser di hyadeOS mostra le pagine con il tag `<webview>` di Electron, che la shell FreeBSD (`surf`) non ha, quindi le schede restano bianche. `desktop/sw-test.html` dice cosa sa fare il motore (service worker, WebAssembly, iframe), così scegliamo come incorporare le pagine web lì. I passi sono in `docs/freebsd/SHELL-CHECK.md`. Su Windows, macOS e Linux non cambia nulla.

---

