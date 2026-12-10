## hyadeOS 2.1.53

### Changes
- **Silent boot on FreeBSD.** When you switch the computer on you no longer see the boot menu, the FreeBSD logo, the loader and kernel text, the "Starting ..." lines, the `FreeBSD/amd64 (host) (ttyv0)` banner, "Last login" or the message of the day, nor the text of `startx`. The screen stays black until the hyadeOS star appears. Run `sh freebsd/setup-kiosk.sh <user>` again as root to apply it; `--undo` puts every file back. The logo of the computer's own firmware and real errors (a kernel panic) cannot be hidden.

---

## hyadeOS 2.1.53 (italiano)

### Novità
- **Avvio silenzioso su FreeBSD.** Quando accendi il computer non vedi più il menu di avvio, il logo FreeBSD, il testo del loader e del kernel, le righe «Starting ...», il banner `FreeBSD/amd64 (host) (ttyv0)`, «Last login» o il messaggio del giorno, né il testo di `startx`. Lo schermo resta nero finché non compare la stella di hyadeOS. Per applicarlo lancia di nuovo come root `sh freebsd/setup-kiosk.sh <utente>`; con `--undo` ogni file torna com'era. Il logo del firmware del computer e gli errori veri (un kernel panic) non si possono nascondere.

---

## hyadeOS 2.1.52

### Changes
- **A redesigned Control Panel.** Tiles that are on are tinted with your accent colour, a line under the title says how you are connected, the volume slider fills with the accent, the round buttons sit in two tidy rows of four, and a lone last tile takes the full width. Everything works with the keyboard and a screen reader (Tab, Enter, Space), and the Wi-Fi tile says "No Internet" or "Sign-in needed" when that is the case.
- **Changes are real.** If the system refuses a change (power mode, night light, volume), the switch goes back and a notification says so, instead of showing a state that is not true. The volume now has one source of truth, the system, so it matches after a restart. On Linux the Bluetooth tile shows the real state of the radio.
- **Allow Flashing really works.** The switch in Settings > Lab now calls the recovery setting; before, it looked saved but changed nothing.
- **Safer settings file.** `config.json` is written in one step with a copy of the last good version (`config.json.bak`), so a power cut cannot leave half a file; if it is ever unreadable, hyadeOS starts from the copy and keeps the broken file as `config.json.broken`. The Control Panel refuses unknown or wrongly typed settings. The list of wired network adapters lives in one place.

---

## hyadeOS 2.1.52 (italiano)

### Novità
- **Un Pannello di controllo ridisegnato.** I riquadri attivi hanno il colore d'accento, una riga sotto il titolo dice come sei collegato, il cursore del volume si riempie con l'accento, i pulsanti rotondi stanno in due file ordinate da quattro, e un ultimo riquadro rimasto solo occupa tutta la riga. Tutto funziona con la tastiera e con un lettore di schermo (Tab, Invio, Spazio), e il riquadro Wi-Fi dice «Senza Internet» o «Accesso richiesto» quando serve.
- **Le modifiche sono vere.** Se il sistema rifiuta un cambiamento (modalità di alimentazione, luce notturna, volume), l'interruttore torna indietro e una notifica lo dice, invece di mostrare uno stato non vero. Il volume ha ora una sola fonte, il sistema, quindi è uguale anche dopo un riavvio. Su Linux il riquadro Bluetooth mostra lo stato reale della radio.
- **«Consenti flash» funziona davvero.** L'interruttore in Impostazioni > Laboratorio ora chiama l'impostazione di ripristino; prima sembrava salvato ma non cambiava nulla.
- **File delle impostazioni più sicuro.** `config.json` viene scritto in un solo passaggio con una copia dell'ultima versione buona (`config.json.bak`), così un'interruzione di corrente non lascia un file a metà; se un giorno non fosse leggibile, hyadeOS riparte dalla copia e conserva il file rovinato come `config.json.broken`. Il Pannello di controllo rifiuta impostazioni sconosciute o del tipo sbagliato. L'elenco delle schede di rete cablate è in un solo posto.

---

## hyadeOS 2.1.51

