# What can the FreeBSD shell (surf) do?

On FreeBSD hyadeOS runs inside `surf` (WebKitGTK), not Electron. The Browser app needs the Electron
`<webview>` tag, which `surf` does not have, so its tabs stay blank. To choose how to embed web pages
without `<webview>`, this page tests what the engine can do:

`http://127.0.0.1:3000/desktop/sw-test.html`  (use the port of your kernel, `HYADEOS_PORT`)

It checks: secure context, service worker (register and answer a request), WebAssembly, an iframe that
talks to its page, localStorage/IndexedDB, and the `<webview>` tag. The last line says what it means:

| Result | Meaning |
|---|---|
| service worker + WebAssembly + iframe work | a page-rewriting proxy (Scramjet) can run in the shell |
| iframe works, service worker does not | use a server-side page proxy in the kernel |
| iframes do not work | the Browser app needs another approach |

## Opening it on the laptop

From another console (Alt+F2, log in as the hyadeOS user), start a second window on the running screen:

```sh
DISPLAY=:0 surf http://127.0.0.1:3000/desktop/sw-test.html
```

Take a photo of the result. Close that window with Ctrl+Q or `pkill -f sw-test`, and go back to the
kiosk screen with Alt+F1 (or the console number it runs on).

The page changes nothing and stores nothing (it registers a small service worker for `/desktop/`,
harmless). It ships with hyadeOS so any FreeBSD install can run the same check.
