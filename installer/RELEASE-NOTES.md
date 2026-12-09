## hyadeOS 2.1.29

### Changes
- **FreeBSD: Wi-Fi panel asked for the setup even when it was done.** The hyadeOS service starts with the short system PATH, which has no `/usr/local/bin`, so the kernel could not find `doas` by its name and took it for a missing setup. It now looks for `doas` where the package puts it, and the log keeps the real reason when something fails. Nothing changes on Windows, macOS or Linux.

---

## hyadeOS 2.1.29 (italiano)

### Novità
- **FreeBSD: il pannello Wi-Fi chiedeva la configurazione anche quando era già fatta.** Il servizio hyadeOS parte con il PATH corto del sistema, che non contiene `/usr/local/bin`, quindi il kernel non trovava `doas` dal nome e lo scambiava per una configurazione mancante. Ora cerca `doas` dove lo mette il pacchetto, e il log conserva il motivo vero quando qualcosa non va. Su Windows, macOS e Linux non cambia nulla.

---

## hyadeOS 2.1.28

### Changes
- **FreeBSD: Wi-Fi that really works.** In 2.1.26 the Wi-Fi panel was there but the kernel, which runs as a normal user, could not create the interface, switch the radio or join a network, so every action was refused. A small helper owned by root (installed once with `freebsd/setup-wifi.sh`, called through `doas`, allowed to do only Wi-Fi) now does those jobs. The password goes to it on standard input and never on a command line. When something fails, the panel now says why (for example that the one-time setup has not been done) instead of "Windows refused the change". Steps in `docs/freebsd/WIFI.md`. Nothing changes on Windows, macOS or Linux.

---

## hyadeOS 2.1.28 (italiano)

### Novità
- **FreeBSD: il Wi-Fi che funziona davvero.** Nella 2.1.26 il pannello Wi-Fi c'era, ma il kernel, che gira come utente normale, non poteva creare l'interfaccia, accendere la radio né collegarsi a una rete, quindi ogni azione veniva rifiutata. Ora se ne occupa un piccolo programma di proprietà di root (si installa una volta con `freebsd/setup-wifi.sh`, si chiama tramite `doas` e può fare solo il Wi-Fi). La password gli arriva sullo standard input e non compare mai in una riga di comando. Quando qualcosa non va, il pannello ora ne dice il motivo (per esempio che manca la configurazione una tantum) invece di "Windows ha rifiutato la modifica". I passi sono in `docs/freebsd/WIFI.md`. Su Windows, macOS e Linux non cambia nulla.

---

## hyadeOS 2.1.27

### Changes
- **Installing hyadeOS on a computer's disk (FreeBSD).** A new script, `freebsd/install-to-disk.sh`, copies the running hyadeOS system (a USB stick, for example) onto a computer's internal disk, so it starts by itself without the stick, in Legacy and in UEFI mode. It never touches the disk it runs from, shows what will be erased, and asks you to type the disk's name first; `--dry-run` shows every step without doing anything. Details in `docs/freebsd/INSTALL-TO-DISK.md`. Nothing changes in how hyadeOS itself runs.

---

## hyadeOS 2.1.27 (italiano)

### Novità
- **Installare hyadeOS sul disco di un computer (FreeBSD).** Un nuovo script, `freebsd/install-to-disk.sh`, copia il sistema hyadeOS in esecuzione (una chiavetta USB, per esempio) sul disco interno di un computer, così parte da solo senza la chiavetta, in modalità Legacy e UEFI. Non tocca mai il disco da cui sta girando, mostra cosa verrà cancellato e chiede prima di scrivere il nome del disco; con `--dry-run` mostra ogni passo senza fare nulla. Dettagli in `docs/freebsd/INSTALL-TO-DISK.md`. Il funzionamento di hyadeOS in sé non cambia.

---

## hyadeOS 2.1.26

### Changes
- **Real Wi-Fi on FreeBSD.** The Wi-Fi panel now works on FreeBSD: it lists the networks around you with their signal, joins open networks with one click, and asks for the password of protected (WPA/WPA2) ones. The Wi-Fi tile switches the radio on and off and shows the network you are on. A wrong password is reported instead of looking like a success. The password is kept in a file only the system can read and never appears in a command. On a computer without a Wi-Fi adapter (a virtual machine) the panel still says it is not available. Bluetooth and airplane mode are still not available on FreeBSD. Nothing changes on Windows, macOS or Linux.

