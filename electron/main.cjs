/**
 * RJSP Media Player — Native Windows Electron Main Process
 * Made by: (RJSP) Rodney Jan S. Parian
 *
 * Loads the EXACT same React + Tailwind UI build (dist/) used in Web Preview
 * via a lightweight custom local protocol so all asset paths, fonts, and styles
 * render identically with zero browser dependency.
 */

const { app, BrowserWindow, dialog, ipcMain, protocol, screen, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { FfmpegEngine } = require('./ffmpeg.cjs');

const VERSION_MANIFEST = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', 'version.json'), 'utf8')
);

const APP_TITLE = VERSION_MANIFEST.appName || 'RJSP Media Player';
const DIST_DIR = path.join(__dirname, '..', 'dist');
const ICON_ICO = path.join(__dirname, '..', 'build', 'icons', 'icon.ico');
const ICON_PNG = path.join(__dirname, '..', 'build', 'icons', 'icon-256.png');
const STATE_FILE = () => path.join(app.getPath('userData'), 'window-state.json');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
};

// Register privileged custom protocol before app ready
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'rjsp-app',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
]);

/** @type {BrowserWindow | null} */
let mainWindow = null;
let savedNormalBoundsBeforeMini = null;
let isMiniMode = false;
let saveStateTimer = null;
const distAssetCache = new Map();
const ffmpegEngine = new FfmpegEngine();
let pendingStartupFiles = process.argv.slice(1).filter((a) => !a.startsWith('-') && fs.existsSync(a));

// Enable hardware rasterization for smooth low-CPU playback without zero-copy frame pool stalls
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('disable-background-media-suspend');

function clampToWorkArea(bounds, workArea, minWidth = 200, minHeight = 140) {
  const effectiveMinW = Math.min(minWidth, workArea.width);
  const effectiveMinH = Math.min(minHeight, workArea.height);
  const width = Math.max(effectiveMinW, Math.min(Math.round(bounds.width), workArea.width));
  const height = Math.max(effectiveMinH, Math.min(Math.round(bounds.height), workArea.height));
  const maxX = workArea.x + Math.max(0, workArea.width - width);
  const maxY = workArea.y + Math.max(0, workArea.height - height);
  const x = Math.max(workArea.x, Math.min(Math.round(bounds.x), maxX));
  const y = Math.max(workArea.y, Math.min(Math.round(bounds.y), maxY));
  return { x, y, width, height };
}

function getSafeInitialWindowState() {
  const primary = screen.getPrimaryDisplay().workArea;
  const defaultWidth = Math.min(1380, Math.round(primary.width * 0.86));
  const defaultHeight = Math.min(860, Math.round(primary.height * 0.86));
  const fallback = {
    width: Math.max(Math.min(960, primary.width), defaultWidth),
    height: Math.max(Math.min(620, primary.height), defaultHeight),
    x: primary.x + Math.round((primary.width - defaultWidth) / 2),
    y: primary.y + Math.round((primary.height - defaultHeight) / 2),
    isMaximized: false,
  };

  try {
    if (!fs.existsSync(STATE_FILE())) return fallback;
    const saved = JSON.parse(fs.readFileSync(STATE_FILE(), 'utf8'));
    if (!saved || typeof saved.width !== 'number' || typeof saved.height !== 'number') {
      return fallback;
    }

    const display = screen.getDisplayMatching({
      x: saved.x ?? primary.x,
      y: saved.y ?? primary.y,
      width: saved.width,
      height: saved.height,
    });
    const clamped = clampToWorkArea(
      {
        x: saved.x ?? fallback.x,
        y: saved.y ?? fallback.y,
        width: saved.width,
        height: saved.height,
      },
      display.workArea
    );
    return { ...clamped, isMaximized: Boolean(saved.isMaximized) };
  } catch {
    return fallback;
  }
}

function flushWindowState() {
  if (saveStateTimer) {
    clearTimeout(saveStateTimer);
    saveStateTimer = null;
  }
  if (!mainWindow || mainWindow.isDestroyed()) return;
  try {
    const isMaximized = mainWindow.isMaximized();
    const bounds = isMaximized ? mainWindow.getNormalBounds() : mainWindow.getBounds();
    fs.mkdirSync(path.dirname(STATE_FILE()), { recursive: true });
    fs.writeFileSync(STATE_FILE(), JSON.stringify({ ...bounds, isMaximized }, null, 2), 'utf8');
  } catch {
    // Non-fatal
  }
}

function scheduleSaveWindowState() {
  if (saveStateTimer) clearTimeout(saveStateTimer);
  saveStateTimer = setTimeout(() => {
    saveStateTimer = null;
    flushWindowState();
  }, 250);
}

