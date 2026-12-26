const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('hyadeOSElectron', Object.freeze({
    shutdown: () => ipcRenderer.invoke('hyadeos:shutdown'),
    reboot: () => ipcRenderer.invoke('hyadeos:reboot'),
    clearBrowserData: () => ipcRenderer.invoke('hyadeos:clear-browser-data'),
    // Websites, one session per account (lib/web-accounts.js). setWebAccount('owner' | 'guest' | user id) comes first,
    // when the desktop starts: before it no page opens in the Browser or Messaging.
    setWebAccount: id => ipcRenderer.invoke('hyadeos:set-web-account', String(id)),
    endWebSession: () => ipcRenderer.invoke('hyadeos:end-web-session'),
    eraseAllWebData: () => ipcRenderer.invoke('hyadeos:erase-all-web-data'),
    // A website asks for something: { id, origin, permission, target }. permission is camera, microphone,
    // camera-microphone, geolocation, notifications, clipboard-read or openExternal (target: "mailto"...).
    onSitePermission: callback => ipcRenderer.on('browser:site-permission', (_event, question) => callback(question)),
    answerSitePermission: (id, allow, remember) => ipcRenderer.invoke('hyadeos:site-permission-answer', Number(id), allow === true, remember === true),
    browserExtensions: Object.freeze({
        list: () => ipcRenderer.invoke('hyadeos:extensions-list'),
        install: input => ipcRenderer.invoke('hyadeos:extensions-install', String(input)),
        loadUnpacked: () => ipcRenderer.invoke('hyadeos:extensions-load-unpacked'),
        setEnabled: (id, enabled) => ipcRenderer.invoke('hyadeos:extensions-set-enabled', String(id), !!enabled),
        remove: id => ipcRenderer.invoke('hyadeos:extensions-remove', String(id))
    }),
    onBrowserOpenTab: callback => ipcRenderer.on('browser:open-tab', (_event, url) => callback(String(url))),
    onBrowserShortcut: callback => ipcRenderer.on('browser:shortcut', (_event, name) => callback(String(name))),
    // Windows-style system keys (win, win+d, win+l, alt+f4...), see launcher.js.
    onSystemKey: callback => ipcRenderer.on('system:key', (_event, name) => callback(String(name))),
    // Win+Shift+S, Win+V and Win+. (see launcher.js).
    capture: rect => ipcRenderer.invoke('hyadeos:capture', rect),
    clipboardHistory: Object.freeze({
        list: () => ipcRenderer.invoke('hyadeos:clipboard-history'),
        clear: () => ipcRenderer.invoke('hyadeos:clipboard-clear'),
        paste: text => ipcRenderer.invoke('hyadeos:clipboard-paste', String(text))
    }),
    insertText: text => ipcRenderer.invoke('hyadeos:insert-text', String(text)),
    // ACode's debugger (launcher.js: hyadeos:acode-debug-*), for ACode preview webviews only.
    acodeDebug: Object.freeze({
        attach: id => ipcRenderer.invoke('hyadeos:acode-debug-attach', Number(id)),
        send: (id, method, params) => ipcRenderer.invoke('hyadeos:acode-debug-send', Number(id), String(method), params || {}),
        detach: id => ipcRenderer.invoke('hyadeos:acode-debug-detach', Number(id)),
        onEvent: callback => ipcRenderer.on('acode:debug-event', (_event, data) => callback(data)),
        onDetach: callback => ipcRenderer.on('acode:debug-detached', (_event, data) => callback(data))
    }),
    // Privacy mode (blank in screenshots and screen sharing) and the Alt+Tab window switcher: next, prev, commit, cancel (see launcher.js).
    setPrivacy: on => ipcRenderer.invoke('hyadeos:set-privacy', !!on),
    onShellSwitcher: callback => ipcRenderer.on('shell:switcher', (_event, action) => callback(String(action))),
    // An update changed the shell's own files: a full restart loads them (see launcher.js).
    onRestartNeeded: callback => ipcRenderer.on('system:restart-needed', () => callback()),
    relaunch: () => ipcRenderer.invoke('hyadeos:relaunch'),
    // Only answered for the local kernel-recovery.html screen (checked in launcher.js).
    kernelRecovery: Object.freeze({
        getState: () => ipcRenderer.invoke('hyadeos:recovery-state'),
        retry: () => ipcRenderer.invoke('hyadeos:recovery-retry'),
        rollback: () => ipcRenderer.invoke('hyadeos:recovery-rollback'),
        repairDependencies: () => ipcRenderer.invoke('hyadeos:recovery-repair'),
        openLogFolder: () => ipcRenderer.invoke('hyadeos:recovery-open-folder'),
        sendReport: () => ipcRenderer.invoke('hyadeos:recovery-send-report'),
        quit: () => ipcRenderer.invoke('hyadeos:recovery-quit')
    })
}));
