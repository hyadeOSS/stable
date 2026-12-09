## hyadeOS 2.1.31

### Changes
- **FreeBSD: the Wi-Fi list is no longer empty after switching the Wi-Fi off and on.** Switching the radio off in the panel only took the interface down, and switching it on brought it up again; on the Atheros card that left the driver unable to scan, so no network showed up until you recreated the interface by hand. Off now removes the interface and on creates it again (if you are already connected, nothing is touched). **After updating, run `sh freebsd/setup-wifi.sh <user> --country IT --regdomain ETSI` again** to copy the fixed root helper. Nothing changes on Windows, macOS or Linux.

---

## hyadeOS 2.1.31 (italiano)

### Novità
- **FreeBSD: l'elenco delle reti Wi-Fi non resta più vuoto dopo aver spento e riacceso il Wi-Fi.** Spegnere la radio dal pannello metteva solo l'interfaccia "giù" e riaccenderla la rimetteva "su": con la scheda Atheros il driver smetteva di cercare e non compariva nessuna rete finché non si ricreava l'interfaccia a mano. Ora spegnere toglie l'interfaccia e accendere la crea di nuovo (se sei già collegato, non tocca nulla). **Dopo l'aggiornamento riesegui `sh freebsd/setup-wifi.sh <utente> --country IT --regdomain ETSI`** per copiare il programma di root corretto. Su Windows, macOS e Linux non cambia nulla.

---

