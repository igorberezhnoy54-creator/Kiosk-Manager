'use strict';

// Kiosk Manager — Windows Electron client (Phase 5).
// [Agent: Client-Windows] [Phase 5]

const { app, BrowserWindow, ipcMain, globalShortcut, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('node:url');

let mainWindow = null;

// Запуск от root (киоск-VM / отладка): sandbox Electron без флага не
// стартует. На Windows process.getuid отсутствует — guard безопасен.
if (typeof process.getuid === 'function' && process.getuid() === 0) {
  app.commandLine.appendSwitch('no-sandbox');
}

// Upper bound for backend requests: a hanging TCP connection must not
// stall polling/heartbeat forever (spec: preset poll 20 s, heartbeat 30 s).
const API_TIMEOUT_MS = 10000;

// ---------- Config ----------

function configWritePath() {
  // The setup screen persists the address here (per-user, no admin rights).
  return path.join(app.getPath('userData'), 'config.json');
}

function readConfig() {
  // Priority: config saved by the setup screen (userData), then config.json
  // next to the executable (packaged) / source (dev) for advanced overrides.
  // There is NO baked-in default: the server address is entered manually
  // after installation via the setup screen.
  const candidates = [configWritePath()];
  if (app.isPackaged) {
    candidates.push(path.join(path.dirname(app.getPath('exe')), 'config.json'));
  }
  candidates.push(path.join(__dirname, 'config.json'));

  for (const file of candidates) {
    try {
      const raw = fs.readFileSync(file, 'utf8');
      const cfg = JSON.parse(raw);
      if (cfg && typeof cfg.api_base === 'string' && cfg.api_base.trim().length > 0) {
        return { api_base: cfg.api_base.trim().replace(/\/+$/, ''), source: file };
      }
    } catch (_err) {
      // Try the next candidate.
    }
  }
  // Not configured yet: the setup screen will be shown.
  return { api_base: '', source: null };
}

function writeConfig(apiBase) {
  const p = configWritePath();
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify({ api_base: apiBase }, null, 2), 'utf8');
}

let CONFIG = { api_base: '', source: null };
let setupWindow = null;

// ---------- Window ----------

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 720,
    fullscreen: true,
    frame: false,
    alwaysOnTop: true,
    resizable: false,
    show: false,
    backgroundColor: '#000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      // v1.1.1: рендерер грузится с file:// (trustworthy origin) — Chromium
      // блокировал http:// iframe/url-слоты как mixed content (белый экран).
      // webSecurity:false снимает блокировку; киоск-окно грузит только
      // локальный рендерер + доверенные страницы слотов, API ходит через IPC.
      webSecurity: false
    }
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  // Kiosk integrity: the main frame must stay on the renderer page.
  // Sub-frame (iframe) navigations are not covered by this handler.
  const rendererUrl = pathToFileURL(path.join(__dirname, 'renderer', 'index.html')).href;
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url !== rendererUrl) {
      event.preventDefault();
    }
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    try {
      mainWindow.setAlwaysOnTop(true);
    } catch (_err) {
      // Non-fatal: keep running without forced top-most state.
    }
    // Some Electron builds expose an internal kiosk helper.
    if (typeof mainWindow.setKiosk === 'function') {
      try {
        mainWindow.setKiosk(true);
      } catch (_err) {
        // Not available on this platform/build; ignore.
      }
    }
    if (mainWindow.isVisible()) {
      mainWindow.focus();
    }
  });

  // Re-assert kiosk-like behaviour whenever the window is shown again.
  mainWindow.on('show', () => {
    try {
      mainWindow.setAlwaysOnTop(true);
    } catch (_err) {
      // Ignore.
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// ---------- Setup window (manual server address after installation) ----------

function createSetupWindow() {
  if (setupWindow && !setupWindow.isDestroyed()) {
    setupWindow.focus();
    return;
  }
  setupWindow = new BrowserWindow({
    width: 560,
    height: 460,
    resizable: false,
    fullscreen: false,
    frame: true,
    alwaysOnTop: true,
    backgroundColor: '#0f172a',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });
  const setupUrl = pathToFileURL(path.join(__dirname, 'renderer', 'setup.html')).href;
  setupWindow.loadFile(path.join(__dirname, 'renderer', 'setup.html'));
  setupWindow.webContents.on('will-navigate', (event, url) => {
    if (url !== setupUrl) event.preventDefault();
  });
  setupWindow.on('closed', () => {
    setupWindow = null;
  });
}

// ---------- IPC ----------

ipcMain.handle('api-call', async (_event, apiPath, method, body, token) => {
  const url = CONFIG.api_base + apiPath;
  const options = {
    method: (method || 'GET').toUpperCase(),
    headers: {}
  };
  if (body !== null && body !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  if (token) {
    options.headers['X-Kiosk-Token'] = String(token);
  }
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), API_TIMEOUT_MS);
  try {
    const response = await fetch(url, Object.assign({ signal: controller.signal }, options));
    let data = null;
    try {
      data = await response.json();
    } catch (_err) {
      data = null;
    }
    return { ok: response.ok, status: response.status, data };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      data: null,
      error: (err && err.name === 'AbortError')
        ? 'timeout'
        : (err && err.message ? err.message : 'network-error')
    };
  } finally {
    clearTimeout(timeoutId);
  }
});

ipcMain.handle('get-config', () => {
  return { api_base: CONFIG.api_base };
});

// save-config (setup screen): persist the manually entered server address,
// then start (or reload) the kiosk window with it.
ipcMain.handle('save-config', (_event, apiBase) => {
  if (typeof apiBase !== 'string') {
    return { ok: false, error: 'invalid' };
  }
  const url = apiBase.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(url)) {
    return { ok: false, error: 'invalid-url' };
  }
  try {
    writeConfig(url);
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : 'write-failed' };
  }
  CONFIG.api_base = url;
  if (setupWindow && !setupWindow.isDestroyed()) {
    setupWindow.close();
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    // Reconfiguration while the kiosk runs: reload so the renderer picks up
    // the new address via get-config.
    mainWindow.webContents.reload();
  } else {
    createWindow();
  }
  return { ok: true };
});