### Changes
- **A new Wi-Fi interface, the same in the Control Panel and in Settings.** You can now see that hyadeOS is working: a thin progress bar, a line that says what is happening ("Looking for networks…", "Connecting to X…", "Getting an address…", "Checking the connection…") with the seconds that passed, and the Wi-Fi icon in the taskbar pulses while it works. The row you clicked is locked, so a second click does nothing.
- **Real answers.** A wrong password, a network out of range, no adapter or a slow system each get their own sentence, and a wrong password keeps the password box open. The state says when you are connected but the Internet does not answer, or when the network wants a sign-in page.
- **More in the list.** Signal bars, a lock, "Saved", "Connected" with the IP address, a **Forget** button on remembered networks, **Other network…** for hidden ones, and empty states that say why the list is empty (no adapter, Wi-Fi off, search failed, nothing nearby). Use the arrow keys, Enter and Esc.
- **Safer.** A network name is shown as text and never as page code, which closes a hole in the old Settings page. The old texts that were fixed in English are translated.

---

## hyadeOS 2.1.51 (italiano)

### Novità
- **Una nuova interfaccia Wi-Fi, uguale nel Pannello di controllo e nelle Impostazioni.** Ora si vede che hyadeOS sta lavorando: una barra di avanzamento sottile, una riga che dice cosa succede («Cerco reti…», «Mi collego a X…», «Ottengo un indirizzo…», «Controllo la connessione…») con i secondi trascorsi, e l'icona Wi-Fi nella barra delle applicazioni pulsa mentre lavora. La riga su cui hai cliccato si blocca, quindi un secondo clic non fa nulla.
- **Risposte vere.** Password sbagliata, rete fuori portata, nessuna scheda o sistema lento hanno ciascuno la propria frase, e con la password sbagliata il campo resta aperto. Lo stato dice quando sei collegato ma Internet non risponde, o quando la rete chiede una pagina di accesso.
- **Più cose nell'elenco.** Barre del segnale, lucchetto, «Salvata», «Connesso» con l'indirizzo IP, un pulsante **Dimentica** sulle reti ricordate, **Altra rete…** per quelle nascoste, e stati vuoti che dicono perché l'elenco è vuoto (nessuna scheda, Wi-Fi spento, ricerca fallita, niente nelle vicinanze). Si usa con le frecce, Invio ed Esc.
- **Più sicuro.** Il nome di una rete è mostrato come testo e mai come codice della pagina, il che chiude una falla della vecchia pagina Impostazioni. I vecchi testi fissi in inglese sono tradotti.

---

## hyadeOS 2.1.50

### Changes
- **The Wi-Fi comes back by itself.** A link watcher now looks at the connection every 15 seconds. If the link drops and you did not turn Wi-Fi off or disconnect on purpose, hyadeOS joins the best remembered network again, waiting 3 seconds, then 20 seconds, 1, 2 and 5 minutes after each failed try. The same watcher does the join at start, replacing the old fixed three tries. It stops trying when nothing is remembered or the adapter is off, until you connect again. On Linux, Windows and macOS the system rejoins by itself, so the watcher only looks.
- **Connected is not the same as online.** While connected, hyadeOS asks `api.github.com` (the host the updater already uses) every two minutes whether the Internet answers, and the state says online, no Internet, or a login page (captive portal). Set `network.internetCheck` to `false` in `config.json` to turn it off.
- **Lighter checks.** The desktop's "is the kernel alive" check now uses the small health route instead of the quick-settings route, and reading quick settings no longer changes anything.

---

## hyadeOS 2.1.50 (italiano)

