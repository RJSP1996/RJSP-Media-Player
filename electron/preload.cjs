const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  isElectron: true,
  platform: process.platform,
  minimize: () => ipcRenderer.invoke('rjsp:minimize'),
  toggleMaximize: () => ipcRenderer.invoke('rjsp:toggle-maximize'),
  close: () => ipcRenderer.invoke('rjsp:close'),
  isMaximized: () => ipcRenderer.invoke('rjsp:is-maximized'),
  onMaximizedChange: (cb) => {
    const handler = (_event, val) => cb(Boolean(val));
    ipcRenderer.on('rjsp:maximized-change', handler);
    return () => ipcRenderer.removeListener('rjsp:maximized-change', handler);
  },
  openMediaDialog: () => ipcRenderer.invoke('rjsp:open-media-dialog'),
  openSubtitleDialog: () => ipcRenderer.invoke('rjsp:open-subtitle-dialog'),
  onFileOpen: (cb) => {
    const handler = (_event, paths) => cb(Array.isArray(paths) ? paths : []);
    ipcRenderer.on('rjsp:open-files', handler);
    return () => ipcRenderer.removeListener('rjsp:open-files', handler);
  },
  getAppVersion: () => ipcRenderer.invoke('rjsp:get-version'),
});
