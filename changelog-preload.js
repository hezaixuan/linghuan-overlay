const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('changelogApi', {
  get: () => ipcRenderer.invoke('changelog-get'),
  seen: (version) => ipcRenderer.invoke('changelog-seen', version),
  close: () => ipcRenderer.send('changelog-close'),
  onUpdateState: (cb) => ipcRenderer.on('update-state', (e, state) => cb(state)),
  startUpdate: () => ipcRenderer.send('update-start'),
  openDownload: () => ipcRenderer.send('update-open-page'),
});
