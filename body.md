## Cosa cambia
Il motore Scramjet non partiva in `surf` (shell FreeBSD): `scramjet.js` usava la sintassi regex `(?i:url)`, che quel WebKit rifiuta (`SyntaxError: Invalid regular expression: unrecognized character after (?`). Le due espressioni sono ora `[uU][rR][lL]` (equivalenti), applicate con `tools/patch-scramjet.js`. Modifica dichiarata nel README di `vendor/scramjet` (AGPL).

- Nuovo test: nessun gruppo con modificatori nei file vendor; la patch è idempotente e mantiene il significato.
- Versione 2.1.36, note EN/IT.
- Nessun cambio su Windows, macOS, Linux.

## Verifica
`npm test` (261 ok, 0 falliti), check-version, check-locales, list-routes; e2e Chromium con sito finto ok. Non provato in `surf` (WebKit non disponibile qui): altri errori del motore potrebbero emergere.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01LRSG55SrX19yFJLTHNKVPa
