## hyadeOS 2.1.37

### Changes
- **FreeBSD: GitHub no longer crashes the shell.** The shell's WebKit aborted whenever a page touched media and GStreamer's audio module (`autoaudiosink`) was missing. The package `gstreamer1-plugins-good` is now in the install list (`docs/freebsd/KIOSK.md`, `docs/freebsd/TRY-ON-A-VM.md`) and in the warning of `freebsd/setup-kiosk.sh`; on a machine that already runs: `pkg install gstreamer1-plugins-good`. This was confirmed on the laptop, where GitHub opened through the proxy afterwards.
- The proxy test page (`/~/test.html`) now accepts `github.com`, `https:/github.com` (one slash) and `https://github.com` alike; before, the second one became `https://https:/github.com`.

---

## hyadeOS 2.1.37 (italiano)

### Novità
- **FreeBSD: GitHub non fa più crashare la shell.** Il WebKit della shell si interrompeva quando una pagina toccava i contenuti multimediali e mancava il modulo audio di GStreamer (`autoaudiosink`). Il pacchetto `gstreamer1-plugins-good` è ora nell'elenco di installazione (`docs/freebsd/KIOSK.md`, `docs/freebsd/TRY-ON-A-VM.md`) e nell'avviso di `freebsd/setup-kiosk.sh`; su una macchina già in uso: `pkg install gstreamer1-plugins-good`. Verificato sul portatile, dove GitHub poi si è aperto attraverso il proxy.
- La pagina di prova del proxy (`/~/test.html`) accetta allo stesso modo `github.com`, `https:/github.com` (una sola barra) e `https://github.com`; prima il secondo diventava `https://https:/github.com`.

---

