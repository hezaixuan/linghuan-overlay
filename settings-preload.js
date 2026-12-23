const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('settingsApi', {
  get: () => ipcRenderer.invoke('settings-get'),
  save: (data) => ipcRenderer.invoke('settings-save', data),
  close: () => ipcRenderer.send('settings-close'),
  openChangelog: () => ipcRenderer.send('overlay-open-changelog'),
  startUpdate: () => ipcRenderer.send('update-start'),
  checkUpdate: () => ipcRenderer.send('update-check'),
  onUpdateState: (cb) => ipcRenderer.on('update-state', (e, state) => cb(state)),
});
