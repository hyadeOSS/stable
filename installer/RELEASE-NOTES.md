## hyadeOS 2.1.59

### Changes
- **FreeBSD kiosk: no endless loop of black screens.** If the desktop (X) stops 3 times within 2 minutes, for example because the graphics driver is wrong, `~/.profile` now stops restarting it, prints where to look (`~/.startx.log` and `/var/log/Xorg.0.log`) and leaves you at the console prompt. Run `startx` to try again. Run `sh freebsd/setup-kiosk.sh <user>` again to get the new `.profile`.
- **FreeBSD kiosk: swap.** `setup-kiosk.sh` adds 2 GB of swap when the machine has none (a ZFS volume on a ZFS root, otherwise `/usr/swap0` in `/etc/fstab`). `HYADEOS_SWAP=4g` changes the size, `HYADEOS_SWAP=0` skips it, and `--undo` removes it.
- **FreeBSD Wi-Fi setup.** The last line of `setup-wifi.sh` told you the helper must print version 1; it now reads the real version (4) from the helper.

---

## hyadeOS 2.1.59 (italiano)

### Novità
- **Kiosk FreeBSD: niente giro infinito di schermate nere.** Se il desktop (X) si ferma 3 volte in 2 minuti, ad esempio per un driver grafico sbagliato, `~/.profile` smette di riavviarlo, scrive dove guardare (`~/.startx.log` e `/var/log/Xorg.0.log`) e ti lascia al prompt della console. Con `startx` riprovi. Rilancia `sh freebsd/setup-kiosk.sh <utente>` per avere il nuovo `.profile`.
- **Kiosk FreeBSD: swap.** `setup-kiosk.sh` aggiunge 2 GB di swap se il computer non ne ha (un volume ZFS su radice ZFS, altrimenti `/usr/swap0` in `/etc/fstab`). `HYADEOS_SWAP=4g` cambia la dimensione, `HYADEOS_SWAP=0` la salta e `--undo` la toglie.
- **Setup Wi-Fi FreeBSD.** L'ultima riga di `setup-wifi.sh` diceva che l'helper deve stampare la versione 1; ora legge la versione vera (4) dall'helper.
## hyadeOS 2.1.58

### Changes
- **Security: upload library updated.** `multer` 2.0.x to 2.4.0 had a high-severity denial-of-service flaw (GHSA-q7qp-rjg7-q26m): a request that was cut off while an upload filter was still running could leave the server waiting forever. The kernel now uses multer 2.5.0. Listed as bulletin 231226 on the website.
- **Dependencies are audited on every change.** The Tests workflow now runs `npm audit` on the production dependencies and fails on a high or critical finding, and Dependabot watches npm and the GitHub Actions weekly.

---

## hyadeOS 2.1.58 (italiano)

### Novità
- **Sicurezza: aggiornata la libreria dei caricamenti.** `multer` dalla 2.0.x alla 2.4.0 aveva una falla di blocco del servizio (GHSA-q7qp-rjg7-q26m, gravità alta): una richiesta interrotta mentre il filtro del caricamento era ancora in corso poteva lasciare il server in attesa per sempre. Il kernel ora usa multer 2.5.0. Nel sito è il bollettino 231226.
- **Le dipendenze vengono controllate a ogni modifica.** Il workflow Tests ora esegue `npm audit` sulle dipendenze di produzione e fallisce con un problema alto o critico, e Dependabot controlla ogni settimana npm e le GitHub Actions.

---

## hyadeOS 2.1.57

### Changes
- **New repository for the Store catalog.** The stable Store now reads its app list from `hyadeOSS/store` (`store-catalog.json`) instead of `hyadeOSS/store-catalog`, and Store > Publish opens the pull-request page of the new repository. The insiders list still comes from `hyadeOSS/store-catalog` until it has a file in the new one.

---

## hyadeOS 2.1.57 (italiano)

### Novità
- **Nuovo repository per il catalogo dello Store.** Lo Store stabile ora legge l'elenco delle app da `hyadeOSS/store` (`store-catalog.json`) invece che da `hyadeOSS/store-catalog`, e Store > Pubblica apre la pagina delle pull request del nuovo repository. L'elenco insiders arriva ancora da `hyadeOSS/store-catalog`, finché non avrà un file nel nuovo.

