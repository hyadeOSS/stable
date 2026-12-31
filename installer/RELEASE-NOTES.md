## hyadeOS 2.3.1

- **Music works again.** The built-in radio stations, World Radio and Audius could not be reached because the kernel's security policy blocked them.
- **Dock:** icons grow again when the mouse is over them.
- **Security:** the WebSocket library inside the kernel (`ws`) is updated to 8.23.4, which fixes published denial-of-service flaws.
- **Store:** apps from the GitHub account `hyadeos` (one S) are no longer marked as trusted. The kernel already ran them isolated.

---

## hyadeOS 2.3.1 (italiano)

- **La Musica funziona di nuovo.** Le radio incluse, World Radio e Audius non erano raggiungibili perché la regola di sicurezza del kernel li bloccava.
- **Dock:** le icone si ingrandiscono di nuovo quando ci passi sopra il mouse.
- **Sicurezza:** la libreria WebSocket del kernel (`ws`) è aggiornata alla 8.23.4, che corregge falle note di blocco del servizio.
- **Store:** le app dell'account GitHub `hyadeos` (con una S) non risultano più fidate. Il kernel le eseguiva già isolate.

---

## hyadeOS 2.3.0

### Before you update
- **You sign in again once.**
- **Factory reset now really erases your files and notes**, as well as website logins and chats.
- **A time zone chosen by hand has to be picked again once.**
- **Links you made inside the hyadeOS home that point outside it no longer open.**
- **FreeBSD:** copy `freebsd/rc.d/hyadeos` again, it now starts `run.js` (see docs/freebsd/AUTOSTART.md).

### Security
- **Stricter access checks** in the kernel and in the desktop, for reading as well as for changing things.
- **Files stay inside their folders.** Restoring a backup, updating and installing apps are checked more strictly.
- **Accounts are kept apart.** Each account has its own website logins and extensions, and the guest always starts clean.
- **Websites ask first** before using the camera, microphone, location, notifications or clipboard.
- **Lock screen:** it stays locked after a reload, and Win+L locks without closing your work.
- **Passwords:** new ones need at least 8 characters, and a factory reset or Recovery asks for the password.

### Your data
- Notes are never overwritten when they could not be loaded.
- Large text files can be saved; dropped and uploaded files no longer replace others by accident.
- Files deleted from the desktop go to the trash.
- Updates no longer delete Sandbox disks, and they remove system files that a release no longer has.

### Fixes
- Readable light theme and Reduce transparency; windows can no longer get lost off screen; buttons work from the keyboard.
- Italian for kernel messages, start-up, update and recovery screens.
- Linux: Bluetooth can no longer freeze the desktop; volume, Wi-Fi and battery fixes; browser extensions can be installed.
- Without the desktop app, `npm start` restarts the kernel after updates and crashes.
- In a normal web browser, Browser and Messaging explain why pages cannot be shown and open them in a new tab.
- Recovery offers only actions that work; setup is one step shorter.
- Lighter download. A guide for Linux is in docs/linux.md.

---

## hyadeOS 2.3.0 (italiano)

### Prima di aggiornare
- **Dovrai accedere di nuovo, una volta.**
- **Il ripristino di fabbrica ora cancella davvero file e note**, oltre agli accessi ai siti e alle chat.
- **Il fuso orario scelto a mano va scelto di nuovo, una volta.**
- **I collegamenti creati nella home di hyadeOS che puntano fuori non si aprono più.**
- **FreeBSD:** ricopia `freebsd/rc.d/hyadeos`, ora avvia `run.js` (vedi docs/freebsd/AUTOSTART.md).

### Sicurezza
- **Controlli di accesso più severi** nel kernel e nel desktop, in lettura come in scrittura.
- **I file restano nelle loro cartelle.** Ripristino dei backup, aggiornamenti e installazione delle app hanno controlli più severi.
- **Account separati.** Ognuno ha i propri accessi ai siti e le proprie estensioni, e l'ospite parte sempre pulito.
- **I siti chiedono il permesso** prima di usare fotocamera, microfono, posizione, notifiche o appunti.
- **Blocco schermo:** resta bloccato dopo un ricaricamento, e Win+L blocca senza chiudere il lavoro.
- **Password:** quelle nuove richiedono almeno 8 caratteri; ripristino di fabbrica e Recovery chiedono la password.

