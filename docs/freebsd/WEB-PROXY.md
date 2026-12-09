# Web pages in the FreeBSD shell (Scramjet proxy, test stage)

The Browser app shows pages with Electron's `<webview>`, which the FreeBSD shell (`surf`, see
`SHELL-CHECK.md`) does not have. The way chosen to keep every tab **inside the hyadeOS browser** is a
proxy: pages are loaded in an iframe and rewritten by [Scramjet](https://github.com/MercuryWorkshop/scramjet)
in a service worker. This stage only adds the proxy and a test page; the Browser app does not use it yet.

## Try it

On FreeBSD the proxy is on by default (`HYADEOS_WEB_PROXY=0` turns it off, `=1` turns it on elsewhere).
After updating and restarting the service, from another console as the hyadeOS user:

```sh
DISPLAY=:0 surf http://127.0.0.1:3000/~/test.html
```

The log starts with a diagnostic: the engine, whether the three scripts loaded (`$scramjet`,
`$scramjetController`, `LibcurlTransport`), any script error with file and line, the engine features that
are missing, and whether `scramjet.wasm` compiles. If a page does not open, photograph that part.

Type an address and press Enter (it starts on `https://example.com/`). The log shows the time of each
step and `page loaded in N ms`. Try a few sites: a plain one, a news site, a search page.

## How it fits together

- **Browser side**, in `desktop/assets/vendor/scramjet/` (files from npm, unchanged, licenses in its
  `README.md`): the rewriter and the controller, plus a libcurl transport.
- **Service worker** at `/~/sw.js`, scope `/~/` only (the rest of the desktop is not touched).
- **Kernel side**, `lib/web-proxy.js`: the service worker route, the test page `/~/test.html`, and a Wisp
  server (`@mercuryworkshop/wisp-js`) on the WebSocket `/wisp/`. Wisp forwards the TCP connections the
  page asks for.

## What the Wisp server allows

It lets a page make the machine open connections, so it is narrow: only for a logged-in session and from
the same origin; TCP only; ports 80 and 443 only; public addresses only (no loopback, no home network);
at most 100 streams per connection. Tested in `test/web-proxy.test.js`.

## Licenses

Scramjet, its controller and the libcurl transport are **AGPL-3.0**, wisp-js is LGPL-3.0, libcurl.js is
LGPL-3.0. The owner of hyadeOS accepted the AGPL for these components. hyadeOS itself is still ISC; its
`package.json` and license text have not been changed.

## Not done yet

Tabs, the address bar, back/forward/reload and the extensions of the Browser app are not connected to
this; sites with heavy scripts may not work; speed on the test laptop is unknown (that is what the test
page measures).
