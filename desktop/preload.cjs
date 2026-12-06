const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktopPdfBridge', {
  consumePendingPdf: () => ipcRenderer.invoke('pm:consume-pending-pdf'),
  saveFile: (name, uint8Array) => ipcRenderer.invoke('pm:save-file', name, uint8Array),
  setLanguage: (lang) => ipcRenderer.invoke('pm:set-language', lang),
  onOpenExternalPdf: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, payload) => {
      callback(payload);
    };
    ipcRenderer.on('pm-open-external-pdf', handler);
    return () => {
      ipcRenderer.removeListener('pm-open-external-pdf', handler);
    };
  },
  onDesktopAction: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, action) => {
      callback(action);
    };
    ipcRenderer.on('pm-desktop-action', handler);
    return () => {
      ipcRenderer.removeListener('pm-desktop-action', handler);
    };
  },
});