---

## hyadeOS 2.1.26 (italiano)

### Novità
- **Wi-Fi vero su FreeBSD.** Il pannello Wi-Fi ora funziona su FreeBSD: elenca le reti intorno a te con il segnale, si collega con un clic alle reti aperte e chiede la password di quelle protette (WPA/WPA2). Il riquadro Wi-Fi accende e spegne la radio e mostra la rete a cui sei collegato. Una password sbagliata viene segnalata, non sembra più un successo. La password è conservata in un file leggibile solo dal sistema e non compare mai in un comando. Su un computer senza scheda Wi-Fi (una macchina virtuale) il pannello continua a dire che non è disponibile. Bluetooth e modalità aereo restano non disponibili su FreeBSD. Su Windows, macOS e Linux non cambia nulla.

---

## hyadeOS 2.1.25

### Changes
- **Windows-style keys in a browser window.** The Windows key and its combinations (Win to open Start, Win+D, Win+E, Win+I, Win+S, Win+Tab, Win+Up/Down and the others) only worked with the Electron or Tauri shell. When hyadeOS runs in a plain browser window, as on FreeBSD, they now work too, from the desktop and from inside app windows. The Start menu opens when the key is released on its own, so Win+D does not open it as well. Settings > General > Windows keys still turns them off. Nothing changes where the Electron or Tauri shell already handled them.

---

## hyadeOS 2.1.25 (italiano)

### Novità
- **Tasti in stile Windows in una finestra del browser.** Il tasto Windows e le sue combinazioni (Win per aprire Start, Win+D, Win+E, Win+I, Win+S, Win+Tab, Win+Su/Giù e le altre) funzionavano solo con la shell Electron o Tauri. Quando hyadeOS gira in una normale finestra del browser, come su FreeBSD, ora funzionano anche lì, dal desktop e da dentro le finestre delle app. Start si apre quando il tasto viene rilasciato da solo, così Win+D non lo apre insieme. Impostazioni > Generali > Tasti Windows li spegne ancora. Dove la shell Electron o Tauri li gestiva già non cambia nulla.

---

## hyadeOS 2.1.24

### Changes
- **Login screen visible on every computer.** On some computers (seen on an old laptop with software drawing) the login screen showed neither the clock nor the password box until the password was typed. The entrance animation could stay stuck at "invisible"; now the clock, the password box and the account list are set to their final look a moment after loading, whether or not the animation ran. Nothing changes where the animation already worked.

---

## hyadeOS 2.1.24 (italiano)

### Novità
- **Schermata di accesso visibile su ogni computer.** Su alcuni computer (visto su un portatile vecchio con grafica software) la schermata di accesso non mostrava né l'orologio né la casella della password finché non si scriveva la password. L'animazione d'ingresso poteva restare ferma su "invisibile"; ora orologio, casella della password ed elenco degli account tornano al loro aspetto finale subito dopo il caricamento, che l'animazione sia partita o no. Dove l'animazione già funzionava non cambia nulla.

---

## hyadeOS 2.1.23

### Changes
- **Honest Control Panel on FreeBSD.** Wi-Fi, Bluetooth and Airplane mode have no code behind them on FreeBSD yet, but the panel showed them as "On" and said "No Wi-Fi networks found". Now the WLAN, Bluetooth and Airplane mode tiles show "Not available", are dimmed and do nothing when clicked, and the network and device lists say "Not available on this system". If the computer is on a network cable, the Ethernet tile works as before. Nothing changes on Windows, Linux or macOS.

---

## hyadeOS 2.1.23 (italiano)

### Novità
- **Pannello di controllo onesto su FreeBSD.** Wi-Fi, Bluetooth e Modalità aereo non hanno ancora codice su FreeBSD, ma il pannello li mostrava "On" e scriveva "Nessuna rete Wi-Fi trovata". Ora i tasti WLAN, Bluetooth e Modalità aereo mostrano "Non disponibile", sono attenuati e non fanno nulla al clic, e gli elenchi di reti e dispositivi dicono "Non disponibile su questo sistema". Con un cavo di rete, il tasto Ethernet funziona come prima. Su Windows, Linux e macOS non cambia nulla.

---

## hyadeOS 2.1.22

