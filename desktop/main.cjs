const { app, BrowserWindow, Menu, dialog, ipcMain, screen } = require('electron');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { fileURLToPath } = require('url');

const DIST_DIR = path.join(__dirname, 'dist');
const PREFERRED_PORTS = [48731, 48732, 48733, 0];

let APP_VERSION = '1.0.0';
try {
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8'));
  if (pkg && typeof pkg.version === 'string' && pkg.version.trim()) {
    APP_VERSION = pkg.version.trim();
  }
} catch {
  // Fallback to default version
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.eot': 'application/vnd.ms-fontobject',
  '.wasm': 'application/wasm',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.bin': 'application/octet-stream',
  '.traineddata': 'application/octet-stream',
};

let mainWindow = null;
let staticServer = null;
let serverUrl = '';
let pendingPdfPayload = null;
let currentLanguage = 'en';

function getDesktopPrefsPath() {
  try {
    return path.join(app.getPath('userData'), 'desktop-prefs.json');
  } catch {
    return null;
  }
}

function loadDesktopPrefs() {
  try {
    const p = getDesktopPrefsPath();
    if (!p || !fs.existsSync(p)) return {};
    return JSON.parse(fs.readFileSync(p, 'utf8')) || {};
  } catch {
    return {};
  }
}

function saveDesktopPrefs(patch) {
  try {
    const p = getDesktopPrefsPath();
    if (!p) return;
    const prev = loadDesktopPrefs();
    fs.writeFileSync(p, JSON.stringify({ ...prev, ...patch }, null, 2), 'utf8');
  } catch {
    // Non-fatal
  }
}

function recordRecentDesktopFile(filePath) {
  try {
    if (!filePath || typeof filePath !== 'string') return;
    const resolved = path.resolve(filePath);
    if (!fs.existsSync(resolved)) return;
    if (typeof app.addRecentDocument === 'function') {
      app.addRecentDocument(resolved);
    }
    const prefs = loadDesktopPrefs();
    const existing = Array.isArray(prefs.recentFiles) ? prefs.recentFiles : [];
    const next = [
      { path: resolved, name: path.basename(resolved), openedAt: Date.now() },
      ...existing.filter((item) => item && item.path !== resolved),
    ].slice(0, 10);
    saveDesktopPrefs({ recentFiles: next, lastOpenDir: path.dirname(resolved) });
  } catch {
    // Non-fatal
  }
}

function getRecentDesktopFiles() {
  const prefs = loadDesktopPrefs();
  const list = Array.isArray(prefs.recentFiles) ? prefs.recentFiles : [];
  return list.filter((item) => item && typeof item.path === 'string' && fs.existsSync(item.path));
}

function getSafeWindowBounds(saved) {
  const defaults = { width: 1280, height: 840 };
  if (!saved || typeof saved !== 'object') return defaults;
  const width = Math.max(640, Number(saved.width) || defaults.width);
  const height = Math.max(560, Number(saved.height) || defaults.height);
  if (typeof saved.x === 'number' && typeof saved.y === 'number') {
    try {
      const display = screen.getDisplayMatching({
        x: saved.x,
        y: saved.y,
        width,
        height,
      });
      const area = display.workArea;
      const inView =
        saved.x < area.x + area.width - 80 &&
        saved.x + width > area.x + 80 &&
        saved.y < area.y + area.height - 60 &&
        saved.y + height > area.y + 40;
      if (inView) {
        return { width, height, x: saved.x, y: saved.y };
      }
    } catch {
      // Fallback to centered window
    }
  }
  return { width, height };
}

function emitWindowState() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('pm-window-state', {
    isMaximized: mainWindow.isMaximized(),
    isFullscreen: mainWindow.isFullScreen(),
  });
}

function extractPdfPathFromArgs(argv) {
  if (!Array.isArray(argv)) return null;
  for (const rawArg of argv) {
    if (!rawArg || typeof rawArg !== 'string' || rawArg.startsWith('-')) continue;
    let candidate = rawArg.trim();
    if (/^file:\/\//i.test(candidate)) {
      try {
        candidate = fileURLToPath(candidate);
      } catch {
        continue;
      }
    }
    const resolved = path.resolve(candidate);
    if (/\.pdf$/i.test(resolved) && fs.existsSync(resolved)) {
      return resolved;
    }
  }
  return null;
}

