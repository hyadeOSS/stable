# Windows installer

The installer (`hyadeOS.Setup.<version>.exe`) is built here. Its project used to be in no repository; the settings were read back
from `hyadeOSS.Setup.2.0.4.exe`.

| File | What it is |
| --- | --- |
| `main.js` | the installed app's entry point (goes in `app.asar`): copies the system to `%APPDATA%\hyadeOS\system`, migrates the data from `%APPDATA%\hyadeOSS`, starts `launcher.js` |
| `package.json` | the app's name, `productName` and version; the version is set from `../version.json` by `scripts/prepare.js` |
| `electron-builder.yml` | the build settings; **`appId` and `nsis.guid` stay as they are**: they make the installer update an existing installation in place |
| `scripts/prepare.js` | copies the files git tracks (without `.github`, `test`, `installer`) into `installer/system`, and stops if a personal file (settings, session key, homes) is among them |
| `scripts/after-pack.js` | puts that copy into the app as `resources/system`, file for file (electron-builder alone would drop `node_modules`) |
| `scripts/smoke-upgrade.ps1` | the test on Windows: installs 2.0.4, then the new installer on top, and checks one entry, data kept, kernel started, clean uninstall |
| `test/main.test.js` | tests of `main.js` (version order, data migration, environment): `npm test` |
| `build/app-icon.svg` | the drawing of `build/icon.ico`; `desktop/assets/icons/app-icon.png` and `src-tauri/icons` are exported from it |
| `RELEASE-NOTES.md` | the notes of the release (update them with each release) |

## What the installer does to an existing installation
When `%APPDATA%\hyadeOS\system` already holds hyadeOS, `main.js` replaces its **code completely** if the copy is **older**, is a **channel build** or is half-installed: every file and folder the installer ships is deleted from the old copy first, then the new stable one is copied in, so no old file is left behind. It also puts the update channel back to **stable**, and removes the old copy's `.rollback` (restoring it would bring the old files back) and `.github` folders.
A **channel build** is any version that is not a plain `X.Y.Z`: Insiders (`2.5.1_DEVPREVIEW5`, `2.5.1-FINAL`), Beta (`2.1.0-beta.7`) or anything else with a suffix. Their number can look newer than a release, so they are always replaced. A plain release of the same or a newer version is left alone, so updates installed from Settings persist.
Never touched: the user's data (`config.json`, `keys.json`, `session.key`, `spotify-token.json`, `.env`, `boot-mode.json`, `sota-installed.json`, `*.log`), files the installer does not ship, Store apps the user installed (`desktop/apps/<id>`), and a folder that is a git checkout (`.git`: the development copy).

## Make an installer
You do not start anything by hand any more:
1. Raise `version` in `../version.json` and add that version's section (English, then Italian) at the top of `RELEASE-NOTES.md`. The installer replaces the system copy on a PC **only if its version is newer** than the installed one.
2. Merge the pull request into `main`. The *Build installer* workflow starts by itself when `version.json` changes on `main`: it builds the installer, proves on Windows that it updates a 2.0.4 installation in place and starts, then creates (or refreshes) the **draft** release `v<version>` with the installer attached and that version's notes.
3. Try the installer from the draft, then press **Publish**. Publishing is still yours; no run, automatic or by hand, ever touches a release that is already published.

The old ways still work: *Actions › Build installer › Run workflow* (tick *draft_release* to attach it to a draft), a pull request that touches `installer/` (build and tests only), and a pushed tag `v*` (builds and drafts the release; the tag must match `version.json`).

Locally (Windows): `cd installer && npm ci && npm run dist` (the file lands in `installer/dist`). It needs git and a git checkout: files that are not committed do not go in.

## Not covered
The installer is **not code signed**: Windows SmartScreen may warn on first run. A signing certificate can be added to the build later.