### I tuoi dati
- Le note non vengono mai sovrascritte se non si sono caricate.
- I file di testo grandi si salvano; file trascinati o caricati non ne sostituiscono altri per sbaglio.
- I file eliminati dal desktop vanno nel cestino.
- Gli aggiornamenti non cancellano più i dischi della Sandbox, e tolgono i file di sistema che una versione non ha più.

### Correzioni
- Tema chiaro e «Riduci trasparenza» leggibili; le finestre non si perdono più fuori schermo; i pulsanti funzionano da tastiera.
- In italiano i messaggi del kernel e le schermate di avvio, aggiornamento e recupero.
- Linux: il Bluetooth non può più bloccare il desktop; corretti volume, Wi-Fi e batteria; si installano le estensioni del browser.
- Senza l'app desktop, `npm start` riavvia il kernel dopo aggiornamenti e arresti.
- In un browser normale, Browser e Messaggi spiegano perché le pagine non si possono mostrare e le aprono in una nuova scheda.
- Recovery propone solo azioni che funzionano; la configurazione ha un passaggio in meno.
- Download più leggero. La guida per Linux è in docs/linux.md.

---

## hyadeOS 2.1.61

### Changes
- **Holiday surprises last the whole day.** On a holiday the shapes now fall over the wallpaper, behind icons and windows, from midnight to midnight, instead of once for 7 seconds. They follow the clock of the desktop, including its time zone and a time set by hand: a desktop left on starts and stops by itself, and New Year's Eve turns into New Year at midnight. The greeting notification still shows once per holiday. The switch in Settings > Wallpaper & style now works at once, and "reduce motion" or Battery Saver leave only the notification.

---

## hyadeOS 2.1.61 (italiano)

### Novità
- **Le sorprese per le festività durano tutto il giorno.** Nelle festività le forme ora cadono sullo sfondo, dietro icone e finestre, da mezzanotte a mezzanotte, invece che una volta sola per 7 secondi. Seguono l'orologio del desktop, compresi il fuso orario e l'ora impostata a mano: un desktop lasciato acceso comincia e smette da solo, e a mezzanotte San Silvestro diventa Capodanno. La notifica di auguri compare sempre una volta per festività. L'interruttore in Impostazioni > Sfondo e stile ora ha effetto subito, e con "riduci movimento" o il risparmio batteria resta solo la notifica.

---

## hyadeOS 2.1.60

### Changes
- **Holiday surprises.** On a holiday the desktop shows a greeting notification and a short shower of flat shapes (snow at Christmas, hearts on Valentine's Day, eggs at Easter, pumpkins at Halloween, fireworks at New Year, and so on), once per holiday and year. The list is the Italian calendar plus a few international days: New Year, Epiphany, Carnival, Valentine's Day, Women's Day, Pi Day, Father's Day, Easter and Easter Monday, Liberation Day, Labour Day, May the 4th, Mother's Day, Republic Day, Ferragosto, Halloween, All Saints, the Immaculate Conception, Christmas Eve, Christmas, St Stephen's Day and New Year's Eve. Click the clock five times to see one on any day. Settings > Wallpaper & style > "Holiday surprises" turns it off; with "reduce motion" or the lite mode only the notification shows.

---

## hyadeOS 2.1.60 (italiano)

### Novità
- **Sorprese per le festività.** Nelle festività il desktop mostra una notifica di auguri e una breve pioggia di forme piatte (neve a Natale, cuori a San Valentino, uova a Pasqua, zucche a Halloween, fuochi a Capodanno e così via), una volta per festività e per anno. L'elenco è il calendario italiano più alcune giornate internazionali: Capodanno, Epifania, Carnevale, San Valentino, Festa della donna, Pi Day, Festa del papà, Pasqua e Pasquetta, Festa della Liberazione, Festa dei lavoratori, 4 maggio, Festa della mamma, Festa della Repubblica, Ferragosto, Halloween, Ognissanti, Immacolata, Vigilia di Natale, Natale, Santo Stefano e San Silvestro. Fai clic cinque volte sull'orologio per vederne una in un giorno qualsiasi. In Impostazioni > Sfondo e stile "Sorprese per le festività" la spegne; con "riduci movimento" o la modalità leggera compare solo la notifica.

---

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