### Novità
- **Il Wi-Fi torna da solo.** Un sorvegliante controlla il collegamento ogni 15 secondi. Se cade e non hai spento il Wi-Fi o ti sei disconnesso apposta, hyadeOS si riconnette alla migliore rete ricordata, aspettando 3 secondi, poi 20 secondi, 1, 2 e 5 minuti dopo ogni tentativo fallito. Lo stesso sorvegliante fa la connessione all'avvio, al posto dei tre tentativi fissi di prima. Smette di provare se non c'è nessuna rete ricordata o la scheda è spenta, finché non ti connetti di nuovo. Su Linux, Windows e macOS è il sistema a riconnettersi, quindi il sorvegliante si limita a guardare.
- **Collegato non vuol dire online.** Mentre sei collegato, hyadeOS chiede ogni due minuti a `api.github.com` (lo stesso host dell'aggiornatore) se Internet risponde, e lo stato dice online, niente Internet, oppure pagina di accesso (captive portal). Metti `network.internetCheck` a `false` in `config.json` per spegnerlo.
- **Controlli più leggeri.** Il controllo "il kernel è vivo?" del desktop usa ora la piccola rotta di salute invece di quella delle impostazioni rapide, e leggere le impostazioni rapide non cambia più nulla.

---

## hyadeOS 2.1.49

### Changes
- **One Wi-Fi manager on every system.** Linux, Windows and macOS now use the same Wi-Fi manager that FreeBSD got in 2.1.43. Only one Wi-Fi operation runs at a time, so a scan and a connect can no longer break each other. Every command has a time limit and a failure says why (wrong password, not in range, no adapter, took too long) instead of showing an empty list. On Linux a password can hold any character (`$ ; & " '`) and a network name with a `:` is read whole. On macOS the Wi-Fi adapter is looked up instead of assumed to be `en0`. The control panel no longer runs a system command every time it checks the Wi-Fi status. A name or password the radio would not accept is refused up front.
- **Not tried on real machines.** Linux, Windows and macOS are covered by tests that feed the drivers with the text the real tools print, not by a run on each system. Please try Wi-Fi on Windows (scan, join with a password, join a remembered network, turn off and on) before relying on it.

---

## hyadeOS 2.1.49 (italiano)

### Novità
- **Un solo gestore Wi-Fi su ogni sistema.** Linux, Windows e macOS usano ora lo stesso gestore Wi-Fi che FreeBSD ha avuto dalla 2.1.43. Si esegue una sola operazione Wi-Fi alla volta, quindi una scansione e una connessione non possono più rompersi a vicenda. Ogni comando ha un limite di tempo e un errore dice il motivo (password sbagliata, rete fuori portata, nessuna scheda, troppo lento) invece di mostrare una lista vuota. Su Linux la password può contenere qualsiasi carattere (`$ ; & " '`) e un nome di rete con `:` si legge per intero. Su macOS la scheda Wi-Fi viene cercata invece di essere data per `en0`. Il pannello di controllo non lancia più un comando di sistema a ogni controllo dello stato del Wi-Fi. Un nome o una password che la scheda non accetterebbe viene rifiutato subito.
- **Non provato su macchine vere.** Linux, Windows e macOS sono coperti da test che danno ai driver il testo che stampano gli strumenti veri, non da una prova su ogni sistema. Prova il Wi-Fi su Windows (scansione, connessione con password, rete già conosciuta, spegni e riaccendi) prima di fidartene.

---

## hyadeOS 2.1.48

### Fixes
- **Links that open a new window now open a new tab in the Browser.** On the FreeBSD shell, a link that asked for a new window (`target="_blank"`, or a page that calls `window.open`) opened a real window outside the Browser, and that window could not load the page. It now opens a new tab in the Browser app.

---

## hyadeOS 2.1.48 (italiano)

### Correzioni
- **I link che aprono una nuova finestra ora aprono una nuova scheda nel Browser.** Sulla shell FreeBSD, un link che chiedeva una nuova finestra (`target="_blank"`, oppure una pagina che usa `window.open`) apriva una finestra vera fuori dal Browser, e quella finestra non riusciva a caricare la pagina. Ora si apre una nuova scheda nell'app Browser.

---

## hyadeOS 2.1.47

### Fixes
- **The first-start flight shows on more computers.** On a computer without a graphics card (a virtual machine, some old laptops) the screens of the first start used to skip the flight between steps, because the automatic "reduce motion" counted as a request to turn it off. Now only a real request for less motion turns it off. On a slow computer the flight uses fewer stars, and if the frames still come too slowly it stops by itself and the next screens start in light mode.

---

## hyadeOS 2.1.47 (italiano)

### Correzioni
- **Il volo del primo avvio si vede su più computer.** Su un computer senza scheda grafica (una macchina virtuale, alcuni portatili vecchi) le schermate del primo avvio saltavano il volo tra i passi, perché la riduzione automatica del movimento contava come una richiesta di spegnerlo. Ora lo spegne solo una richiesta vera di meno movimento. Su un computer lento il volo usa meno stelle e, se i fotogrammi arrivano comunque troppo lenti, si ferma da solo e le schermate dopo partono in modalità leggera.

---

## hyadeOS 2.1.46

### Fixes
- **The task bar no longer jumps up.** Closing a browser tab with Ctrl+W while its page was still loading could push the whole desktop up, taking the task bar with it, until you reloaded the desktop. The desktop now puts itself back in place whenever something scrolls it.

---

## hyadeOS 2.1.46 (italiano)

### Correzioni
- **La barra delle applicazioni non salta più in alto.** Chiudere una scheda del browser con Ctrl+W mentre la pagina stava ancora caricando poteva spingere in alto tutto il desktop, e la barra con lui, finché non lo ricaricavi. Ora il desktop torna al suo posto ogni volta che qualcosa lo fa scorrere.

---

## hyadeOS 2.1.45

### Changes
- **A sharp startup logo and a new startup animation.** The logo on the startup screen was a 64-pixel picture stretched to about 150, so it looked blurry and blocky. It is now a vector drawing (and the PNG version is 512 pixels). The old "pulse" animation is replaced by **Stars gather**, the new default: the three stars arrive out of the dark, settle into place, and a soft ring leaves them now and then until the system is ready. It only moves opacity and position, so it stays smooth on a computer without a graphics card. A saved choice of "Pulse" plays the new one; Fade, Zoom and Orbit are unchanged (Settings > Functions Lab > Boot animation). A logo of your own still appears with a fade.
- **A completely new first-start (OOBE) look.** Calmer and lighter: one screen at a time at the centre, thin elegant titles instead of giant capitals, no dark cards at all (the words float in the sky), a pill button with a soft glow and a Back button, and a row of connected stars at the top that shows where you are. Going from one screen to the next is now a **flight through a 3D starfield**, from star to star (Back flies back). The welcome screen ends with the three stars gathering, the greeting in many languages and a "Get started" button. It is still light on computers without a graphics card.

---

## hyadeOS 2.1.45 (italiano)

### Novità
- **Un logo di avvio nitido e una nuova animazione.** Il logo della schermata di avvio era un'immagine di 64 pixel allargata fino a circa 150, quindi sgranata. Ora è un disegno vettoriale (e la versione PNG è di 512 pixel). La vecchia animazione "pulsazione" è sostituita da **Le stelle si riuniscono**, la nuova predefinita: le tre stelle arrivano dal buio, si posano al loro posto e ogni tanto un anello leggero si allontana da loro finché il sistema è pronto. Muove solo trasparenza e posizione, quindi resta fluida anche su un computer senza scheda grafica. Chi aveva scelto "Pulsazione" vede la nuova; Dissolvenza, Zoom e Orbita non cambiano (Impostazioni > Functions Lab > Animazione di avvio). Un logo personalizzato compare ancora con una dissolvenza.
- **Un aspetto completamente nuovo per il primo avvio (OOBE).** Più calmo e leggero: una schermata alla volta al centro, titoli sottili ed eleganti invece dei giganti in maiuscolo, niente più schede scure (le parole fluttuano nel cielo), un pulsante a pillola con un bagliore leggero e il tasto Indietro, e una fila di stelle collegate in alto che mostra a che punto sei. Passare da una schermata all'altra è ora un **volo in un cielo stellato 3D**, da stella a stella (Indietro vola all'indietro). La schermata di benvenuto si chiude con le tre stelle che si riuniscono, il saluto in tante lingue e il pulsante "Inizia". Resta leggero sui computer senza scheda grafica.

