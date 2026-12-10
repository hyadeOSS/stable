## hyadeOS 2.1.54

### Changes
- **The hyadeOS star instead of the FreeBSD logo at start-up.** On FreeBSD, `setup-kiosk.sh` now installs a hyadeOS picture (`/boot/images/hyadeos-splash.png`) and points `splash=` and `shutdown_splash=` at it, so the logo that appears while the system starts is the star, not FreeBSD's. Run `sh freebsd/setup-kiosk.sh <user>` again as root; `--undo` removes the picture and puts the files back.
- **Docs: a pool name that is no longer there.** If the boot prints `cannot import 'zroot'`, the pool cache remembers an old name; the steps to fix it safely (without touching `zfs_load`) are in `docs/freebsd/KIOSK.md`.

---

## hyadeOS 2.1.54 (italiano)

### Novità
- **La stella di hyadeOS al posto del logo FreeBSD all'avvio.** Su FreeBSD, `setup-kiosk.sh` ora installa un'immagine di hyadeOS (`/boot/images/hyadeos-splash.png`) e la indica in `splash=` e `shutdown_splash=`: il logo che compare mentre il sistema parte è la stella, non quello di FreeBSD. Rilancia come root `sh freebsd/setup-kiosk.sh <utente>`; con `--undo` l'immagine viene tolta e i file tornano com'erano.
- **Documentazione: un nome di pool che non esiste più.** Se all'avvio compare `cannot import 'zroot'`, la cache dei pool ricorda un nome vecchio; i passi per correggerla in sicurezza (senza toccare `zfs_load`) sono in `docs/freebsd/KIOSK.md`.

---

