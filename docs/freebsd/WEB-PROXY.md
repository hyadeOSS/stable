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

## The Browser app's tabs (2.1.38)

Where there is no `<webview>` (the FreeBSD shell), each tab of the Browser app is a frame of one helper page,
`/~/hub.html` (`desktop/sj-hub.html`), which starts the engine once and keeps one frame per tab. In
`desktop/com.hyadeos.desktop.html`, `createProxyView()` gives each tab a stand-in for the `<webview>` element
(`src`, `canGoBack`, `goBack`, `reload`, `stop` and the events the app listens to), so the address bar, tab
titles, back/forward/reload work without changes elsewhere. The hub finds out what the page did by looking
at its frame (on `load` and every 0.4 s): the address (the engine's `/~/sj/<id>/<id>/<encoded url>` is
decoded, its private `$io` parameter dropped), the title and whether it is loading. Back/forward use a
history list kept by the hub. Our own pages (the browser home) open directly, only `http(s)` pages of other
sites go through the proxy. `?proxy` on the desktop URL forces this on a machine that has `<webview>`
(for tests). The pages under `/~/` get a `connect-src` that also allows `data:` and `blob:`, which the
engine uses for its WebAssembly (`proxyCsp` in `lib/web-proxy.js`).

If the kernel does not serve the hub (proxy off), the desktop falls back to `<webview>` as before.

## Pictures that show as question marks

Reported on the test laptop: pages come with their text and layout but their pictures are broken. With Chromium
the same pipeline carries pictures, `<picture>`, lazy images, CSS and CSS backgrounds (checked with a local
site), so the cause is in the shell's WebKit or in the real sites. `/~/test.html` now lists which image
formats the engine decodes (png, gif, webp, svg, from inline data) and has an **Images** button that opens
three real pictures through the proxy and says for each if it arrives, its type and size, or is broken.
From 2.1.41 it also repeats each request through the proxy and prints the status code, the type, the size,
the first bytes and, when the answer is text, the start of that text (an error page shows its error). To test
your own pictures open `/~/test.html?pic=ADDRESS` (repeat `pic=` for more) and press **Images**.

**Cause found (2.1.42).** The test page showed `Internal Service Worker Error: DataCloneError: The object can
not be cloned.` instead of the picture: the WebKit of the shell cannot transfer a stream between the page and
the service worker, and the engine passed every body it does not rewrite (pictures, fonts, downloads, `fetch()`
answers) that way. Text pages worked because they are rewritten and sent as text. `tools/patch-scramjet.js`
now patches `controller.api.js` to send bytes instead when streams cannot be transferred.

## Not done yet

In the proxied tabs: page zoom, find in page, media controls, extensions and favicons; links that open a
new window (`target=_blank`) are not caught yet; sites with heavy scripts may not work; speed on the test
laptop is unknown (that is what the test page measures). The extensions panel still expects `<webview>`.
