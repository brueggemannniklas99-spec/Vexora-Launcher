const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');
const { pathToFileURL } = require('url');

const DEFAULT_URL = 'https://project-ancient-backend.onrender.com';
const SETTINGS_DIR = path.join(app.getPath('appData'), 'VEXORA');
const SETTINGS_FILE = path.join(SETTINGS_DIR, 'settings.json');

// Same keys as the old C# launcher, so settings.json carries over.
const DEFAULTS = {
  Token: '', Username: '', InstallPath: '', Builds: [], SelectedBuild: '',
  CloseOnLaunch: false, AccentHex: '#8B3DFF', LastPlayed: '', Launches: 0,
  Background: '', BackgroundStrength: 45, Glows: true, WindowSize: 0, StartPage: 0,
  OnTop: false, Sounds: false, ToastSeconds: 3, ConfirmLaunch: false,
  MinimizeOnLaunch: false, HighPriority: false, LaunchArgs: '', RememberEmail: false,
  Email: '', RefreshSeconds: 60, Snow: true
};

function loadSettings() {
  let s = {};
  try { s = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')); } catch { /* first run */ }
  s = { ...DEFAULTS, ...s };
  if (!Array.isArray(s.Builds)) s.Builds = [];
  if (s.Builds.length === 0 && s.InstallPath) {
    s.Builds.push({ Name: 'Fortnite 5.41', Path: s.InstallPath });
    s.SelectedBuild = s.InstallPath;
  }
  return s;
}

function saveSettings(s) {
  try {
    fs.mkdirSync(SETTINGS_DIR, { recursive: true });
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(s));
    return true;
  } catch { return false; }
}

const clientExe = (install) =>
  path.join(install, 'FortniteGame', 'Binaries', 'Win64', 'FortniteClient-Win64-Shipping.exe');

function splitArgs(str) {
  const out = []; let cur = ''; let q = false;
  for (const ch of String(str || '')) {
    if (ch === '"') q = !q;
    else if (/\s/.test(ch) && !q) { if (cur) { out.push(cur); cur = ''; } }
    else cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

const sizes = { 0: [1260, 780], 1: [1100, 700], 2: [1500, 920] };
let win;

function createWindow() {
  const cfg = loadSettings();
  const [w, h] = sizes[cfg.WindowSize] || sizes[0];
  win = new BrowserWindow({
    width: w, height: h, minWidth: 980, minHeight: 640,
    title: 'VEXORA',
    icon: path.join(__dirname, 'VEXORA.ico'),
    backgroundColor: '#000000',
    alwaysOnTop: !!cfg.OnTop,
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#00000000', symbolColor: '#ffffff', height: 38 },
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  win.removeMenu();
  win.loadFile(path.join(__dirname, 'index.html'));
  // never navigate the launcher itself away from its page
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
}

const lock = app.requestSingleInstanceLock();
if (!lock) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(createWindow);
  app.on('window-all-closed', () => app.quit());
}

// ---------------- settings ----------------
ipcMain.handle('settings:get', () => loadSettings());
ipcMain.handle('settings:save', (_e, s) => saveSettings(s));
ipcMain.handle('settings:openFolder', () => shell.openPath(SETTINGS_DIR));

// ---------------- backend requests (done here so there is no CORS) ----------------
ipcMain.handle('api', async (_e, req) => {
  const { method = 'GET', path: p, body, token, timeout = 60000 } = req || {};
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  const t0 = Date.now();
  try {
    const headers = {};
    if (token) headers.Authorization = 'Bearer ' + token;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(DEFAULT_URL + p, {
      method, headers, signal: ctrl.signal,
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not json */ }
    return { ok: res.ok, status: res.status, json, ms: Date.now() - t0 };
  } catch (e) {
    return { ok: false, status: 0, error: e && e.name === 'AbortError' ? 'timeout' : 'network', ms: Date.now() - t0 };
  } finally { clearTimeout(timer); }
});

// ---------------- library / game ----------------
ipcMain.handle('build:pick', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Pick the folder that contains FortniteGame', properties: ['openDirectory']
  });
  if (r.canceled || !r.filePaths[0]) return { canceled: true };
  let chosen = r.filePaths[0];
  if (!fs.existsSync(clientExe(chosen))) {
    const parent = path.dirname(chosen);
    if (fs.existsSync(clientExe(parent))) chosen = parent;
  }
  if (!fs.existsSync(clientExe(chosen))) return { error: 'noexe' };
  return { path: chosen, name: path.basename(chosen) || chosen };
});

ipcMain.handle('build:exists', (_e, p) => fs.existsSync(clientExe(p)));
ipcMain.handle('shell:openPath', (_e, p) => shell.openPath(String(p)));
ipcMain.handle('shell:openUrl', (_e, u) => {
  if (/^https:\/\//i.test(String(u))) return shell.openExternal(String(u));
});

ipcMain.handle('game:launch', (_e, { path: install, args, highPriority }) => {
  const exe = clientExe(install);
  if (!fs.existsSync(exe)) return { ok: false, error: 'The game files for this build are missing.' };
  const argv = splitArgs(args);
  const cwd = path.dirname(exe);
  const run = (cmd, a, opts) => new Promise((resolve) => {
    let child;
    try { child = spawn(cmd, a, { cwd, detached: true, stdio: 'ignore', windowsHide: false, ...opts }); }
    catch (e) { return resolve({ ok: false, error: e.message }); }
    child.once('error', (e) => resolve({ ok: false, error: e.message, code: e.code, errno: e.errno }));
    child.once('spawn', () => {
      if (highPriority) { try { os.setPriority(child.pid, os.constants.priority.PRIORITY_HIGH); } catch { /* ignore */ } }
      child.unref();
      resolve({ ok: true });
    });
  });
  return run(exe, argv, {}).then(async (r) => {
    // the exe may ask for administrator rights: let the shell show the prompt
    if (!r.ok && process.platform === 'win32' && (r.errno === 740 || r.errno === -740 || /elevation|740/i.test(r.error || ''))) {
      return run('cmd', ['/c', 'start', '""', '/D', cwd, exe, ...argv], { windowsHide: true, windowsVerbatimArguments: true });
    }
    return r;
  });
});

// ---------------- window ----------------
ipcMain.handle('win:minimize', () => win && win.minimize());
ipcMain.handle('win:close', () => win && win.close());
ipcMain.handle('win:onTop', (_e, v) => win && win.setAlwaysOnTop(!!v));
ipcMain.handle('win:size', (_e, n) => {
  const [w, h] = sizes[n] || sizes[0];
  if (win) { win.setSize(w, h); win.center(); }
});

ipcMain.handle('pick:image', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Choose background image', properties: ['openFile'],
    filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg'] }]
  });
  return r.canceled ? null : r.filePaths[0];
});

// season artwork: season.jpg|png next to the exe, in a Content folder there, or inside the app
ipcMain.handle('asset:season', () => {
  const dirs = [];
  if (process.env.PORTABLE_EXECUTABLE_DIR) dirs.push(process.env.PORTABLE_EXECUTABLE_DIR);
  dirs.push(path.dirname(process.execPath), path.join(path.dirname(process.execPath), 'Content'), __dirname);
  for (const d of dirs) for (const n of ['season.jpg', 'season.png']) {
    const f = path.join(d, n);
    if (fs.existsSync(f)) return pathToFileURL(f).href;
  }
  return null;
});
ipcMain.handle('asset:fileUrl', (_e, p) => (p && fs.existsSync(p)) ? pathToFileURL(p).href : null);
