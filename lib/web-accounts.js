// Websites in hyadeOS (Browser and Messaging): whose cookies a page gets, and what it may do.
// Plain functions, so they are tested without Electron (test/web-accounts.test.js); launcher.js wires them.
//
//  - Every account has its own Electron partition (cookies, storage, extensions). The owner keeps the name used
//    since the first version, so nobody loses their logins; the guest's has no "persist:", so it is never on disk.
//    Messaging keeps the owner's chats in the desktop's own session (no partition), as it always did.
//  - A website may do nothing beyond a page's normal life until the person says yes: no camera, microphone,
//    location, notifications or clipboard on its own.
const nodeFs = require('fs');
const path = require('path');

const OWNER = 'owner';
const GUEST = 'guest';
const PARTITION = 'hyadeoss-browser'; // legacy spelling, kept: the owner's logins and extensions live under it

// The account id the desktop announces ('owner', 'guest' or a user id from lib/users.js), or null.
function cleanAccount(id) {
    return typeof id === 'string' && /^[a-z0-9]{1,40}$/.test(id) ? id : null;
}

function partitionFor(account) {
    if (account === OWNER) return `persist:${PARTITION}`;
    if (account === GUEST) return `${PARTITION}-guest`;
    return `persist:${PARTITION}-${account}`;
}

// The accounts that have web data on disk, from the folder names in <userData>/Partitions.
function accountsFromFolders(names) {
    return names.map(name => name === PARTITION ? OWNER
        : name.startsWith(`${PARTITION}-`) ? cleanAccount(name.slice(PARTITION.length + 1)) : null).filter(Boolean);
}

const isBlank = url => !url || url === 'about:blank';

// May the desktop attach a <webview> with this partition? Only the signed-in account's own. A blank view in the
// desktop's session is part of the page itself (Messaging before it is opened); pageAllowed() watches what it opens.
function viewAllowed(partition, src, account) {
    if (!partition) return account === OWNER || isBlank(src);
    return !!account && partition === partitionFor(account);
}

// The desktop's own session holds the owner's chats: no one else opens a website in it.
function pageAllowed(url, account) {
    return account === OWNER || !/^https?:/i.test(String(url));
}

// ---- What a website may do ------------------------------------------------------------------------------

// Allowed without a question: what every browser gives a page, nothing that reaches the person or the computer.
const HARMLESS = new Set(['fullscreen', 'pointerLock', 'keyboardLock', 'clipboard-sanitized-write', 'mediaKeySystem',
    'screen-wake-lock', 'persistent-storage', 'storage-access', 'top-level-storage-access', 'sensors', 'background-sync']);
// Worth a question; anything not listed here or above is refused.
const ASKABLE = { geolocation: 'geolocation', 'geolocation-approximate': 'geolocation', notifications: 'notifications',
    'clipboard-read': 'clipboard-read', openExternal: 'openExternal' };
const NEVER_REMEMBERED = new Set(['openExternal']); // starts another program: asked every time
const QUESTION_LIMIT_MS = 2 * 60 * 1000;
const MAX_QUESTIONS = 20;

function siteOrigin(url) {
    try {
        const { protocol, origin } = new URL(String(url));
        return protocol === 'http:' || protocol === 'https:' ? origin : '';
    } catch { return ''; }
}

// The things a request is about: ['camera', 'microphone'], ['notifications']... null: harmless, []: refused.
function wanted(permission, details = {}) {
    if (HARMLESS.has(permission)) return null;
    if (permission === 'media') {
        const types = details.mediaTypes || (details.mediaType ? [details.mediaType] : []);
        return [types.includes('video') && 'camera', types.includes('audio') && 'microphone'].filter(Boolean);
    }
    return ASKABLE[permission] ? [ASKABLE[permission]] : [];
}

