# Scramjet web proxy (browser side)

Used on FreeBSD, where the shell (`surf`) has no Electron `<webview>`: web pages for the Browser app are
loaded in an iframe through Scramjet, which rewrites them in a service worker. The kernel side is the Wisp
server in `lib/web-proxy.js` (`@mercuryworkshop/wisp-js`). These files are copied unchanged from npm.

| File | Package | Version | License | Source |
|---|---|---|---|---|
| `scramjet.js`, `scramjet.wasm` | `@mercuryworkshop/scramjet` | 2.1.0 | AGPL-3.0-only | https://github.com/MercuryWorkshop/scramjet |
| `controller.api.js`, `controller.inject.js`, `controller.sw.js` | `@mercuryworkshop/scramjet-controller` | 0.1.0 | AGPL-3.0-only | https://github.com/MercuryWorkshop/scramjet (`packages/controller`) |
| `libcurl-transport.js` (contains libcurl.js, LGPL-3.0-or-later) | `@mercuryworkshop/libcurl-transport` | 2.0.6 | AGPL-3.0-only | https://github.com/MercuryWorkshop/libcurl-transport |

The AGPL-3.0 applies to these files. Their complete corresponding source is the upstream repository at the
version above; hyadeOS itself is published at https://github.com/hyadeOSS/stable. The owner of hyadeOS
accepted the AGPL for these components. `LICENSE-libcurl-transport.txt` is the license file shipped with
that package.

To update: install the three packages from npm in an empty folder and copy the files above (the build
output is in each package's `dist/`).