function readPdfPayload(filePath) {
  try {
    const resolved = path.resolve(filePath);
    const bytes = fs.readFileSync(resolved);
    recordRecentDesktopFile(resolved);
    return {
      name: path.basename(resolved) || 'document.pdf',
      filePath: resolved,
      bytes: new Uint8Array(bytes),
    };
  } catch {
    return null;
  }
}

async function openPdfViaDialog() {
  if (!mainWindow || mainWindow.isDestroyed()) return { canceled: true };
  const isBn = currentLanguage === 'bn';
  const prefs = loadDesktopPrefs();
  const defaultPath =
    prefs.lastOpenDir && fs.existsSync(prefs.lastOpenDir)
      ? prefs.lastOpenDir
      : app.getPath('documents');
  const res = await dialog.showOpenDialog(mainWindow, {
    title: isBn ? 'পিডিএফ ফাইল খুলুন' : 'Open PDF File',
    defaultPath,
    filters: [{ name: 'PDF Documents', extensions: ['pdf'] }],
    properties: ['openFile'],
  });
  if (res.canceled || !res.filePaths[0]) {
    return { canceled: true };
  }
  const payload = readPdfPayload(res.filePaths[0]);
  if (!payload) return { canceled: true };
  return {
    canceled: false,
    name: payload.name,
    filePath: payload.filePath,
    bytes: payload.bytes,
  };
}

function listenOnPort(server, port) {
  return new Promise((resolve, reject) => {
    const onError = (err) => {
      server.removeListener('listening', onListening);
      reject(err);
    };
    const onListening = () => {
      server.removeListener('error', onError);
      resolve(server.address());
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, '127.0.0.1');
  });
}

async function startStaticServer() {
  const indexHtmlPath = path.join(DIST_DIR, 'index.html');
  const distRootPrefix = DIST_DIR.endsWith(path.sep) ? DIST_DIR : DIST_DIR + path.sep;

  const server = http.createServer((req, res) => {
    try {
      const reqUrl = req.url || '/';
      const cleanPath = decodeURIComponent(reqUrl.split('?')[0] || '/').replace(/^\/+/, '');
      const relativeTarget = cleanPath === '' ? 'index.html' : cleanPath;
      const resolvedPath = path.resolve(DIST_DIR, relativeTarget);
      const isInsideDist = resolvedPath === DIST_DIR || resolvedPath.startsWith(distRootPrefix);

      let fileToServe = resolvedPath;
      const existsAsFile =
        isInsideDist &&
        fs.existsSync(resolvedPath) &&
        fs.statSync(resolvedPath).isFile();

      if (!existsAsFile) {
        const reqExt = path.extname(cleanPath).toLowerCase();
        const isAssetPath = cleanPath.startsWith('assets/') || reqExt !== '';
        if (isAssetPath) {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Not Found');
          return;
        }
        fileToServe = indexHtmlPath;
      }

      if (!fs.existsSync(fileToServe)) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Application bundle missing (dist/index.html not found).');
        return;
      }

      const ext = path.extname(fileToServe).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Cache-Control': ext === '.html' ? 'no-cache, no-store, must-revalidate' : 'public, max-age=3600',
      });
      fs.createReadStream(fileToServe).pipe(res);
    } catch {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Internal Error');
    }
  });

  let boundAddress = null;
  let lastErr = null;
  for (const port of PREFERRED_PORTS) {
    try {
      boundAddress = await listenOnPort(server, port);
      break;
    } catch (err) {
      lastErr = err;
    }
  }
  if (!boundAddress) {
    throw lastErr || new Error('Failed to bind local desktop server');
  }

  staticServer = server;
  serverUrl = `http://127.0.0.1:${boundAddress.port}`;
  return serverUrl;
}

