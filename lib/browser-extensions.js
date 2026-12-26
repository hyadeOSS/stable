// Chrome extensions for the in-OS browser. They load only into the browser session of the account that
// added them (lib/web-accounts.js), never into the shell's, so no extension can reach the desktop, its
// apps or another account's pages. The guest has none: Electron keeps extensions out of in-memory sessions.
// Store installs are kept under userData/browser-extensions/<id> for the owner and under
// userData/browser-extensions/accounts/<account>/<id> for the others; unpacked ones stay where they are.
const { app, session, dialog, net } = require('electron');
const fs = require('fs');
const path = require('path');
const { OWNER, GUEST, partitionFor } = require('./web-accounts');
const { unpackZip } = require('./unpack-zip');

const EXTENSION_ID = /^[a-p]{32}$/;

const rootDir = () => path.join(app.getPath('userData'), 'browser-extensions');
const extensionsDir = account => account === OWNER ? rootDir() : path.join(rootDir(), 'accounts', account);
const stateFile = account => path.join(extensionsDir(account), 'extensions.json');
const browserSession = account => session.fromPartition(partitionFor(account));
// session.extensions arrived in Electron 35; older builds had the same calls on the session.
const extensionApi = account => browserSession(account).extensions || browserSession(account);

function readState(account) {
    try {
        const list = JSON.parse(fs.readFileSync(stateFile(account), 'utf8'));
        return Array.isArray(list) ? list.filter(item => item && typeof item.path === 'string') : [];
    } catch {
        return [];
    }
}

function writeState(account, list) {
    fs.mkdirSync(extensionsDir(account), { recursive: true });
    fs.writeFileSync(stateFile(account), JSON.stringify(list, null, 2));
}

function readManifest(dir) {
    return JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
}

// Names like "__MSG_appName__" come from the extension's own _locales folder.
function localized(dir, manifest, value) {
    const match = /^__MSG_(.+)__$/.exec(value || '');
    if (!match) return value || '';
    const key = match[1].toLowerCase();
    const locales = [app.getLocale().replace('-', '_'), app.getLocale().split('-')[0], manifest.default_locale, 'en'].filter(Boolean);
    for (const locale of locales) {
        try {
            const messages = JSON.parse(fs.readFileSync(path.join(dir, '_locales', locale, 'messages.json'), 'utf8'));
            const entry = Object.entries(messages).find(([name]) => name.toLowerCase() === key);
            if (entry) return entry[1].message;
        } catch {}
    }
    return value;
}

function iconDataUrl(dir, manifest) {
    const action = manifest.action || manifest.browser_action || {};
    const sets = [action.default_icon, manifest.icons].filter(Boolean);
    for (const set of sets) {
        const file = typeof set === 'string' ? set : set[Object.keys(set).sort((a, b) => Math.abs(a - 32) - Math.abs(b - 32))[0]];
        if (!file) continue;
        const full = path.resolve(dir, file);
        if (!full.startsWith(path.resolve(dir))) continue;
        try {
            const ext = path.extname(full).slice(1).toLowerCase();
            const type = ext === 'svg' ? 'image/svg+xml' : ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : 'image/png';
            return `data:${type};base64,${fs.readFileSync(full).toString('base64')}`;
        } catch {}
    }
    return '';
}

