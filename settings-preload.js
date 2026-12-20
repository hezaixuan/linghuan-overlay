const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('settingsApi', {
  get: () => ipcRenderer.invoke('settings-get'),
  save: (hotkeys) => ipcRenderer.invoke('settings-save', hotkeys),
  close: () => ipcRenderer.send('settings-close'),
});
