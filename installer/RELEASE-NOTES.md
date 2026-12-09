## hyadeOS 2.1.34

### Changes
- **Fix: the Updater could not download 2.1.33.** The 2.1.33 package contained a symbolic link (`node_modules/.bin/wisp-js-server`), which the Updater refuses for safety ("Update entry is not a regular file"). The download stopped before anything was applied, so nothing was changed on your system. The link is gone, and a test now fails if any symbolic link is committed. Nothing changes on Windows, macOS or Linux.

---

## hyadeOS 2.1.34 (italiano)

### Novità
- **Correzione: l'Updater non riusciva a scaricare la 2.1.33.** Il pacchetto 2.1.33 conteneva un collegamento simbolico (`node_modules/.bin/wisp-js-server`), che l'Updater rifiuta per sicurezza ("Update entry is not a regular file"). Il download si è fermato prima di applicare qualsiasi cosa, quindi il tuo sistema non è stato modificato. Il collegamento è stato tolto e ora un test fallisce se ne viene committato uno. Su Windows, macOS e Linux non cambia nulla.

---