### Changes
- **Accessibility page in Settings.** Two switches: "Reduce motion" turns off animations and window effects, and "Reduce transparency" makes windows, menus and the taskbar solid instead of frosted glass. They apply to every window.
- **Smoother on computers without a graphics card.** There, "Reduce motion" now turns on by itself, because animations are what make windows crawl when the processor has to draw everything. Your own choice in Settings > Accessibility always wins, and nothing changes where a graphics card is present.
- **Windows fit small screens.** On screens of 1024x768 and below, windows opened wider than the screen and their right side and close button were cut off. They are now never bigger than the screen. Larger screens are not affected.
- **First steps towards FreeBSD.** The kernel has its own FreeBSD code for volume, battery, shutdown and restart (Shutdown and Reboot turn the computer off or restart it there), no longer runs Linux tools on FreeBSD, and answers "not available" for Wi-Fi and Bluetooth there for now. New files for a closed FreeBSD system: a service that starts the kernel at boot and a setup script that goes straight to the desktop. None of this is used on Windows, Linux or macOS.

---

## hyadeOS 2.1.22 (italiano)

### Novità
- **Pagina Accessibilità nelle Impostazioni.** Due interruttori: "Riduci movimento" spegne animazioni ed effetti delle finestre, "Riduci trasparenza" rende finestre, menu e barra delle applicazioni pieni invece che di vetro smerigliato. Valgono per tutte le finestre.
- **Più fluido sui computer senza scheda grafica.** Lì "Riduci movimento" si attiva da solo, perché sono le animazioni a rallentare le finestre quando è il processore a disegnare tutto. La tua scelta in Impostazioni > Accessibilità vale sempre, e dove c'è una scheda grafica non cambia nulla.
- **Le finestre entrano negli schermi piccoli.** Sugli schermi da 1024x768 e più piccoli, le finestre si aprivano più larghe dello schermo e il lato destro con il pulsante di chiusura restava tagliato. Ora non sono mai più grandi dello schermo. Sugli schermi più grandi non cambia nulla.
- **Primi passi verso FreeBSD.** Il kernel ha codice proprio per FreeBSD per volume, batteria, spegnimento e riavvio (Spegni e Riavvia lì spengono o riavviano il computer), non lancia più programmi Linux su FreeBSD e per ora risponde "non disponibile" per Wi-Fi e Bluetooth. Nuovi file per un sistema FreeBSD chiuso: un servizio che avvia il kernel all'accensione e uno script che porta dritti al desktop. Niente di questo si usa su Windows, Linux e macOS.

---

## hyadeOS 2.1.15

### Changes
- **Groundwork for the Tauri installer.** An installer for the new Tauri (Rust) shell is now built automatically for testing, with its own Node inside so it needs nothing else. It is not released: hyadeOS starts and updates exactly as before.

---

## hyadeOS 2.1.15 (italiano)

### Novità
- **Base per l'installer Tauri.** Un installer per la nuova shell Tauri (Rust) viene ora costruito in automatico per i test, con il suo Node incluso, così non serve altro. Non è pubblicato: hyadeOS si avvia e si aggiorna esattamente come prima.

---

## hyadeOS 2.1.14

### Changes
- **Groundwork for a lighter shell.** The sources of the new Tauri (Rust) shell, which aims to use much less memory than Electron, are now in the project. It is not used yet: hyadeOS starts and updates exactly as before.

---

## hyadeOS 2.1.14 (italiano)

### Novità
- **Base per una shell più leggera.** Nel progetto ci sono ora i sorgenti della nuova shell Tauri (Rust), che punta a usare molta meno memoria di Electron. Non è ancora usata: hyadeOS si avvia e si aggiorna esattamente come prima.

---

## hyadeOS 2.1.12

### Fixes
- **Store installs on Windows.** Installing or reinstalling an app (for example ACode or HyadeCalc) no longer fails with "EPERM, Permission denied" when a scanner or Explorer is holding the old copy: the Store retries and, if needed, copies the new files over the old ones.

---

## hyadeOS 2.1.12 (italiano)

### Correzioni
- **Installazioni dello Store su Windows.** Installare o reinstallare un'app (per esempio ACode o HyadeCalc) non fallisce più con "EPERM, Permission denied" quando un antivirus o Esplora file tiene aperta la vecchia copia: lo Store riprova e, se serve, copia i nuovi file sopra quelli vecchi.