function ensureWindowOnScreen() {
  if (!mainWindow || mainWindow.isDestroyed() || mainWindow.isMaximized()) return;
  const current = mainWindow.getBounds();
  const display = screen.getDisplayMatching(current);
  const clamped = clampToWorkArea(current, display.workArea);
  if (
    clamped.x !== current.x ||
    clamped.y !== current.y ||
    clamped.width !== current.width ||
    clamped.height !== current.height
  ) {
    mainWindow.setBounds(clamped);
  }
}

function getAppIconPath() {
  if (process.platform === 'win32' && fs.existsSync(ICON_ICO)) return ICON_ICO;
  if (fs.existsSync(ICON_PNG)) return ICON_PNG;
  return undefined;
}

function createWindow() {
  const initial = getSafeInitialWindowState();

  mainWindow = new BrowserWindow({
    title: APP_TITLE,
    x: initial.x,
    y: initial.y,
    width: initial.width,
    height: initial.height,
    minWidth: 200,
    minHeight: 140,
    frame: false,
    autoHideMenuBar: true,
    backgroundColor: '#18191b',
    icon: getAppIconPath(),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    if (!mainWindow) return;
    if (initial.isMaximized) {
      mainWindow.maximize();
    }
    mainWindow.show();
  });

  mainWindow.webContents.on('did-finish-load', () => {
    if (pendingStartupFiles.length > 0 && mainWindow && !mainWindow.isDestroyed()) {
      const files = [...pendingStartupFiles];
      pendingStartupFiles = [];
      mainWindow.webContents.send('rjsp:open-files', files);
    }
  });

  mainWindow.on('maximize', () => {
    mainWindow?.webContents.send('rjsp:maximized-change', true);
    scheduleSaveWindowState();
  });

  mainWindow.on('unmaximize', () => {
    mainWindow?.webContents.send('rjsp:maximized-change', false);
    scheduleSaveWindowState();
  });

  mainWindow.on('resize', () => {
    if (!isMiniMode && !mainWindow.isFullScreen()) scheduleSaveWindowState();
  });
  mainWindow.on('move', () => {
    if (!isMiniMode && !mainWindow.isFullScreen()) scheduleSaveWindowState();
  });
  mainWindow.on('close', () => {
    if (!isMiniMode && !mainWindow.isFullScreen()) flushWindowState();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // Prevent unintended external windows inside the player frame
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  if (process.env.RJSP_DEV_URL) {
    void mainWindow.loadURL(process.env.RJSP_DEV_URL);
  } else {
    void mainWindow.loadURL('rjsp-app://local/index.html');
  }
}

// Single-instance lock so launching a second file reuses the existing window
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
      const mediaArgs = argv.slice(1).filter((a) => !a.startsWith('-') && fs.existsSync(a));
      if (mediaArgs.length > 0) {
        mainWindow.webContents.send('rjsp:open-files', mediaArgs);
      }
    }
  });
}

