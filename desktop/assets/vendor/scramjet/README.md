# Scramjet web proxy (browser side)

Used on FreeBSD, where the shell (`surf`) has no Electron `<webview>`: web pages for the Browser app are
loaded in an iframe through Scramjet, which rewrites them in a service worker. The kernel side is the Wisp
server in `lib/web-proxy.js` (`@mercuryworkshop/wisp-js`). These files are copied unchanged from npm.

| File | Package | Version | License | Source |
|---|---|---|---|---|
| `scramjet.js` (**modified**, see below), `scramjet.wasm` | `@mercuryworkshop/scramjet` | 2.1.0 | AGPL-3.0-only | https://github.com/MercuryWorkshop/scramjet |
| `controller.api.js` (**modified**, see below), `controller.inject.js`, `controller.sw.js` | `@mercuryworkshop/scramjet-controller` | 0.1.0 | AGPL-3.0-only | https://github.com/MercuryWorkshop/scramjet (`packages/controller`) |
| `libcurl-transport.js` (contains libcurl.js, LGPL-3.0-or-later) | `@mercuryworkshop/libcurl-transport` | 2.0.6 | AGPL-3.0-only | https://github.com/MercuryWorkshop/libcurl-transport |

**Modification of `scramjet.js`** (stated here as the AGPL requires): two regular expressions use the
2025 "modifiers" syntax `(?i:url)`, which the WebKit of the FreeBSD shell rejects (`SyntaxError: Invalid
regular expression: unrecognized character after (?`), so the whole script did not run. They were changed
to the equivalent `[uU][rR][lL]` with `tools/patch-scramjet.js`.

**Modification of `controller.api.js`** (same tool, same reason): the WebKit of the FreeBSD shell cannot transfer a
`ReadableStream` with `postMessage` (`DataCloneError: The object can not be cloned.`), so every response that
Scramjet does not rewrite (pictures, fonts, downloads, answers to `fetch()`) failed with "Internal Service
Worker Error" while text pages loaded. The controller now tests once whether streams can be transferred and,
if not, reads the body into an `ArrayBuffer` before handing it over; browsers that can transfer streams are
unchanged. Nothing else was changed.

The AGPL-3.0 applies to these files. Their complete corresponding source is the upstream repository at the
version above; hyadeOS itself is published at https://github.com/hyadeOSS/stable. The owner of hyadeOS
accepted the AGPL for these components. `LICENSE-libcurl-transport.txt` is the license file shipped with
that package.

To update: install the three packages from npm in an empty folder, copy the files above (the build
output is in each package's `dist/`), then run `node tools/patch-scramjet.js` on the copied `scramjet.js` (it also patches `controller.api.js` next to it)
(`test/web-proxy.test.js` fails if a regex modifier group is left in any of these files).