---

## hyadeOS 2.1.44

### Changes
- **A light welcome screen.** On a computer that draws without a graphics card (a virtual machine, for example) the welcome animation and the first-run screens crawled. The intro is now drawn on one canvas instead of 750 separate elements, it measures its own speed and uses fewer stars when it is slow, and the blur, glass and always-turning effects are left out in that case. The look and the timing are the same on a normal computer. If you ask for reduced motion, the intro is skipped and the final screen shows at once. The two screenshots on these screens are now 78 KB and 9 KB WebP files instead of 3.4 MB and 0.5 MB PNGs.

---

## hyadeOS 2.1.44 (italiano)

### Novità
- **Una schermata di benvenuto leggera.** Su un computer che disegna senza scheda grafica (una macchina virtuale, per esempio) l'animazione di benvenuto e le schermate del primo avvio andavano a scatti. L'intro ora è disegnata su un solo canvas invece di 750 elementi separati, misura la propria velocità e usa meno stelle se è lenta, e in quel caso le sfocature, il vetro e gli effetti sempre in movimento vengono tolti. L'aspetto e i tempi restano gli stessi su un computer normale. Se chiedi meno movimento, l'intro viene saltata e si vede subito la schermata finale. I due screenshot di queste schermate sono ora file WebP da 78 KB e 9 KB invece di PNG da 3,4 MB e 0,5 MB.

