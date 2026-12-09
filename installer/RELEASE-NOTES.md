## hyadeOS 2.1.36

### Changes
- **FreeBSD: the web proxy engine now starts in the shell.** The check page of 2.1.35 showed the cause: `scramjet.js` used the regular expression syntax `(?i:url)` (new in 2025), which the WebKit of the FreeBSD shell (`surf`) rejects, so the script did not run and the rest failed with it. The two expressions were changed to the equivalent `[uU][rR][lL]` (a note in `desktop/assets/vendor/scramjet/README.md` states the change, as the AGPL requires) and a test fails if such a syntax comes back. The Browser app still does not use the proxy; open `/~/test.html` to try it. Nothing changes on Windows, macOS or Linux.

---

## hyadeOS 2.1.36 (italiano)

### Novità
- **FreeBSD: il motore del proxy web ora parte nella shell.** La pagina di controllo della 2.1.35 ha mostrato la causa: `scramjet.js` usava la sintassi di espressione regolare `(?i:url)` (nuova nel 2025), che il WebKit della shell FreeBSD (`surf`) rifiuta, quindi lo script non partiva e il resto falliva di conseguenza. Le due espressioni sono state cambiate nell'equivalente `[uU][rR][lL]` (una nota in `desktop/assets/vendor/scramjet/README.md` dichiara la modifica, come richiede l'AGPL) e un test fallisce se una sintassi simile ricompare. L'app Browser non usa ancora il proxy: apri `/~/test.html` per provarlo. Su Windows, macOS e Linux non cambia nulla.

---

