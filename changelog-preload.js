const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('changelogApi', {
  get: () => ipcRenderer.invoke('changelog-get'),
  seen: (version) => ipcRenderer.invoke('changelog-seen', version),
  close: () => ipcRenderer.send('changelog-close'),
});
