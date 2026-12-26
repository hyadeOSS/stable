# hyadeOS on Linux

There is no installer for Linux yet. hyadeOS runs from its source with Node.js and opens in your browser.
The same steps work on macOS.

## 1. Install Node.js 22

`node --version` says which one you have. Your distribution's package may be too old (Debian 12 has 18):
get version 22 or later from [nodejs.org](https://nodejs.org/en/download). hyadeOS needs at least version 20.

## 2. Download and start

```sh
curl -L https://github.com/hyadeOSS/stable/archive/refs/heads/main.tar.gz | tar xz
cd stable-main
npm start
```

There is nothing to `npm install`: the packages are inside. Then open **http://127.0.0.1:3000**.
hyadeOS runs as long as that terminal is open; Ctrl+C stops it. Only this computer can open it.

Your settings, accounts and files live in that folder: do not delete it, and to change version use
**Settings › Updater** instead of downloading it again.

## 3. Full screen, like a system (optional)

```sh
chromium --kiosk --app=http://127.0.0.1:3000
```

(`google-chrome` works the same way. Alt+F4 closes it.)

## What is different from the Windows app

In a browser some parts are missing: the Browser app and Messaging open their pages in a new tab, and there are no
browser extensions, no screenshots, no clipboard history and no Windows keys. hyadeOS cannot turn the computer off.