function configureNativeMenu() {
  if (process.platform !== 'darwin') {
    Menu.setApplicationMenu(null);
    return;
  }
  const template = [
    {
      label: 'PDF MASTER',
      submenu: [{ role: 'about' }, { type: 'separator' }, { role: 'quit' }],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

async function createMainWindow() {
  if (!serverUrl) {
    await startStaticServer();
  }

  const prefs = loadDesktopPrefs();
  const initialBounds = getSafeWindowBounds(prefs.windowBounds);
  const iconPath = path.join(__dirname, 'icon.png');

  mainWindow = new BrowserWindow({
    ...initialBounds,
    minWidth: 640,
    minHeight: 560,
    frame: false,
    autoHideMenuBar: true,
    show: false,
    title: 'PDF MASTER',
    ...(fs.existsSync(iconPath) ? { icon: iconPath } : {}),
    backgroundColor: '#1B1F26',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (prefs.windowBounds && prefs.windowBounds.isMaximized) {
      mainWindow.maximize();
    }
    mainWindow.show();
    emitWindowState();
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || !mainWindow || mainWindow.isDestroyed()) return;
    if (input.key === 'F11') {
      event.preventDefault();
      mainWindow.setFullScreen(!mainWindow.isFullScreen());
      emitWindowState();
    } else if (
      input.key === 'F12' ||
      ((input.control || input.meta) && input.shift && input.key.toLowerCase() === 'i')
    ) {
      event.preventDefault();
      mainWindow.webContents.toggleDevTools();
    } else if (
      (input.control || input.meta) &&
      input.shift &&
      input.key.toLowerCase() === 'r'
    ) {
      event.preventDefault();
      mainWindow.webContents.reloadIgnoringCache();
    }
  });

  let boundsTimer = null;
  const scheduleBoundsSave = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (boundsTimer) clearTimeout(boundsTimer);
    boundsTimer = setTimeout(() => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      const isMaximized = mainWindow.isMaximized();
      const prev = loadDesktopPrefs().windowBounds || {};
      const nextBounds = isMaximized
        ? { ...prev, isMaximized: true }
        : { ...mainWindow.getNormalBounds(), isMaximized: false };
      saveDesktopPrefs({ windowBounds: nextBounds });
    }, 250);
  };

  mainWindow.on('maximize', () => {
    emitWindowState();
    scheduleBoundsSave();
  });
  mainWindow.on('unmaximize', () => {
    emitWindowState();
    scheduleBoundsSave();
  });
  mainWindow.on('enter-full-screen', emitWindowState);
  mainWindow.on('leave-full-screen', emitWindowState);
  mainWindow.on('resize', scheduleBoundsSave);
  mainWindow.on('move', scheduleBoundsSave);

  let retriedLoad = false;
  mainWindow.webContents.on('did-fail-load', () => {
    if (!mainWindow || retriedLoad) return;
    retriedLoad = true;
    setTimeout(() => {
      if (mainWindow && !mainWindow.isDestroyed() && serverUrl) {
        void mainWindow.loadURL(serverUrl);
      }
    }, 300);
  });

  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    if (details.reason === 'crashed' && mainWindow && !mainWindow.isDestroyed() && serverUrl) {
      void mainWindow.loadURL(serverUrl);
    }
  });

  configureNativeMenu();
  await mainWindow.loadURL(serverUrl);

  mainWindow.on('closed', () => {
    if (boundsTimer) clearTimeout(boundsTimer);
    mainWindow = null;
  });
}

