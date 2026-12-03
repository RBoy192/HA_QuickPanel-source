// The only bridge between the panel page and the app. Each function maps to an ipcMain handler in main.js.
const { contextBridge, ipcRenderer } = require('electron');
const call = (ch, ...a) => ipcRenderer.invoke(ch, ...a);

contextBridge.exposeInMainWorld('panel', {
  getSettings: () => call('get-settings'),
  saveSettings: s => call('save-settings', s),
  getButtons: () => call('get-buttons'),
  ha: (apiPath, body, method) => call('ha', apiPath, body, method),
  haWs: msg => call('ha-ws', msg),
  cameraUrl: (entity, still) => call('camera-url', entity, still),
  hide: () => call('hide'),
  getBounds: () => call('get-bounds'),
  setBounds: b => call('set-bounds', b),
  resizeDone: () => call('resize-done'),
  setZoom: z => call('set-zoom', z),
  setTopCamera: e => call('set-top-camera', e),
  openButtonsFile: () => call('open-buttons-file'),
  openDataFolder: () => call('open-data-folder'),
  openHa: p => call('open-ha', p),
  openExternal: u => call('open-external', u),
  syncNow: () => call('sync-now'),
  syncRestore: () => call('sync-restore'),
  syncHistory: () => call('sync-history'),
  updateCheck: () => call('update-check'),
  updateDownload: () => call('update-download'),
  updateInstall: () => call('update-install'),
  on: (event, fn) => {
    const allowed = ['shown', 'hidden', 'open-settings', 'buttons-changed', 'hotkey-taken', 'focus-camera', 'ws-status', 'sync-state', 'update-state'];
    if (allowed.includes(event)) ipcRenderer.on(event, (e, ...args) => fn(...args));
  }
});
