const { contextBridge, ipcRenderer } = require('electron');
const fs = require('fs');
const path = require('path');

let appVersion = '1.0.0';
try {
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8'));
  if (pkg && typeof pkg.version === 'string' && pkg.version.trim()) {
    appVersion = pkg.version.trim();
  }
} catch {
  // Keep fallback version
}

contextBridge.exposeInMainWorld('desktopPdfBridge', {
  isDesktop: true,
  platform: process.platform,
  appVersion,
  consumePendingPdf: () => ipcRenderer.invoke('pm:consume-pending-pdf'),
  saveFile: (name, uint8Array) => ipcRenderer.invoke('pm:save-file', name, uint8Array),
  printHtmlToPdf: (html, options) => ipcRenderer.invoke('pm:print-html-to-pdf', html, options),
  setLanguage: (lang) => ipcRenderer.invoke('pm:set-language', lang),
  setThemeBackground: (isDark) => ipcRenderer.invoke('pm:set-theme-background', Boolean(isDark)),
  windowMinimize: () => ipcRenderer.invoke('pm:window-minimize'),
  windowToggleMaximize: () => ipcRenderer.invoke('pm:window-toggle-maximize'),
  windowClose: () => ipcRenderer.invoke('pm:window-close'),
  getWindowState: () => ipcRenderer.invoke('pm:window-state'),
  openPdfDialog: () => ipcRenderer.invoke('pm:open-pdf-dialog'),
  getRecentFiles: () => ipcRenderer.invoke('pm:get-recent-files'),
  openRecentFile: (filePath) => ipcRenderer.invoke('pm:open-recent-file', filePath),
  clearRecentFiles: () => ipcRenderer.invoke('pm:clear-recent-files'),
  invokeShellAction: (action) => ipcRenderer.invoke('pm:shell-action', action),
  onWindowStateChange: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, state) => {
      callback(state);
    };
    ipcRenderer.on('pm-window-state', handler);
    return () => {
      ipcRenderer.removeListener('pm-window-state', handler);
    };
  },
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