// open_url (FEATURE-interactive-screens.md §1): open the URL in the OS
// default browser — never inside the kiosk WebView. Only http/https
// schemes are accepted (the renderer filters too; this is the hard gate).
ipcMain.handle('open-external', (_event, url) => {
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) {
    return { ok: false, error: 'invalid-url' };
  }
  return shell.openExternal(url).then(
    () => ({ ok: true }),
    (err) => ({ ok: false, error: err && err.message ? err.message : 'open-failed' })
  );
});

ipcMain.handle('quit', () => {
  app.quit();
});

// ---------- App lifecycle ----------

const gotSingleLock = app.requestSingleInstanceLock();
if (!gotSingleLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    CONFIG = readConfig();

    // Blocking shortcuts: Alt+F4, Ctrl+W, F11 must not exit or toggle chrome.
    const blocked = ['Alt+F4', 'Ctrl+W', 'F11'];
    for (const accelerator of blocked) {
      try {
        globalShortcut.register(accelerator, () => {
          // No-op handler: swallow the key combination.
          return false;
        });
      } catch (_err) {
        // Accelerator unavailable on this system; continue.
      }
    }

    // Also refuse browser-level close requests programmatically.
    // Frame is hidden (frame:false), so the only realistic exits are
    // Alt+F4/Ctrl+W (already swallowed) and app.quit() via IPC.

    // Auto-launch at login (Windows only, built-in API).
    if (process.platform === 'win32') {
      try {
        app.setLoginItemSettings({ openAtLogin: true });
      } catch (_err) {
        // Ignore: autostart may be restricted by policy.
      }
    }

    // Reconfigure at any time: Ctrl+Shift+S re-opens the setup screen.
    try {
      globalShortcut.register('Ctrl+Shift+S', () => {
        createSetupWindow();
      });
    } catch (_err) {
      // Accelerator unavailable; ignore.
    }

    // Server address is entered manually after installation: show the setup
    // screen until it is configured, then run the kiosk.
    if (CONFIG.api_base) {
      createWindow();
    } else {
      createSetupWindow();
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
      }
    });
  });

  app.on('window-all-closed', () => {
    // Kiosk client always runs exactly one window; quit when it closes.
    app.quit();
  });

  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
  });
}
