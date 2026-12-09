# hyadeOS su FreeBSD: guida per tutti

hyadeOS su FreeBSD è un sistema piccolo e chiuso: il computer si accende, entra da solo e mostra il desktop
di hyadeOS a tutto schermo. Dietro non c'è nessun altro desktop. Questa pagina spiega in parole semplici
cosa si può fare, come avviarlo e cosa fare quando qualcosa non va. I dettagli stanno nelle altre pagine di
`docs/freebsd/` (elencate in fondo; sono in inglese).

> Stato: funziona su un Acer Aspire V5-57x (Legacy/BIOS, SSD interno) e su una macchina virtuale VirtualBox
> (FreeBSD 15.2-RC2). **Non** è un prodotto finito: vedi "Cosa non è ancora provato".

## Cosa funziona

- Avvio da chiavetta USB o macchina virtuale, direttamente nel login e nel desktop di hyadeOS.
- Le app di hyadeOS (File, Note, Store, Impostazioni, ...), volume, spegnimento e riavvio.
- **Wi‑Fi**: elenco delle reti, collegamento con un clic, reti ricordate, riconnessione dopo il riavvio
  (serve una configurazione una tantum, sotto).
- **Browser**: le schede si aprono dentro hyadeOS, mai in una finestra a parte (dalla 2.1.38).
- **Aggiornamenti** da Impostazioni > Aggiornamenti, come su ogni altro sistema.
- Installazione sul disco interno del computer (script, vedi `INSTALL-TO-DISK.md`).

## Cosa non è ancora provato

- L'installazione su un vero disco interno e l'avvio in modalità UEFI (lo script esiste ed è provato solo con
  comandi finti).
- Reti Wi‑Fi con password WPA sull'Atheros AR9462 del portatile di prova; WPA3, aziendali e reti nascoste non
  sono gestite.
- Bluetooth e batteria su hardware vero.
- Nel Browser: zoom, cerca nella pagina, controlli multimediali della scheda, estensioni e icone dei siti non
  ci sono ancora; alcuni siti pesanti possono essere lenti o non funzionare. Le pagine su `localhost` e sulla
  rete di casa sono bloccate di proposito.

## Cosa serve

- Un PC a 64 bit (Intel/AMD). Provato: avvio Legacy/BIOS.
- **RAM**: 1 GB è il minimo, 2 GB vanno comodi (misurato: il desktop circa 515 MB, una pagina pesante come
  GitHub circa 800 MB). Quando la memoria scarseggia si usa lo swap; l'installazione ne crea 4 GB.
- Un cavo di rete o una scheda Wi‑Fi supportata da FreeBSD.
- Una chiavetta USB con l'immagine di hyadeOS, oppure una macchina virtuale (`TRY-ON-A-VM.md`).

## Avviarlo

1. Accendi il computer dalla chiavetta (il tasto del menu di avvio dipende dal computer: F12, Esc, F2...).
2. Compare la stella, poi il login di hyadeOS. La prima volta crea il tuo account e la password.
3. Per tenerlo sul computer, installalo sul disco interno con `INSTALL-TO-DISK.md`. **Cancella tutto il
   disco** che scegli; prova prima con `--dry-run`.

Tasti della console: **Alt+F2** (e F3...) apre un login a testo, **Alt+F1** torna al desktop. Servono per
riparare. Sulla console, `su -` ti dà root.

## Wi‑Fi

La prima volta, come root, esegui una volta la configurazione (`<utente>` è l'utente che fa girare hyadeOS,
per esempio `davide`):

```sh
sh freebsd/setup-wifi.sh <utente> --country IT --regdomain ETSI
```

Poi usa il pannello Wi‑Fi come sempre. Le reti a cui ti colleghi vengono ricordate e ricollegate dopo il
riavvio. Ripeti la configurazione dopo un aggiornamento che cambia `freebsd/hyadeos-wifi.sh` (lo dice il
pannello). Dettagli in `WIFI.md`.

## Il Browser

Apri l'app Browser e scrivi un indirizzo o una ricerca. Ogni scheda è una pagina del proxy di hyadeOS: la
pagina web viene scaricata dal computer e mostrata dentro la scheda, quindi niente si apre fuori da hyadeOS.
La prima pagina dopo l'avvio impiega qualche secondo, perché parte il motore. Indietro, avanti, ricarica e
stop funzionano come al solito.

Deve essere installato il pacchetto `gstreamer1-plugins-good`: senza, il motore web andava in crash sulle
pagine che usano contenuti multimediali (GitHub sì). `pkg install gstreamer1-plugins-good` risolve.
Dettagli in `WEB-PROXY.md`.

## Aggiornare

Impostazioni > Aggiornamenti. Il kernel riparte da solo. Se è cambiata una parte specifica di FreeBSD
(l'helper del Wi‑Fi), le note di rilascio dicono cosa rieseguire.

## Memoria e swap

`swapinfo -h` mostra lo swap. Un sistema installato con lo script ha una partizione di swap da 4 GB. Una
chiavetta senza swap può averne uno per una prova (come root):
`zfs create -V 2g -o org.freebsd:swap=on -o compression=off -o sync=disabled <pool>/swap` poi
`swapon /dev/zvol/<pool>/swap` (non resta dopo il riavvio). Lo swap su chiavetta è lento e la consuma.

## Quando qualcosa non va

| Cosa vedi | Cosa fare |
|---|---|
| Schermo nero o console a testo dopo l'avvio | Alt+F2, entra, come root `sh freebsd/setup-kiosk.sh --undo <utente>`, poi manda cosa hai visto (`KIOSK.md`) |
| "Wi‑Fi needs a one-time setup" nel pannello | Esegui la configurazione Wi‑Fi qui sopra |
| L'elenco delle reti è vuoto dopo aver spento e riacceso il Wi‑Fi | Aggiorna alla 2.1.31 o successiva ed esegui di nuovo la configurazione Wi‑Fi |
| Il browser si chiude quando si apre una pagina | Installa `gstreamer1-plugins-good` e riavvia |
| Una scheda del browser resta vuota | Ricaricala; se resta vuota, manda la fine di `/var/log/hyadeos.log` e una foto |
| `EADDRINUSE` avviando il kernel a mano | Una vecchia copia è ancora viva: `pkill -f "node server.js"` |
| `git` dice "dubious ownership" | Eseguilo come utente normale, non root: `su <utente> -c 'cd ~/hyadeos && git pull'` |
| Spegni o Riavvia dicono "this account may not turn the computer off" | Metti l'utente nel gruppo `operator`: `pw groupmod operator -m <utente>` |

## Buone abitudini

- Scegli una password forte per l'account e per il Wi‑Fi, e non pubblicare mai una foto in cui si vedono.
- Un'immagine del sistema fatta da un computer che ha il tuo account **contiene quell'account**: puliscila
  prima di darla a qualcuno.
- Tieni funzionante il secondo login da console (Alt+F2): è il modo per riparare il sistema.

## Le altre pagine

`ROADMAP.md` (dove stiamo andando), `TRY-ON-A-VM.md`, `KIOSK.md` e `AUTOSTART.md` (come parte), `WIFI.md`,
`WEB-PROXY.md` e `SHELL-CHECK.md` (il browser), `INSTALL-TO-DISK.md`, `SYSTEM-CALLS.md` (cosa chiede il
kernel a FreeBSD).
