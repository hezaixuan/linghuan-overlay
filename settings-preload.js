const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('settingsApi', {
  get: () => ipcRenderer.invoke('settings-get'),
  save: (data) => ipcRenderer.invoke('settings-save', data),
  close: () => ipcRenderer.send('settings-close'),
  minimize: () => ipcRenderer.send('settings-minimize'),
  toggleMax: () => ipcRenderer.send('settings-toggle-max'),
  openChangelog: () => ipcRenderer.send('overlay-open-changelog'),
  startUpdate: () => ipcRenderer.send('update-start'),
  checkUpdate: () => ipcRenderer.send('update-check'),
  onUpdateState: (cb) => ipcRenderer.on('update-state', (e, state) => cb(state)),
});
