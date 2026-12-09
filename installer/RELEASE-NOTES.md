## hyadeOS 2.1.38

### Changes
- **FreeBSD: the Browser app's tabs now open inside hyadeOS.** The shell of FreeBSD has no `<webview>`, so the Browser app showed an empty tab. When there is no `<webview>`, each tab is now a frame of one hidden helper page (`/~/hub.html`) that starts the web proxy engine once. The address bar, tab titles, back, forward, reload and stop work as before; the home page and your own pages open directly, web pages go through the proxy. Windows, macOS and Linux keep the built-in browser view and do not load the proxy.
- Not there yet in these tabs: page zoom, find in page, the tab media controls, extensions and favicons; pages on `localhost` or your home network stay blocked on purpose.
- The proxy pages (`/~/…`) may now fetch from `data:` and `blob:` addresses, which the engine needs for its WebAssembly; the rest of hyadeOS keeps its stricter policy.
- Housekeeping: removes `body.md`, a stray pull-request text that 2.1.37 included by mistake.

---

## hyadeOS 2.1.38 (italiano)

### Novità
- **FreeBSD: le schede dell'app Browser ora si aprono dentro hyadeOS.** La shell di FreeBSD non ha `<webview>`, quindi l'app Browser mostrava una scheda vuota. Quando manca `<webview>`, ogni scheda è ora un riquadro di una pagina di servizio nascosta (`/~/hub.html`) che avvia una sola volta il motore del proxy web. Barra degli indirizzi, titoli delle schede, indietro, avanti, ricarica e stop funzionano come prima; la pagina iniziale e le pagine di hyadeOS si aprono direttamente, le pagine web passano dal proxy. Windows, macOS e Linux mantengono la vista del browser integrata e non caricano il proxy.
- Non ancora presenti in queste schede: zoom della pagina, cerca nella pagina, controlli multimediali della scheda, estensioni e icone dei siti; le pagine su `localhost` o sulla rete di casa restano bloccate di proposito.
- Le pagine del proxy (`/~/…`) possono ora leggere da indirizzi `data:` e `blob:`, che il motore usa per il suo WebAssembly; il resto di hyadeOS mantiene la regola più stretta.
- Pulizia: rimosso `body.md`, un testo di pull request finito per errore nella 2.1.37.

---

