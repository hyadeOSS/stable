// Legacy name: right after an update the open window still runs the old preload.js, which exposes
// window.hyadeOSSElectron (the name before the rename) until the shell restarts.
if (!window.hyadeOSElectron && window.hyadeOSSElectron) window.hyadeOSElectron = window.hyadeOSSElectron;

// Shared by every "factory reset" button in Settings and by Recovery.

// The kernel re-checks the account password before wiping anything.
// Resolves to true / false, or null when the kernel is too old to say.
async function factoryResetNeedsPassword() {
  try {
    const res = await fetch('/get-settings', { cache: 'no-store' });
    const data = await res.json();
    return typeof data.hasPassword === 'boolean' ? data.hasPassword : null;
  } catch (e) {
    return null;
  }
}

// Asks for the account password in a dialog. Resolves to the password,
// '' when the account has none, or null when the user cancels.
async function askFactoryResetPassword() {
  const needs = await factoryResetNeedsPassword();
  if (needs === false) return '';
  const password = await mDialog.prompt(
    needs === null
      ? hyadeOSI18n.t('settings.factory-reset.prompt-optional', 'Enter your account password to confirm. Leave it empty if you never set one.')
      : hyadeOSI18n.t('settings.factory-reset.prompt', 'Enter your account password to confirm the factory reset.'),
    { type: 'password', title: hyadeOSI18n.t('settings.factory-reset.prompt-title', 'Confirm with password'), okText: hyadeOSI18n.t('settings.security.erase-everything', 'Erase everything'), danger: true, kind: 'warning' }
  );
  return password === null ? null : password;
}

async function runFactoryReset(password) {
  const res = await fetch('/api/system/factory-reset', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: password || '' })
  });
  let data = null;
  try { data = await res.json(); } catch (e) {}
  if (!res.ok || !data || !data.success) {
    throw new Error(data ? hyadeOSI18n.kernel(data, hyadeOSI18n.t('settings.factory-reset.server-error', 'Server error')) : hyadeOSI18n.t('settings.factory-reset.kernel-outdated', 'The system kernel is outdated: restart hyadeOS and try again.'));
  }

  await eraseBrowserData();

  // Restart the whole shell (not just the Settings window) from the welcome screen.
  window.top.location.replace('/');
}

// What the kernel cannot reach: this browser's own storage and, inside the hyadeOS app, the
// websites' logins of every account, the browser extensions and the clipboard history.
async function eraseBrowserData() {
  try { localStorage.clear(); } catch (e) {}
  try { sessionStorage.clear(); } catch (e) {}
  try {
    if (window.indexedDB && indexedDB.databases) {
      const dbs = await indexedDB.databases();
      dbs.forEach(db => db.name && indexedDB.deleteDatabase(db.name));
    }
  } catch (e) {}
  document.cookie.split(';').forEach(c => {
    document.cookie = c.replace(/^ +/, '').replace(/=.*/, '=;expires=' + new Date(0).toUTCString() + ';path=/');
  });

  try {
    const bridge = window.top.hyadeOSElectron;
    if (bridge && bridge.eraseAllWebData) await bridge.eraseAllWebData();
    else if (bridge && bridge.clearBrowserData) await bridge.clearBrowserData();
  } catch (e) { console.warn('Could not clear browser data:', e); }
}

// Downloads the account's backup (files, notes, picture, style) before erasing. The kernel answers
// with the ZIP, or with JSON when it refuses. Resolves to true when the copy was handed over.
async function saveAccountCopy() {
  const failed = hyadeOSI18n.t('settings.factory-reset.copy-failed', 'The copy could not be made.');
  try {
    const res = await fetch('/api/users/backup', { cache: 'no-store' });
    if (!res.ok) {
      await mDialog.alert(hyadeOSI18n.kernel(await res.json().catch(() => ({})), failed), { kind: 'error' });
      return false;
    }
    const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '');
    const url = URL.createObjectURL(await res.blob());
    const link = document.createElement('a');
    link.href = url;
    link.download = name ? name[1] : 'hyadeOS-backup.zip';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return true;
  } catch (e) {
    await mDialog.alert(failed, { kind: 'error' });
    return false;
  }
}
