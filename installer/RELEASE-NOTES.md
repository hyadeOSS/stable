## hyadeOS 2.1.30

### Changes
- **FreeBSD: Wi-Fi reconnects by itself.** Networks you join are now remembered (up to 10, with their passwords in a file only root can read), and when hyadeOS starts it joins the remembered network with the best signal in range. If you switched the Wi-Fi off in the panel it stays off after a reboot. **After updating, run `sh freebsd/setup-wifi.sh <user> --country IT --regdomain ETSI` again**: the root helper has a new version. Details in `docs/freebsd/WIFI.md`. Nothing changes on Windows, macOS or Linux.

---

## hyadeOS 2.1.30 (italiano)

### Novità
- **FreeBSD: il Wi-Fi si ricollega da solo.** Le reti a cui ti colleghi ora vengono ricordate (fino a 10, con le password in un file leggibile solo da root) e, all'avvio, hyadeOS si collega alla rete ricordata con il segnale migliore tra quelle in zona. Se hai spento il Wi-Fi dal pannello, resta spento anche dopo un riavvio. **Dopo l'aggiornamento riesegui `sh freebsd/setup-wifi.sh <utente> --country IT --regdomain ETSI`**: il programma di root ha una versione nuova. Dettagli in `docs/freebsd/WIFI.md`. Su Windows, macOS e Linux non cambia nulla.

---