function describe(entry, loaded) {
    let manifest = {};
    try { manifest = readManifest(entry.path); } catch {}
    const action = manifest.action || manifest.browser_action || {};
    return {
        id: loaded ? loaded.id : entry.id,
        name: localized(entry.path, manifest, manifest.name) || entry.id,
        description: localized(entry.path, manifest, manifest.description),
        version: manifest.version || '',
        icon: iconDataUrl(entry.path, manifest),
        popup: action.default_popup ? String(action.default_popup).replace(/^\//, '') : '',
        enabled: entry.enabled !== false,
        source: entry.source,
        manifestVersion: manifest.manifest_version || 2
    };
}

async function loadEntry(account, entry) {
    const loaded = await extensionApi(account).loadExtension(entry.path, { allowFileAccess: false });
    entry.id = loaded.id;
    return loaded;
}

// Loads an account's extensions into its browser session, once per run.
const loadedAccounts = new Set();
async function load(account) {
    if (account === GUEST || loadedAccounts.has(account)) return;
    loadedAccounts.add(account);
    const list = readState(account);
    if (!list.length) return;
    for (const entry of list.filter(item => item.enabled !== false)) {
        try { await loadEntry(account, entry); } catch (error) { console.error(`[browser]: extension ${entry.path} did not load:`, error.message); }
    }
    writeState(account, list);
}

function refuseGuest(account) {
    if (account === GUEST) throw new Error('The guest account cannot add extensions.');
}

function list(account) {
    if (account === GUEST) return [];
    const loaded = new Map(extensionApi(account).getAllExtensions().map(ext => [path.resolve(ext.path), ext]));
    return readState(account).map(entry => describe(entry, loaded.get(path.resolve(entry.path))));
}

// Accepts a Chrome Web Store link or a bare extension id.
function extensionIdFrom(input) {
    const text = String(input || '').trim();
    if (EXTENSION_ID.test(text)) return text;
    const match = /(?:^|[/?=])([a-p]{32})(?:[/?#&]|$)/.exec(text);
    return match ? match[1] : null;
}

// A .crx is a small signed header followed by a plain zip.
function zipFromCrx(buffer) {
    if (buffer.toString('ascii', 0, 4) !== 'Cr24') throw new Error('The Web Store did not send an extension package.');
    const version = buffer.readUInt32LE(4);
    if (version === 3) return buffer.subarray(12 + buffer.readUInt32LE(8));
    if (version === 2) return buffer.subarray(16 + buffer.readUInt32LE(8) + buffer.readUInt32LE(12));
    throw new Error(`Unsupported package version ${version}.`);
}

async function installFromStore(account, input) {
    refuseGuest(account);
    const id = extensionIdFrom(input);
    if (!id) throw new Error('That is not a Chrome Web Store link or extension id.');
    const url = 'https://clients2.google.com/service/update2/crx?response=redirect&acceptformat=crx2,crx3' +
        `&prodversion=${encodeURIComponent(process.versions.chrome)}&x=${encodeURIComponent(`id=${id}&installsource=ondemand&uc`)}`;
    const response = await net.fetch(url);
    if (!response.ok) throw new Error(`The Web Store answered ${response.status}.`);
    const zip = zipFromCrx(Buffer.from(await response.arrayBuffer()));

    const target = path.join(extensionsDir(account), id);
    const staging = `${target}.new`;
    fs.rmSync(staging, { recursive: true, force: true });
    try {
        unpackZip(zip, staging);
        readManifest(staging);
    } catch (error) {
        fs.rmSync(staging, { recursive: true, force: true });
        console.error(`[browser]: extension ${id}:`, error.message);
        throw new Error('Could not unpack the extension.');
    }

    // Reinstalling replaces the old copy.
    const state = readState(account);
    const old = state.find(entry => entry.path === target);
    if (old?.id) { try { extensionApi(account).removeExtension(old.id); } catch {} }
    fs.rmSync(target, { recursive: true, force: true });
    fs.renameSync(staging, target);

    const entry = { path: target, source: 'store', enabled: true, storeId: id };
    const loaded = await loadEntry(account, entry);
    writeState(account, [...state.filter(item => item.path !== target), entry]);
    return describe(entry, loaded);
}

async function loadUnpacked(account, window) {
    refuseGuest(account);
    const picked = await dialog.showOpenDialog(window, { title: 'Load unpacked extension', properties: ['openDirectory'] });
    if (picked.canceled || !picked.filePaths[0]) return null;
    const dir = picked.filePaths[0];
    try { readManifest(dir); } catch { throw new Error('That folder has no manifest.json.'); }
    const state = readState(account).filter(item => path.resolve(item.path) !== path.resolve(dir));
    const entry = { path: dir, source: 'unpacked', enabled: true };
    const loaded = await loadEntry(account, entry);
    writeState(account, [...state, entry]);
    return describe(entry, loaded);
}

function findEntry(state, id) {
    const entry = state.find(item => item.id === id);
    if (!entry) throw new Error('Unknown extension.');
    return entry;
}

async function setEnabled(account, id, enabled) {
    const state = readState(account);
    const entry = findEntry(state, id);
    if (enabled && entry.enabled === false) await loadEntry(account, entry);
    if (!enabled && entry.enabled !== false) { try { extensionApi(account).removeExtension(id); } catch {} }
    entry.enabled = !!enabled;
    writeState(account, state);
    return list(account);
}

function remove(account, id) {
    const state = readState(account);
    const entry = findEntry(state, id);
    try { extensionApi(account).removeExtension(id); } catch {}
    // Only copies we made are deleted; an unpacked folder belongs to the user.
    if (entry.source === 'store' && path.resolve(entry.path).startsWith(path.resolve(extensionsDir(account)) + path.sep)) {
        fs.rmSync(entry.path, { recursive: true, force: true });
    }
    writeState(account, state.filter(item => item !== entry));
    return list(account);
}

// Factory reset: every account's extensions leave their sessions and our copies are deleted.
function removeAll() {
    for (const account of loadedAccounts) {
        for (const ext of extensionApi(account).getAllExtensions()) { try { extensionApi(account).removeExtension(ext.id); } catch {} }
    }
    fs.rmSync(rootDir(), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

module.exports = { browserSession, load, list, installFromStore, loadUnpacked, setEnabled, remove, removeAll };