app.whenReady().then(() => {
  app.setAppUserModelId('com.rjsp.mediaplayer');

  // Serve built React UI identically to Web Preview via async cached custom protocol
  protocol.handle('rjsp-app', async (request) => {
    const reqUrl = new URL(request.url);
    let pathname = decodeURIComponent(reqUrl.pathname);
    if (pathname === '/' || pathname === '') pathname = '/index.html';

    const resolved = path.normalize(path.join(DIST_DIR, pathname));
    if (!resolved.startsWith(DIST_DIR)) {
      return new Response('Forbidden', { status: 403 });
    }

    const cached = distAssetCache.get(resolved);
    const isHashedAsset = pathname.startsWith('/assets/');

    if (cached) {
      return new Response(cached.data, {
        status: 200,
        headers: isHashedAsset
          ? {
              'Content-Type': cached.contentType,
              'Cache-Control': 'public, max-age=31536000, immutable',
            }
          : { 'Content-Type': cached.contentType },
      });
    }

    let targetPath = resolved;
    try {
      const st = await fs.promises.stat(resolved);
      if (!st.isFile()) targetPath = path.join(DIST_DIR, 'index.html');
    } catch {
      targetPath = path.join(DIST_DIR, 'index.html');
    }

    const ext = path.extname(targetPath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const data = await fs.promises.readFile(targetPath);
    if (distAssetCache.size < 64) {
      distAssetCache.set(resolved, { data, contentType });
    }
    return new Response(data, {
      status: 200,
      headers: isHashedAsset
        ? { 'Content-Type': contentType, 'Cache-Control': 'public, max-age=31536000, immutable' }
        : { 'Content-Type': contentType },
    });
  });

  // Automatically adapt if monitors are added, removed, or Windows scaling changes
  screen.on('display-metrics-changed', ensureWindowOnScreen);
  screen.on('display-removed', ensureWindowOnScreen);

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  ffmpegEngine.shutdown();
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  ffmpegEngine.shutdown();
});

// Secure IPC handlers
ipcMain.handle('rjsp:minimize', () => {
  mainWindow?.minimize();
});

ipcMain.handle('rjsp:toggle-maximize', () => {
  if (!mainWindow) return false;
  if (mainWindow.isMaximized()) {
    mainWindow.unmaximize();
    return false;
  }
  mainWindow.maximize();
  return true;
});

ipcMain.handle('rjsp:close', () => {
  mainWindow?.close();
});

ipcMain.handle('rjsp:is-maximized', () => {
  return Boolean(mainWindow?.isMaximized());
});

ipcMain.handle('rjsp:get-version', () => {
  return `${VERSION_MANIFEST.displayVersion} (Build Kit ${VERSION_MANIFEST.buildKitVersion})`;
});

ipcMain.handle('rjsp:set-always-on-top', (_event, enabled) => {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  const flag = Boolean(enabled);
  mainWindow.setAlwaysOnTop(flag, 'floating');
  return mainWindow.isAlwaysOnTop();
});

ipcMain.handle('rjsp:set-mini-mode', (_event, enabled) => {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  const nextMini = Boolean(enabled);
  if (nextMini === isMiniMode) return isMiniMode;

  if (nextMini) {
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    savedNormalBoundsBeforeMini = mainWindow.getBounds();
    isMiniMode = true;
    mainWindow.setMinimumSize(200, 140);
    const display = screen.getDisplayMatching(savedNormalBoundsBeforeMini);
    const work = display.workArea;
    const miniW = Math.min(460, work.width);
    const miniH = Math.min(280, work.height);
    const x = work.x + Math.max(0, work.width - miniW - 24);
    const y = work.y + Math.max(0, work.height - miniH - 24);
    mainWindow.setBounds({ x, y, width: miniW, height: miniH });
    mainWindow.setAlwaysOnTop(true, 'floating');
  } else {
    isMiniMode = false;
    mainWindow.setAlwaysOnTop(false);
    mainWindow.setMinimumSize(200, 140);
    if (savedNormalBoundsBeforeMini) {
      const display = screen.getDisplayMatching(savedNormalBoundsBeforeMini);
      const clamped = clampToWorkArea(savedNormalBoundsBeforeMini, display.workArea);
      mainWindow.setBounds(clamped);
      savedNormalBoundsBeforeMini = null;
    }
  }
  return isMiniMode;
});

ipcMain.handle('rjsp:ffmpeg-status', async () => {
  const port = await ffmpegEngine.ensureServer().catch(() => 0);
  return { available: ffmpegEngine.isAvailable(), port };
});

ipcMain.handle('rjsp:probe-media', async (_event, source) => {
  return ffmpegEngine.probeMedia(source);
});

ipcMain.handle('rjsp:get-direct-media-url', async (_event, source) => {
  return ffmpegEngine.getDirectMediaUrl(source);
});

ipcMain.handle('rjsp:get-remux-url', async (_event, opts) => {
  return ffmpegEngine.getRemuxUrl(opts || {});
});

ipcMain.handle('rjsp:extract-subtitle', async (_event, opts) => {
  if (!opts || typeof opts.source !== 'string') return null;
  return ffmpegEngine.extractSubtitleSrt(opts.source, opts.subtitleStreamIndex);
});

ipcMain.handle('rjsp:open-media-dialog', async () => {
  if (!mainWindow) return [];
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Open Media Files — RJSP Media Player',
    properties: ['openFile', 'multiSelections'],
    filters: [
      {
        name: 'Video & Audio Files',
        extensions: [
          'mp4', 'm4v', 'mkv', 'webm', 'mov', 'avi', 'flv', 'wmv', 'ogv', 'ts', 'mts', 'm2ts',
          'mpg', 'mpeg', '3gp', 'vob', 'mp3', 'flac', 'wav', 'ogg', 'opus', 'aac', 'm4a', 'wma',
          'ac3', 'dts', 'aiff', 'alac', 'm3u', 'm3u8',
        ],
      },
      { name: 'All Files', extensions: ['*'] },
    ],
  });

  if (res.canceled) return [];
  return res.filePaths.map((p) => ({
    path: p,
    name: path.basename(p),
    size: fs.existsSync(p) ? fs.statSync(p).size : 0,
  }));
});

ipcMain.handle('rjsp:open-subtitle-dialog', async () => {
  if (!mainWindow) return null;
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Load Subtitle Track — RJSP Media Player',
    properties: ['openFile'],
    filters: [{ name: 'Subtitles', extensions: ['srt', 'vtt', 'ass', 'ssa'] }],
  });
  if (res.canceled || res.filePaths.length === 0) return null;
  const p = res.filePaths[0];
  return {
    name: path.basename(p),
    content: fs.readFileSync(p, 'utf8'),
  };
});
