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

