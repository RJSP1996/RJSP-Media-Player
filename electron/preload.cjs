const { contextBridge, ipcRenderer, webUtils } = require('electron');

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
  setAlwaysOnTop: (enabled) => ipcRenderer.invoke('rjsp:set-always-on-top', Boolean(enabled)),
  setMiniMode: (enabled) => ipcRenderer.invoke('rjsp:set-mini-mode', Boolean(enabled)),
  openMediaDialog: () => ipcRenderer.invoke('rjsp:open-media-dialog'),
  openSubtitleDialog: () => ipcRenderer.invoke('rjsp:open-subtitle-dialog'),
  onFileOpen: (cb) => {
    const handler = (_event, paths) => cb(Array.isArray(paths) ? paths : []);
    ipcRenderer.on('rjsp:open-files', handler);
    return () => ipcRenderer.removeListener('rjsp:open-files', handler);
  },
  getAppVersion: () => ipcRenderer.invoke('rjsp:get-version'),
  getFfmpegStatus: () => ipcRenderer.invoke('rjsp:ffmpeg-status'),
  probeMedia: (source) => ipcRenderer.invoke('rjsp:probe-media', source),
  getDirectMediaUrl: (source) => ipcRenderer.invoke('rjsp:get-direct-media-url', source),
  getRemuxStreamUrl: (opts) => ipcRenderer.invoke('rjsp:get-remux-url', opts),
  extractSubtitleTrack: (opts) => ipcRenderer.invoke('rjsp:extract-subtitle', opts),
  getPathForFile: (file) => {
    try {
      return webUtils && typeof webUtils.getPathForFile === 'function'
        ? webUtils.getPathForFile(file) || null
        : null;
    } catch {
      return null;
    }
  },
});