const initialPdfPath = extractPdfPathFromArgs(process.argv.slice(1));
if (initialPdfPath) {
  pendingPdfPayload = readPdfPayload(initialPdfPath);
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, commandLine) => {
    const nextPdf = extractPdfPathFromArgs(commandLine.slice(1));
    if (nextPdf) {
      const payload = readPdfPayload(nextPdf);
      if (payload) {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('pm-open-external-pdf', payload);
        } else {
          pendingPdfPayload = payload;
        }
      }
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    ipcMain.handle('pm:consume-pending-pdf', () => {
      const out = pendingPdfPayload;
      pendingPdfPayload = null;
      return out;
    });

    ipcMain.handle('pm:set-language', (_event, lang) => {
      currentLanguage = lang === 'bn' ? 'bn' : 'en';
      return { ok: true };
    });

    ipcMain.handle('pm:set-theme-background', (_event, isDark) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.setBackgroundColor(isDark ? '#14171D' : '#F3F4F6');
      }
      return { ok: true };
    });

    ipcMain.handle('pm:window-minimize', () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.minimize();
      }
      return { ok: true };
    });

    ipcMain.handle('pm:window-toggle-maximize', () => {
      if (!mainWindow || mainWindow.isDestroyed()) return { isMaximized: false };
      if (mainWindow.isMaximized()) {
        mainWindow.unmaximize();
      } else {
        mainWindow.maximize();
      }
      emitWindowState();
      return { isMaximized: mainWindow.isMaximized() };
    });

    ipcMain.handle('pm:window-close', () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.close();
      }
      return { ok: true };
    });

    ipcMain.handle('pm:window-state', () => ({
      isMaximized: mainWindow && !mainWindow.isDestroyed() ? mainWindow.isMaximized() : false,
      isFullscreen: mainWindow && !mainWindow.isDestroyed() ? mainWindow.isFullScreen() : false,
    }));

    ipcMain.handle('pm:open-pdf-dialog', async () => openPdfViaDialog());
    ipcMain.handle('pm:get-recent-files', () => getRecentDesktopFiles());
    ipcMain.handle('pm:clear-recent-files', () => {
      saveDesktopPrefs({ recentFiles: [] });
      if (typeof app.clearRecentDocuments === 'function') {
        app.clearRecentDocuments();
      }
      return { ok: true };
    });
    ipcMain.handle('pm:open-recent-file', (_event, filePath) => {
      if (!filePath || typeof filePath !== 'string') return { ok: false };
      const payload = readPdfPayload(filePath);
      if (!payload) return { ok: false };
      return {
        ok: true,
        name: payload.name,
        filePath: payload.filePath,
        bytes: payload.bytes,
      };
    });

    ipcMain.handle('pm:shell-action', (_event, action) => {
      if (!mainWindow || mainWindow.isDestroyed()) return { ok: false };
      if (action === 'reload') {
        mainWindow.webContents.reload();
      } else if (action === 'forceReload') {
        mainWindow.webContents.reloadIgnoringCache();
      } else if (action === 'toggleFullscreen') {
        mainWindow.setFullScreen(!mainWindow.isFullScreen());
        emitWindowState();
      } else if (action === 'toggleDevTools') {
        mainWindow.webContents.toggleDevTools();
      } else if (action === 'quit') {
        app.quit();
      }
      return { ok: true };
    });

    ipcMain.handle('pm:save-file', async (_event, filename, rawBytes) => {
      const prefs = loadDesktopPrefs();
      const fallbackDir = app.getPath('documents') || app.getPath('downloads');
      const defaultDir =
        prefs.lastSaveDir && fs.existsSync(prefs.lastSaveDir) ? prefs.lastSaveDir : fallbackDir;
      const targetWindow = mainWindow || BrowserWindow.getFocusedWindow();
      const safeName = typeof filename === 'string' && filename.trim() ? filename.trim() : 'document.pdf';
      const ext = path.extname(safeName).replace(/^\./, '').toLowerCase();
      const filterMap = {
        pdf: { name: 'PDF Document', extensions: ['pdf'] },
        docx: { name: 'Word Document', extensions: ['docx'] },
        xlsx: { name: 'Excel Spreadsheet', extensions: ['xlsx'] },
        txt: { name: 'Text File', extensions: ['txt'] },
        png: { name: 'PNG Image', extensions: ['png'] },
        jpg: { name: 'JPEG Image', extensions: ['jpg', 'jpeg'] },
        jpeg: { name: 'JPEG Image', extensions: ['jpg', 'jpeg'] },
        json: { name: 'JSON Backup', extensions: ['json'] },
        zip: { name: 'ZIP Archive', extensions: ['zip'] },
      };
      const primaryFilter = filterMap[ext] || (ext ? { name: `${ext.toUpperCase()} File`, extensions: [ext] } : null);
      const filters = primaryFilter
        ? [primaryFilter, { name: 'All Files', extensions: ['*'] }]
        : [{ name: 'All Files', extensions: ['*'] }];

      const dialogOptions = {
        title: currentLanguage === 'bn' ? 'লোকাল স্টোরেজে সেভ করুন' : 'Save to Local Storage',
        defaultPath: path.join(defaultDir, safeName),
        filters,
      };

      const res = targetWindow
        ? await dialog.showSaveDialog(targetWindow, dialogOptions)
        : await dialog.showSaveDialog(dialogOptions);

      if (res.canceled || !res.filePath) {
        return { canceled: true, saved: false };
      }

      saveDesktopPrefs({ lastSaveDir: path.dirname(res.filePath) });

      const nodeBuffer = Buffer.isBuffer(rawBytes)
        ? rawBytes
        : ArrayBuffer.isView(rawBytes)
        ? Buffer.from(rawBytes.buffer, rawBytes.byteOffset, rawBytes.byteLength)
        : rawBytes instanceof ArrayBuffer
        ? Buffer.from(rawBytes)
        : Buffer.from(rawBytes || []);

      await fs.promises.writeFile(res.filePath, nodeBuffer);
      return { canceled: false, saved: true, filePath: res.filePath };
    });

    await createMainWindow();
  });

  app.on('window-all-closed', () => {
    if (staticServer) {
      staticServer.close();
      staticServer = null;
      serverUrl = '';
    }
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