---

## hyadeOS 2.1.56

### Changes
- **Accepting the legal documents in the setup** (from the insiders 2.5 line). The setup's second step now links to the License, the Terms of use, the Privacy notice and the Health & safety page, and asks you to tick that you accept before you can go on. The choice is saved with the version of the documents and the date (`POST /api/legal/accept`), so a later change to the documents can be told apart. The look of the setup stays the one of this version.
- **Debugger guard for ACode** (from the insiders 2.5 line). The desktop shell can attach the DevTools protocol to an ACode preview, but only to a `<webview>` that shows `/acode-preview/` on this hyadeOS's own server, only for the Debugger and Runtime domains (plus a page reload), and only when the desktop page itself asks. Rules live in `lib/acode-debug-guard.js`, with tests.
- **Dock magnify switch** (from the insiders 2.5 line). Settings > Wallpaper & style has a new "Magnify dock icons on hover" switch, on by default so the dock looks as before; the server accepts `dockMagnify` as a boolean style setting.

---

## hyadeOS 2.1.56 (italiano)

### Novità
- **Accettare i documenti legali nel setup** (dalla linea insiders 2.5). Il secondo passo del setup ora rimanda alla Licenza, ai Termini d'uso, all'Informativa privacy e alla pagina Salute e sicurezza, e chiede di spuntare l'accettazione prima di continuare. La scelta è salvata con la versione dei documenti e la data (`POST /api/legal/accept`), così una modifica futura ai documenti si distingue. L'aspetto del setup resta quello di questa versione.
- **Protezione del debugger di ACode** (dalla linea insiders 2.5). La shell del desktop può collegare il protocollo DevTools a un'anteprima di ACode, ma solo a un `<webview>` che mostra `/acode-preview/` sul server di questo hyadeOS, solo per i domini Debugger e Runtime (più il ricaricamento della pagina), e solo se lo chiede la pagina del desktop. Le regole sono in `lib/acode-debug-guard.js`, con i test.
- **Interruttore per l'ingrandimento del dock** (dalla linea insiders 2.5). In Impostazioni > Sfondo e stile c'è il nuovo interruttore "Ingrandisci le icone del dock al passaggio", acceso di default così il dock resta com'era; il server accetta `dockMagnify` come impostazione di stile booleana.

---

## hyadeOS 2.1.55

### Changes
- **Git for ACode projects** (from the insiders 2.5 line). New `/api/acode/git/*` routes run the system's git on one project folder in `~/ACode`, never anywhere else: project names are checked, git does not look above the project, only fixed subcommands run (no shell), and a project's `.git` cannot run code on this computer (hooks, filters, `ext::` transport are refused). `fetch`, `pull` and `push` use this computer's git credentials, so only administrators can use them.
- **A stricter test of which store apps are trusted.** An app whose repository address contained `..` or an encoded slash could borrow the trust of a team owner (`hyadeOSS/x/../../someone/evil`). The address is now parsed as a real URL; only `github.com` and `raw.githubusercontent.com` count, and only the real owner is trusted. The check moved to `lib/app-trust.js` with tests.

---

## hyadeOS 2.1.55 (italiano)

### Novità
- **Git per i progetti di ACode** (dalla linea insiders 2.5). Le nuove rotte `/api/acode/git/*` eseguono il git del sistema su una sola cartella di progetto in `~/ACode`, mai altrove: i nomi dei progetti sono controllati, git non guarda sopra il progetto, girano solo sottocomandi fissi (senza shell), e il `.git` di un progetto non può far eseguire codice a questo computer (hook, filtri e transport `ext::` sono rifiutati). `fetch`, `pull` e `push` usano le credenziali git di questo computer, quindi solo gli amministratori possono usarli.
- **Un controllo più severo su quali app dello Store sono fidate.** Un'app il cui indirizzo contenesse `..` o una barra codificata poteva prendere in prestito la fiducia di un proprietario del team (`hyadeOSS/x/../../qualcuno/evil`). L'indirizzo ora è letto come un vero URL; contano solo `github.com` e `raw.githubusercontent.com`, e solo il vero proprietario è fidato. Il controllo è in `lib/app-trust.js`, con i test.

---