---

## hyadeOS 2.1.43

### Changes
- **FreeBSD: a network manager for Wi-Fi (step 1 of 5).** Everything that touches the radio now goes through one queue in the kernel: a scan, a connect and the reconnect at start can no longer run over each other (that was behind the empty network lists and the "kill EPERM" notification). A failed scan is reported as an error with a code and a message instead of an empty list, and the last list is kept. New routes under `/api/network/` give the state (also as a live stream), the remembered networks, disconnect and forget; the existing Wi-Fi routes use the same manager. A wrong password is now answered with 422 and a network that needs a password with 409. An adapter plugged in after the start is found without restarting.
- **The Wi-Fi helper is version 4** (`list` and `disconnect`). After updating, run `sh freebsd/setup-wifi.sh <user> --country IT --regdomain ETSI` again, or the Wi-Fi panel asks for it.
- The panel itself does not change yet (next steps); Linux, Windows and macOS are not touched.

---

## hyadeOS 2.1.43 (italiano)

### Novità
- **FreeBSD: un gestore di rete per il Wi-Fi (passo 1 di 5).** Tutto ciò che tocca la scheda radio passa ora da una sola coda nel kernel: una scansione, una connessione e la riconnessione all'avvio non possono più sovrapporsi (era la causa delle liste di reti vuote e della notifica "kill EPERM"). Una scansione fallita è segnalata come errore con un codice e un messaggio, non come lista vuota, e l'ultima lista resta. Nuove rotte sotto `/api/network/` danno lo stato (anche in diretta), le reti salvate, disconnetti e dimentica; le rotte Wi-Fi esistenti usano lo stesso gestore. Una password sbagliata riceve 422 e una rete che richiede la password 409. Una scheda collegata dopo l'avvio viene trovata senza riavviare.
- **L'helper del Wi-Fi è alla versione 4** (`list` e `disconnect`). Dopo l'aggiornamento rilancia `sh freebsd/setup-wifi.sh <utente> --country IT --regdomain ETSI`, altrimenti il pannello Wi-Fi te lo chiede.
- Il pannello non cambia ancora (prossimi passi); Linux, Windows e macOS non sono toccati.

---

## hyadeOS 2.1.42

### Fixes
- **FreeBSD: pictures now load in the web proxy and in the Browser tabs.** The pictures that showed as question marks were never drawn wrong: the proxy engine failed with "Internal Service Worker Error: DataCloneError" for everything it does not rewrite (pictures, fonts, downloads, answers to `fetch()`), because the WebKit of the shell cannot pass a stream between the page and the service worker. The engine now reads those bodies as bytes when the browser cannot transfer streams; other browsers keep streaming. Reproduced in Chromium with the same error and checked after the fix.
- **FreeBSD: a slow Wi-Fi call no longer shows "kill EPERM".** The Wi-Fi helper runs as root, so when a call outlasted its time limit the kernel could not stop it and showed that error. It is now reported as a timeout ("The Wi-Fi took too long to answer"), the scan may take up to 60 s and other calls 30 s, which a radio that has to be rebuilt needs.
- **FreeBSD: the proxy test page says what came back.** The Images button now also shows the status, type, size, first bytes and error text for each picture, and `/~/test.html?pic=ADDRESS` tests your own pictures.

Nothing changes on other systems.

---

## hyadeOS 2.1.42 (italiano)

