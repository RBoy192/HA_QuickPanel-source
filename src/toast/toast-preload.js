// Bridge for the alert pop-up window.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('toast', {
  onAdd: fn => ipcRenderer.on('add', (e, t) => fn(t)),
  size: h => ipcRenderer.send('toast-size', h),
  action: a => ipcRenderer.invoke('toast-action', a)
});