// The remembered answers: { account: { origin: { camera: true } } }. The guest's stay in memory.
function createPermissionStore(file, fs = nodeFs) {
    let data = {};
    try {
        const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (saved && typeof saved === 'object' && !Array.isArray(saved)) data = saved;
    } catch { /* nothing remembered yet */ }
    const save = () => {
        const { [GUEST]: _guest, ...rest } = data;
        try {
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.writeFileSync(file, JSON.stringify(rest, null, 2));
        } catch (error) { console.error('[browser]: could not save the site permissions:', error.message); }
    };
    return {
        get: (account, origin, name) => data[account]?.[origin]?.[name],
        set(account, origin, name, allow) {
            const sites = data[account] ||= {};
            (sites[origin] ||= {})[name] = !!allow;
            save();
        },
        forget(account) { if (data[account]) { delete data[account]; save(); } },
        clear() { data = {}; fs.rmSync(file, { force: true }); }
    };
}

// Decides every permission request. ask({ id, origin, permission, target }) shows the question in the desktop;
// its answer comes back through answer(). No answer in time, or no one to ask, is a no.
//   view: { id, account, trusted } - trusted: the desktop and its own apps, not a website.
function createPermissionGate({ store, ask, limitMs = QUESTION_LIMIT_MS }) {
    const questions = new Map(); // id -> { view, origin, names, callbacks, timer }
    const answered = new Map(); // view id -> { "origin name": allow }, until that tab opens another page
    let nextId = 1;

    const known = (view, origin, name) => store.get(view.account, origin, name) ?? answered.get(view.id)?.[`${origin} ${name}`];
    // true, false or undefined (nobody was asked yet)
    function verdict(view, origin, names) {
        if (names === null || view.trusted) return true;
        if (!names.length || !origin || !view.account) return false;
        const answers = names.map(name => known(view, origin, name));
        if (answers.includes(false)) return false;
        return answers.every(answer => answer === true) ? true : undefined;
    }
    function finish(id, allow) {
        const question = questions.get(id);
        if (!question) return false;
        questions.delete(id);
        clearTimeout(question.timer);
        for (const callback of question.callbacks) callback(allow);
        return true;
    }

    return {
        check: (view, permission, url, details) => verdict(view, siteOrigin(url), wanted(permission, details)) === true,
        request(view, permission, details, callback) {
            const origin = siteOrigin(details?.requestingUrl);
            const names = wanted(permission, details);
            const decided = verdict(view, origin, names);
            if (decided !== undefined) return callback(decided);
            const label = names.join('-');
            for (const question of questions.values()) {
                if (question.view.id === view.id && question.origin === origin && question.label === label) return question.callbacks.push(callback);
            }
            if (questions.size >= MAX_QUESTIONS) return callback(false);
            const id = nextId++;
            const timer = setTimeout(() => finish(id, false), limitMs);
            questions.set(id, { view, origin, names, label, callbacks: [callback], timer });
            const target = permission === 'openExternal' ? String(details.externalURL || '').split(':')[0] : undefined;
            if (!ask({ id, origin, permission: label, ...(target ? { target } : {}) })) finish(id, false);
        },
        answer(id, allow, remember) {
            const question = questions.get(id);
            if (!question) return false;
            for (const name of question.names) {
                if (NEVER_REMEMBERED.has(name)) continue;
                if (remember) store.set(question.view.account, question.origin, name, allow === true);
                else {
                    if (!answered.has(question.view.id)) answered.set(question.view.id, {});
                    answered.get(question.view.id)[`${question.origin} ${name}`] = allow === true;
                }
            }
            return finish(id, allow === true);
        },
        // The tab opened another page or is gone: its questions are refused and its one-time answers end.
        leave(viewId) {
            answered.delete(viewId);
            for (const [id, question] of questions) if (question.view.id === viewId) finish(id, false);
        },
        refuseAll() { for (const id of [...questions.keys()]) finish(id, false); }
    };
}

module.exports = { OWNER, GUEST, cleanAccount, partitionFor, accountsFromFolders, viewAllowed, pageAllowed, siteOrigin, wanted, createPermissionStore, createPermissionGate };