### Correzioni
- **FreeBSD: le immagini ora si caricano nel proxy web e nelle schede del Browser.** Le immagini che comparivano come punti di domanda non erano disegnate male: il motore del proxy andava in errore ("Internal Service Worker Error: DataCloneError") per tutto ciò che non riscrive (immagini, caratteri, download, risposte di `fetch()`), perché il WebKit della shell non riesce a passare uno stream tra la pagina e il service worker. Ora il motore legge quei contenuti come byte quando il browser non può trasferire gli stream; gli altri browser continuano a usare lo stream. Riprodotto in Chromium con lo stesso errore e verificato dopo la correzione.
- **FreeBSD: una chiamata Wi-Fi lenta non mostra più "kill EPERM".** L'helper del Wi-Fi gira come root, quindi quando una chiamata superava il tempo massimo il kernel non poteva fermarla e mostrava quell'errore. Ora è segnalata come tempo scaduto ("Il Wi-Fi ci ha messo troppo a rispondere"), la scansione può durare fino a 60 s e le altre chiamate 30 s, quanto serve a una scheda che va ricostruita.
- **FreeBSD: la pagina di prova del proxy dice cosa è arrivato.** Il pulsante Images mostra ora anche stato, tipo, dimensione, primi byte e testo dell'errore per ogni immagine, e `/~/test.html?pic=INDIRIZZO` prova le tue immagini.

Sugli altri sistemi non cambia nulla.

---

## hyadeOS 2.1.40

### Changes
- **FreeBSD: a check for pictures on the proxy test page.** Pages in the Browser tabs arrive with their text but their pictures show as question marks on the test laptop. The same pipeline carries pictures in Chromium, so `/~/test.html` now lists which image formats the shell decodes (png, gif, webp, svg) and has an **Images** button that opens three real pictures through the proxy and reports whether each arrives or is broken. It changes nothing for users; it is there to find the cause. Nothing changes on Windows, macOS or Linux.

---

## hyadeOS 2.1.40 (italiano)

### Novità
- **FreeBSD: un controllo delle immagini nella pagina di prova del proxy.** Sul portatile di prova le pagine nelle schede del Browser arrivano con il testo ma le immagini compaiono come punti di domanda. Con Chromium la stessa catena porta le immagini, quindi `/~/test.html` ora elenca quali formati di immagine la shell decodifica (png, gif, webp, svg) e ha un pulsante **Images** che apre tre immagini vere attraverso il proxy e dice se ciascuna arriva o è rotta. Per gli utenti non cambia nulla: serve a trovare la causa. Su Windows, macOS e Linux non cambia nulla.
## hyadeOS 2.1.39

### Changes
- **FreeBSD Wi-Fi: the list of networks is no longer empty when the radio is stuck.** On the Atheros radio of the test laptop the interface could sit on one channel with "no carrier" and `scan` returned nothing for good. The helper now treats a scan with no network at all, on an interface that is neither joined nor being joined, as that state: it rebuilds the interface (the same as switching the radio off and on) and scans once more.
- **Reconnect at start is tried three times** (3 s, 20 s and 60 s after the kernel starts), because the radio is not always ready right after boot.
- **Remembered networks are kept for good**: the limit of 10 is gone; a network stays until you forget it.
- **Run the Wi-Fi setup again after this update** (`sh freebsd/setup-wifi.sh <user> --country IT --regdomain ETSI`, as root): the helper has a new version (3) and the panel asks for it. Nothing changes on Windows, macOS or Linux.

---

## hyadeOS 2.1.39 (italiano)

### Novità
- **Wi‑Fi su FreeBSD: l'elenco delle reti non resta più vuoto quando il radio si blocca.** Sul radio Atheros del portatile di prova l'interfaccia poteva restare su un canale con "no carrier" e `scan` non restituiva niente per sempre. L'helper ora considera quel caso una ricerca senza nessuna rete, su un'interfaccia né collegata né in collegamento: ricrea l'interfaccia (come spegnere e riaccendere il radio) e cerca una seconda volta.
- **La riconnessione all'avvio viene provata tre volte** (3 s, 20 s e 60 s dopo l'avvio del kernel), perché subito dopo l'avvio il radio non è sempre pronto.
- **Le reti ricordate restano per sempre**: il limite di 10 non c'è più; una rete resta finché non la dimentichi tu.
- **Dopo questo aggiornamento esegui di nuovo la configurazione Wi‑Fi** (`sh freebsd/setup-wifi.sh <utente> --country IT --regdomain ETSI`, come root): l'helper ha una nuova versione (3) e il pannello te lo chiede. Su Windows, macOS e Linux non cambia nulla.

---