---

## hyadeOS 2.1.11

### Fixes
- **Store readable in every theme.** The new Store used fixed white text and was unreadable on light backgrounds; it now follows the system theme (light and dark) and accent like the other apps.
- **Install errors say why.** When an app fails to download, the message now includes the reason instead of a generic text.

---

## hyadeOS 2.1.11 (italiano)

### Correzioni
- **Store leggibile con ogni tema.** Il nuovo Store usava testo bianco fisso ed era illeggibile su sfondi chiari; ora segue il tema (chiaro e scuro) e l'accento del sistema come le altre app.
- **Gli errori di installazione dicono il motivo.** Se il download di un'app fallisce, il messaggio ora riporta la causa invece di un testo generico.

---

## hyadeOS 2.1.10

### Fixes
- **Store translations.** Every text of the new Store follows the system language (Italian is complete again), and the texts of the old Store that nothing uses any more were removed.

---

## hyadeOS 2.1.10 (italiano)

### Correzioni
- **Traduzioni dello Store.** Ogni testo del nuovo Store segue la lingua del sistema (l'italiano è di nuovo completo) e i testi del vecchio Store che non servono più sono stati rimossi.

---

## hyadeOS 2.1.9

### Changes
- **New Store.** The Store has the look and the pages of the Insiders Store: a clean Discover list with search, an app page (version, builds, developer, source, category), Installed, Updates, Submit an app and Sources. Apps from other developers still ask which permissions they may use before they install, and **Manage permissions** in Installed changes it later. Apps made by the hyadeOS team run with the system, as before. The Store's categories sidebar and "Made by" developer pages are no longer there.

---

## hyadeOS 2.1.9 (italiano)

### Novità
- **Nuovo Store.** Lo Store ha l'aspetto e le pagine dello Store di Insiders: un elenco Scopri pulito con ricerca, la pagina dell'app (versione, build, sviluppatore, sorgente, categoria), Installate, Aggiornamenti, Pubblica un'app e Sorgenti. Le app di altri sviluppatori chiedono ancora quali permessi possono usare prima dell'installazione, e **Gestisci permessi** in Installate li cambia in seguito. Le app del team hyadeOS girano con il sistema, come prima. La barra delle categorie e le pagine sviluppatore non ci sono più.

---

## hyadeOS 2.1.8

### Fixes
- **Switching to Insiders or Beta now sticks.** The installer's "replace Insiders and Beta copies" rule ran at every start, so after you switched channel in Settings and the update finished, the next start put the stable system back and reset the channel. The rule now runs once, the first time you start after installing a new installer; later your channel and your update stay as you chose them.
- **Store apps added by a GitHub address.** An address like `https://github.com/owner/app` (without `.git`) was downloaded as a single file, so the app showed GitHub's own web page. Such addresses are now treated as repositories, in the Store catalog, when you publish an app and when you install it. If an app already shows a web page, uninstall it and install it again.

---

## hyadeOS 2.1.8 (italiano)

### Correzioni
- **Il passaggio a Insiders o Beta ora resta.** La regola dell'installer che sostituisce le copie Insiders e Beta girava a ogni avvio: dopo aver cambiato canale in Impostazioni e finito l'aggiornamento, al riavvio tornava lo stable e il canale veniva azzerato. Ora la regola scatta una sola volta, al primo avvio dopo aver installato un nuovo installer; in seguito canale e aggiornamento restano come li hai scelti.
- **App dello Store aggiunte con un indirizzo GitHub.** Un indirizzo come `https://github.com/owner/app` (senza `.git`) veniva scaricato come singolo file, e l'app mostrava la pagina web di GitHub. Ora questi indirizzi sono trattati come repository: nel catalogo dello Store, quando pubblichi un'app e quando la installi. Se un'app mostra già una pagina web, disinstallala e reinstallala.

---

## hyadeOS 2.1.7

### Fixes
- **Installing over an Insiders build.** The installer left an Insiders copy such as `2.5.1-FINAL` in place and started it, because that number looked newer than the release. Any Insiders or Beta copy (every version that is not a plain `X.Y.Z`) is now replaced by the stable release when you install. The old update rollback point and leftover repository folders are cleaned up too. Your data (settings, accounts, notes, keys) and the Store apps you installed are kept, and the update channel goes back to stable.

If your PC still starts the Insiders build after installing 2.1.6: close hyadeOS, delete `%APPDATA%\hyadeOS\system\version.json` and the `.rollback` folder next to it, then install and start 2.1.7.

---

## hyadeOS 2.1.7 (italiano)

### Correzioni
- **Installazione sopra una build Insiders.** L'installer lasciava al suo posto una copia Insiders come `2.5.1-FINAL` e la avviava, perché quel numero sembrava più nuovo della release. Ora qualsiasi copia Insiders o Beta (ogni versione che non sia un semplice `X.Y.Z`) viene sostituita dallo stable quando installi. Vengono ripuliti anche il vecchio punto di ripristino degli aggiornamenti e le cartelle del repository rimaste. I tuoi dati (impostazioni, account, note, chiavi) e le app dello Store che hai installato restano, e il canale di aggiornamento torna su stable.

Se dopo aver installato la 2.1.6 il PC avvia ancora l'Insiders: chiudi hyadeOS, cancella `%APPDATA%\hyadeOS\system\version.json` e la cartella `.rollback` accanto, poi installa e avvia la 2.1.7.

---

## hyadeOS 2.1.6

### Fixes
- **Installer and version numbers match again.** The installer of 2.1.4 had been rebuilt by mistake after the 2.1.5 fixes were merged, so it already contained them while still saying 2.1.4. 2.1.6 is a clean release of the same system (the port 3000 fix and the installer that replaces the old system completely, both from 2.1.5): every installer and update now matches its version number. Nothing changes in how hyadeOS works; your data is kept.
- **Release safety.** The release pipeline can no longer replace the installer or the notes of a release that is already published.

---

## hyadeOS 2.1.6 (italiano)

### Correzioni
- **Installer e numeri di versione tornano coerenti.** L'installer della 2.1.4 era stato ricostruito per errore dopo l'unione dei fix della 2.1.5, quindi li conteneva già pur dichiarando 2.1.4. La 2.1.6 è una release pulita dello stesso sistema (il fix della porta 3000 e l'installer che sostituisce completamente il vecchio sistema, entrambi della 2.1.5): ogni installer e aggiornamento ora corrisponde al proprio numero di versione. Non cambia nulla nel funzionamento di hyadeOS; i tuoi dati restano.
- **Sicurezza dei rilasci.** La pipeline di rilascio non può più sostituire l'installer o le note di una release già pubblicata.

---

## hyadeOS 2.1.5

### Fixes
- **"hyadeOS could not start" with `EADDRINUSE ... 127.0.0.1:3000`.** If hyadeOS was closed badly (crash, task ended, an installer or update that stopped the main window), its kernel could stay alive in the background and keep port 3000, so every next start failed and ended on the recovery screen. hyadeOS now checks the port before starting: a leftover hyadeOS kernel is stopped automatically; if another program holds the port, the recovery screen says so (with its PID) and nothing is killed.
- **Only one hyadeOS at a time.** Starting it a second time no longer launches a second kernel: the running window is brought to the front.
- **Closing hyadeOS now ends the kernel and everything it started** (not only the kernel process).

- **The installer replaces the old system completely.** Installing over an older hyadeOS (also an Insiders or Beta build, or a copy left half updated) now deletes the old system files first and puts the new stable ones in, so nothing old is left behind and the update channel goes back to stable. Your settings, accounts, notes, keys and the apps you installed from the Store are kept; a development copy (a git folder) is never touched.

If you already hit this and fixed it by hand, you do not need to do anything.

---

## hyadeOS 2.1.5 (italiano)

### Correzioni
- **"hyadeOS could not start" con `EADDRINUSE ... 127.0.0.1:3000`.** Se hyadeOS veniva chiuso male (crash, attività terminata, un installer o un aggiornamento che fermava la finestra principale), il kernel poteva restare vivo in background e tenere la porta 3000: ogni avvio successivo falliva e finiva nella schermata di ripristino. Ora hyadeOS controlla la porta prima di partire: un kernel hyadeOS rimasto in giro viene fermato da solo; se la porta è usata da un altro programma, la schermata di ripristino lo dice (con il PID) e non viene terminato nulla.
- **Una sola hyadeOS alla volta.** Avviarla una seconda volta non lancia più un secondo kernel: la finestra già aperta viene portata in primo piano.
- **Chiudendo hyadeOS si chiude il kernel con tutto ciò che ha avviato** (non solo il processo del kernel).

- **L'installer sostituisce completamente il vecchio sistema.** Installando sopra una hyadeOS più vecchia (anche una build Insiders o Beta, o una copia rimasta a metà aggiornamento) ora cancella prima i file vecchi del sistema e mette quelli nuovi dello stable, così non resta nulla di vecchio e il canale di aggiornamento torna su stable. Restano impostazioni, account, note, chiavi e le app installate dallo Store; una copia di sviluppo (una cartella git) non viene mai toccata.

Se ti è già capitato e l'hai risolto a mano, non devi fare nulla.

---

## hyadeOS 2.1.4

### Fixes
- **Settings > About.** The whole page now scrolls when it is taller than the window.
- **Credits and Legal pages.** They follow the system theme: in dark mode they no longer show a white background.
- **New logo.** About and Credits show the new hyadeOS logo (vector, sharp at any size).

**Full Changelog**: https://github.com/hyadeOSS/stable/compare/v2.1.3...v2.1.4

---

## hyadeOS 2.1.4 (italiano)

### Correzioni
- **Impostazioni > Informazioni.** Tutta la pagina ora scorre quando è più alta della finestra.
- **Pagine Crediti e Note legali.** Seguono il tema del sistema: in modalità scura non hanno più lo sfondo bianco.
- **Nuovo logo.** Informazioni e Crediti mostrano il nuovo logo hyadeOS (vettoriale, nitido a qualsiasi dimensione).

---

## hyadeOS 2.1.3

### Fixes
- **Installing over an Insiders build.** If the PC had an Insiders version (for example `2.5.1_DEVPREVIEW5`), the new installer kept starting it: the Insiders number looked newer than 2.1, so the installer never replaced its code. The installer now replaces the Insiders code with the release. Your data (settings, accounts, notes) is kept, and the update channel goes back to stable if it was Insiders.

If you installed 2.1.2 over an Insiders build and it still opens the Insiders version, install this version with the installer.

**Full Changelog**: https://github.com/hyadeOSS/stable/compare/v2.1.2...v2.1.3

---

## hyadeOS 2.1.3 (italiano)

### Correzioni
- **Installazione sopra una build Insiders.** Se il PC aveva una versione Insiders (ad esempio `2.5.1_DEVPREVIEW5`), il nuovo installer continuava ad avviarla: il numero dell'Insiders sembrava più nuovo di 2.1, quindi l'installer non ne sostituiva mai il codice. Ora l'installer sostituisce il codice Insiders con quello della release. I tuoi dati (impostazioni, account, note) restano, e il canale di aggiornamento torna a stable se era Insiders.

Se hai installato la 2.1.2 sopra una build Insiders e si apre ancora la versione Insiders, installa questa versione con l'installer.

---

## hyadeOS 2.1.1

### Fixes
- **Updater.** After one failed download the Updater could stay broken: the folder of the failed attempt could not be removed (a permission error on Windows) and every later "Update" failed the same way. Each download now has its own folder and cleaning up can no longer stop an update.
- **Apps check.** On a fresh install the Updater no longer shows "no such file or directory ... sota-installed.json" under Apps.

If you already have 2.1.0 and the Updater says "The update could not be downloaded", install this version with the installer, or close hyadeOS and delete the `hyadeos-staged-...` folders in `%LOCALAPPDATA%\Temp`.

**Full Changelog**: https://github.com/hyadeOSS/stable/compare/v2.1.0...v2.1.1

---

## hyadeOS 2.1.1 (italiano)

### Correzioni
- **Updater.** Dopo un download fallito l'Updater poteva restare rotto: la cartella del tentativo fallito non si riusciva a cancellare (errore di permessi su Windows) e ogni "Aggiorna" successivo falliva allo stesso modo. Ogni download ora ha una cartella propria e la pulizia non può più bloccare un aggiornamento.
- **Controllo delle app.** Su una nuova installazione l'Updater non mostra più "no such file or directory ... sota-installed.json" sotto Apps.

Se hai già la 2.1.0 e l'Updater dice "The update could not be downloaded", installa questa versione con l'installer, oppure chiudi hyadeOS e cancella le cartelle `hyadeos-staged-...` in `%LOCALAPPDATA%\Temp`.

---

## hyadeOS 2.1.0

### New
- **Tablet mode and tiling mode.** A full-screen tablet shell (home, dock, recents) and tiled windows (Ctrl+Alt+T; Ctrl+Alt+arrows move the focus).
- **Privacy mode.** A tile in the Control Panel: notifications hide their text, windows in the background are frosted and, in the app, screenshots and screen sharing see a blank window.
- **Alt+Tab.** hyadeOS has its own window switcher, in order of last use.
- **A new Browser** with a sidebar: spaces, favourites (Ctrl+1 to 9), Shift+B to fold the sidebar, and a photo on the new tab page.
- **Updates in two steps.** "Update now" downloads and checks the update in the background; "Restart now" installs it on a progress screen and starts the new version.
- **A much more capable Terminal:** pipes, redirections, variables, loops and scripts, plus network commands (`curl`, `ping`, `dig`...).
- **Sandbox** snapshots, logs, restart and export; **Store** sources, app versions, screenshots and sideload; **Activation** in Settings > About.

**Full Changelog**: https://github.com/hyadeOSS/stable/compare/v2.0.5...v2.1.0

---

## hyadeOS 2.1.0 (italiano)

### Novità
- **Modalità tablet e tiling.** Una shell a schermo intero per tablet (home, dock, recenti) e finestre affiancate (Ctrl+Alt+T; Ctrl+Alt+frecce spostano il focus).
- **Modalità privacy.** Una tessera nel Pannello di controllo: le notifiche nascondono il testo, le finestre in secondo piano sono sfocate e, nell'app, screenshot e condivisione schermo vedono una finestra nera.
- **Alt+Tab.** hyadeOS ha il suo selettore di finestre, in ordine di ultimo uso.
- **Un nuovo Browser** con barra laterale: spazi, preferiti (Ctrl+1…9), Shift+B per chiuderla e una foto nella pagina della nuova scheda.
- **Aggiornamenti in due passaggi.** "Aggiorna ora" scarica e controlla l'aggiornamento in background; "Riavvia ora" lo installa su una schermata di avanzamento e avvia la nuova versione.
- **Un Terminal molto più potente:** pipe, redirezioni, variabili, cicli e script, più comandi di rete (`curl`, `ping`, `dig`...).
- **Sandbox** con snapshot, log, riavvio ed export; **Store** con sorgenti, versioni delle app, screenshot e sideload; **Attivazione** in Impostazioni > Informazioni.

---

## hyadeOS 2.0.5

### Fixes
- **Restart in the middle of an update.** The "Restart to finish the update" offer no longer appears while an update is still being applied
  (restarting then could leave the system half updated).
- **Start-up screen.** No more "could not finish booting" error or broken image on a normal start. If the kernel cannot start, an npm repair hangs
  or the start is very slow, the recovery screen now appears instead of waiting forever.
- **Setup.** The two empty sections in the first-run highlights are gone.
- **Updater.** When the chosen channel is older than your version, the Updater says so and lets you switch back, with a confirmation.
- The project is spelled **hyadeOS** everywhere. The GitHub address stays `hyadeOSS`.

### Installer
- New installer `hyadeOS.Setup.2.0.5.exe`. Your data is brought over from the old `hyadeOSS` folder on first start, and a system left half updated is repaired.

**Full Changelog**: https://github.com/hyadeOSS/stable/compare/v2.0.4...v2.0.5

---

## hyadeOS 2.0.5 (italiano)

### Correzioni
- **Riavvio a metà aggiornamento.** L'invito "Restart to finish the update" non compare più mentre un aggiornamento è in corso.
- **Schermata di avvio.** Niente più errore "could not finish booting" o immagine rotta a un avvio normale. Se il server non parte, `npm` si blocca o l'avvio è molto lento, compare la schermata di recupero invece di aspettare per sempre.
- **Configurazione iniziale.** Le due sezioni vuote non ci sono più.
- **Updater.** Se il canale scelto è più vecchio della tua versione, lo dice e permette di tornare indietro con una conferma.
- Il progetto si scrive **hyadeOS** ovunque; l'indirizzo GitHub resta `hyadeOSS`.

### Installer
- Nuovo installer `hyadeOS.Setup.2.0.5.exe`. I dati vengono portati dalla vecchia cartella `hyadeOSS` al primo avvio e un sistema rimasto a metà aggiornamento viene riparato.
