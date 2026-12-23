const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('overlay', {
  hide: () => ipcRenderer.send('overlay-hide'),
  switchFocus: () => ipcRenderer.send('overlay-switch-focus'),
  focusGame: () => ipcRenderer.send('overlay-focus-game'),
  grabMouse: () => ipcRenderer.send('overlay-grab-mouse'),
  toggleMute: () => ipcRenderer.send('overlay-toggle-mute'),
  setSize: (w, h) => ipcRenderer.send('overlay-set-size', w, h),
  openBrowser: () => ipcRenderer.send('overlay-open-browser'),
  quit: () => ipcRenderer.send('overlay-quit'),
  openSettings: () => ipcRenderer.send('overlay-open-settings'),
  selectSite: (url) => ipcRenderer.send('overlay-select-site', url),
  onSiteState: (cb) => ipcRenderer.on('site-state', (e, state) => cb(state)),
  onMuteState: (cb) => ipcRenderer.on('mute-state', (e, muted) => cb(muted)),
  onHotkeyState: (cb) => ipcRenderer.on('hotkey-state', (e, hk) => cb(hk)),
  onFocusState: (cb) => ipcRenderer.on('focus-state', (e, onOverlay) => cb(onOverlay)),
});
