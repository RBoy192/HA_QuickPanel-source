// HA Quick Panel: main process.
// Owns the panel window, the alert pop-up window, tray icon, hotkey, start-with-Windows,
// settings on disk, the connection to Home Assistant, GitHub backup and self-update.
//
// Files on your PC, in %APPDATA%\HA Quick Panel\:
//   config.json   settings (address, hotkey, zoom, window spot, alerts, auto-hide, backup, updates)
//   token.bin     Home Assistant token, encrypted with Windows' own protection (DPAPI)
//   github.bin    GitHub token for backup and updates, encrypted the same way (optional)
//   buttons.json  what the panel shows: header, cameras, buttons, thermostat, calendar, alerts

const { app, BrowserWindow, Tray, Menu, globalShortcut, ipcMain, screen, shell, safeStorage, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const { HomeAssistant } = require('./ha');
const { Alerts } = require('./alerts');
const { GitHubSync } = require('./sync');
const { Updater } = require('./updater');

if (!app.requestSingleInstanceLock()) { app.quit(); return; }
app.setAppUserModelId('ha.quick.panel');

const DATA = app.getPath('userData');
const FILES = {
  config: path.join(DATA, 'config.json'),
  token: path.join(DATA, 'token.bin'),
  github: path.join(DATA, 'github.bin'),
  buttons: path.join(DATA, 'buttons.json')
};
const DEFAULT_BUTTONS = path.join(__dirname, 'defaults', 'buttons.json');
const MIN = { width: 280, height: 320 };
const DEFAULT_SIZE = { width: 380, height: 760 };
const FADE_MS = 180;

let win = null, toastWin = null, tray = null, boundKey = null, visible = false, fading = false, lastBlurHide = 0, shownAt = 0;
let config = {
  url: 'http://homeassistant.local:8123',
  hotkey: 'Alt+Shift+H',
  zoom: 1,
  startWithWindows: true,
  bounds: null,
  topCamera: null,
  alertsOff: {},
  quiet: true, quietFrom: 23, quietTo: 7,
  autoHide: 0,              // seconds of no mouse activity before hiding; 0 = never
  hideOnBlur: false,
  github: { repo: '' },
  updates: { repo: '', auto: true }
};

// ---------- files ----------
const readJSON = (file, fallback) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return fallback; } };
function writeJSON(file, data) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8'); }
function loadConfig() {
  const saved = readJSON(FILES.config, {});
  config = { ...config, ...saved, github: { ...config.github, ...(saved.github || {}) }, updates: { ...config.updates, ...(saved.updates || {}) } };
}
function saveConfig() { writeJSON(FILES.config, config); scheduleBackup(); }

function readSecret(file) {
  try { const raw = fs.readFileSync(file); return safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(raw) : raw.toString('utf8'); }
  catch (e) { return ''; }
}
function writeSecret(file, value) {
  fs.mkdirSync(DATA, { recursive: true });
  const t = String(value).trim();
  if (!t) { fs.rmSync(file, { force: true }); return; }
  fs.writeFileSync(file, safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(t) : Buffer.from(t, 'utf8'));
}
const getToken = () => readSecret(FILES.token);
const getGitHubToken = () => readSecret(FILES.github);

function ensureButtonsFile() {
  if (!fs.existsSync(FILES.buttons)) { fs.mkdirSync(DATA, { recursive: true }); fs.copyFileSync(DEFAULT_BUTTONS, FILES.buttons); }
}
// v1.0 files have only header/buttons: add the new sections (cameras, calendar, alerts, thermostat)
// once, keeping every button already there. The old file is kept as buttons-v1-backup.json.
function migrateButtons() {
  let cur; try { cur = JSON.parse(fs.readFileSync(FILES.buttons, 'utf8')); } catch (e) { return; }
  if (cur._version >= 2) return;
  const def = readJSON(DEFAULT_BUTTONS, {});
  fs.copyFileSync(FILES.buttons, path.join(DATA, 'buttons-v1-backup.json'));
  const out = { ...def, ...cur, _version: 2, _help: def._help };
  out.header = { ...def.header, ...(cur.header || {}) };
  delete out.header.power; delete out.header.tariff;          // moved under header.electricity
  for (const k of ['cameras', 'calendar', 'alerts']) if (!cur[k]) out[k] = def[k];
  if (Array.isArray(out.buttons) && !out.buttons.some(b => b && b.type === 'thermostat')) {
    const t = (def.buttons || []).find(b => b.type === 'thermostat');
    const at = out.buttons.findIndex(b => b && b.split);
    if (t) out.buttons.splice(at >= 0 ? at + 1 : 0, 0, t);
  }
  writeJSON(FILES.buttons, out);
}
function loadButtons() {
  ensureButtonsFile();
  try { return { ok: true, data: JSON.parse(fs.readFileSync(FILES.buttons, 'utf8')) }; }
  catch (e) { return { ok: false, error: 'buttons.json has a mistake in it: ' + e.message, data: readJSON(DEFAULT_BUTTONS, {}) }; }
}
let watchTimer = null;
function watchButtons() {
  ensureButtonsFile();
  try {
    fs.watch(FILES.buttons, () => {
      clearTimeout(watchTimer);
      watchTimer = setTimeout(() => { send('buttons-changed'); alerts.start(); scheduleBackup(); }, 400);
    });
  } catch (e) { /* the tray's Reload buttons does the same */ }
}
const send = (ch, ...args) => { if (win && !win.isDestroyed()) win.webContents.send(ch, ...args); };

// ---------- Home Assistant, alerts, backup, updates ----------
const ha = new HomeAssistant(() => config, getToken);
const alerts = new Alerts({
  ha,
  getRules: () => (loadButtons().data.alerts || []),
  getSettings: () => config,
  show: t => showToast(t)
});
ha.onStatus = (ok, why) => send('ws-status', ok, why || '');

const sync = new GitHubSync({ getRepo: () => config.github.repo, getToken: getGitHubToken });
let backupTimer = null;
function backupFiles() {
  const { bounds, ...settings } = config;   // window position stays on this PC
  return { 'buttons.json': fs.readFileSync(FILES.buttons, 'utf8'), 'settings.json': JSON.stringify(settings, null, 2) };
}
function scheduleBackup() {
  if (!sync.ready()) return;
  clearTimeout(backupTimer);
  backupTimer = setTimeout(() => runBackup().catch(() => {}), 15000);
}
async function runBackup() {
  try { const s = await sync.push(backupFiles()); send('sync-state', s); return s; }
  catch (e) { sync.status = { ok: false, at: Date.now(), msg: e.message }; send('sync-state', sync.status); throw e; }
}

const updater = new Updater({ app, dataDir: DATA, getRepo: () => config.updates.repo, getToken: getGitHubToken });
async function autoUpdate() {
  if (!app.isPackaged || !config.updates.auto || !config.updates.repo) return;
  try {
    const s = await updater.check();
    if (s.status === 'available') await updater.download();
  } catch (e) { updater.state = { status: 'error', msg: e.message }; }
  send('update-state', updater.state);
}

// ---------- panel window ----------
function onSomeScreen(b) {
  return screen.getAllDisplays().some(d => { const a = d.workArea; return b.x + 60 > a.x && b.x < a.x + a.width - 60 && b.y >= a.y - 10 && b.y < a.y + a.height - 40; });
}
function startBounds() {
  const b = config.bounds;
  if (b && b.width && onSomeScreen(b)) return { x: b.x, y: b.y, width: Math.max(MIN.width, b.width), height: Math.max(MIN.height, b.height) };
  const a = screen.getPrimaryDisplay().workArea;
  const w = (b && b.width) || DEFAULT_SIZE.width, h = Math.min((b && b.height) || DEFAULT_SIZE.height, a.height - 56);
  return { x: a.x + a.width - w - 28, y: a.y + a.height - h - 28, width: w, height: h };
}
let saveTimer = null;
function rememberBounds() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    if (!win || win.isDestroyed() || win.isMinimized()) return;
    config.bounds = win.getBounds(); writeJSON(FILES.config, config);   // position isn't backed up, so no backup here
  }, 400);
}

function createWindow(startHidden) {
  win = new BrowserWindow({
    ...startBounds(),
    minWidth: MIN.width, minHeight: MIN.height,
    frame: false, transparent: true, resizable: false,   // the page draws its own edge handles
    alwaysOnTop: true, skipTaskbar: true,
    maximizable: false, fullscreenable: false, minimizable: false, hasShadow: false,
    show: false, title: 'HA Quick Panel',
    icon: path.join(__dirname, 'icon.png'),
    backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  win.setAlwaysOnTop(true, 'floating');
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.webContents.on('did-finish-load', () => win.webContents.setZoomFactor(config.zoom || 1));
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.on('moved', rememberBounds);
  win.on('resized', rememberBounds);
  win.on('close', e => { if (!app.isQuitting) { e.preventDefault(); fadeOut(); } });
  win.on('blur', () => {
    if (config.hideOnBlur && visible && !fading && Date.now() - shownAt > 500) { lastBlurHide = Date.now(); fadeOut(); }
  });
  win.once('ready-to-show', () => { if (!startHidden) fadeIn(); });
}

function animateOpacity(w, from, to) {
  return new Promise(resolve => {
    const start = Date.now();
    const step = () => {
      if (!w || w.isDestroyed()) return resolve();
      const t = Math.min(1, (Date.now() - start) / FADE_MS), ease = 1 - Math.pow(1 - t, 3);
      w.setOpacity(from + (to - from) * ease);
      if (t < 1) setTimeout(step, 12); else resolve();
    };
    step();
  });
}
async function fadeIn() {
  if (!win || fading) return;
  fading = true;
  win.setOpacity(0); win.show(); win.focus();
  shownAt = Date.now();
  send('shown');
  await animateOpacity(win, 0, 1);
  visible = true; fading = false;
}
async function fadeOut() {
  if (!win || fading || !win.isVisible()) { visible = false; return; }
  fading = true;
  rememberBounds();
  await animateOpacity(win, win.getOpacity(), 0);
  win.hide(); win.setOpacity(1);
  send('hidden');
  visible = false; fading = false;
}
const toggle = () => {
  if (Date.now() - lastBlurHide < 350) return;   // the click that blurred the panel already hid it
  return win && win.isVisible() && visible ? fadeOut() : fadeIn();
};

// ---------- alert pop-ups ----------
let toastReady = null;
function ensureToastWindow() {
  if (toastWin && !toastWin.isDestroyed()) return toastReady;
  const a = screen.getPrimaryDisplay().workArea;
  toastWin = new BrowserWindow({
    width: 400, height: 200, x: a.x + a.width - 412, y: a.y + a.height - 212,
    frame: false, transparent: true, resizable: false, alwaysOnTop: true, skipTaskbar: true,
    focusable: false, show: false, hasShadow: false, backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'toast', 'toast-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  toastWin.setAlwaysOnTop(true, 'screen-saver');
  toastReady = new Promise(resolve => toastWin.webContents.once('did-finish-load', resolve));
  toastWin.loadFile(path.join(__dirname, 'toast', 'toast.html'));
  return toastReady;
}
async function cameraUrl(entity, still) {
  try {
    const st = await ha.rest('/api/states/' + entity);
    const token = st && st.attributes && st.attributes.access_token;
    if (!token) return null;
    return `${ha.base()}/api/${still ? 'camera_proxy' : 'camera_proxy_stream'}/${entity}?token=${token}`;
  } catch (e) { return null; }
}
async function showToast(t) {
  await ensureToastWindow();
  if (t.camera) t.image = await cameraUrl(t.camera, false);
  toastWin.webContents.send('add', t);
  lastToastAt = Date.now();
  if (!toastWin.isVisible()) toastWin.showInactive();
}
// Backstop: a toast lasts at most a few minutes, so a pop-up window still showing 10 minutes after
// the last alert is stuck. Throw it away; the next alert makes a fresh one.
let lastToastAt = 0;
setInterval(() => {
  if (!toastWin || toastWin.isDestroyed() || !toastWin.isVisible()) return;
  if (Date.now() - lastToastAt > 10 * 60 * 1000) { toastWin.destroy(); toastWin = null; toastReady = null; }
}, 60 * 1000);
ipcMain.on('toast-size', (e, h) => {
  if (!toastWin || toastWin.isDestroyed()) return;
  if (h <= 0) { toastWin.hide(); return; }
  const a = screen.getPrimaryDisplay().workArea, height = Math.min(Math.ceil(h) + 12, a.height);
  toastWin.setBounds({ x: a.x + a.width - 412, y: a.y + a.height - height, width: 400, height });
});
ipcMain.handle('toast-action', async (e, action) => {
  if (!action) return;
  if (action.open_camera) {
    await fadeIn();
    if (action.camera) send('focus-camera', action.camera);
    return;
  }
  if (action.service) {
    const [d, s] = action.service.split('.');
    return ha.rest(`/api/services/${d}/${s}`, action.data || {});
  }
});

// ---------- hotkey, tray, start with Windows ----------
function bindHotkey() {
  if (boundKey) globalShortcut.unregister(boundKey);
  boundKey = null;
  try { if (globalShortcut.register(config.hotkey, toggle)) { boundKey = config.hotkey; return true; } } catch (e) {}
  return false;
}
function applyStartWithWindows() {
  if (!app.isPackaged) return;
  app.setLoginItemSettings({ openAtLogin: !!config.startWithWindows, path: process.execPath, args: ['--hidden'] });
}
function buildTrayMenu() {
  return Menu.buildFromTemplate([
    { label: `Show / hide   (${config.hotkey})`, click: toggle },
    { label: 'Settings…', click: () => { fadeIn(); send('open-settings'); } },
    { type: 'separator' },
    { label: 'Edit buttons…', click: () => { ensureButtonsFile(); shell.openPath(FILES.buttons); } },
    { label: 'Reload buttons', click: () => send('buttons-changed') },
    { label: 'Open settings folder', click: () => shell.openPath(DATA) },
    { label: 'Reset position and size', click: () => { config.bounds = null; saveConfig(); win.setBounds(startBounds()); fadeIn(); } },
    { label: 'Test an alert', click: () => showToast({ id: 'test' + Date.now(), style: 'text', title: 'Alerts are working', sub: 'This is what a pop-up looks like', duration: 6, icon: 'bell', actions: [] }) },
    { type: 'separator' },
    { label: 'Start with Windows', type: 'checkbox', checked: !!config.startWithWindows, click: item => { config.startWithWindows = item.checked; saveConfig(); applyStartWithWindows(); } },
    { type: 'separator' },
    { label: 'Quit', click: () => { app.isQuitting = true; app.quit(); } }
  ]);
}
function createTray() {
  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'tray.png')));
  tray.setToolTip('HA Quick Panel');
  tray.setContextMenu(buildTrayMenu());
  tray.on('click', toggle);
}
const refreshTray = () => tray && tray.setContextMenu(buildTrayMenu());

// ---------- what the panel page may ask for ----------
const publicSettings = () => ({
  url: config.url, hotkey: config.hotkey, zoom: config.zoom, startWithWindows: !!config.startWithWindows,
  topCamera: config.topCamera, alertsOff: config.alertsOff, quiet: config.quiet, quietFrom: config.quietFrom, quietTo: config.quietTo,
  autoHide: config.autoHide, hideOnBlur: config.hideOnBlur,
  github: { repo: config.github.repo, hasToken: !!getGitHubToken(), status: sync.status },
  updates: { repo: config.updates.repo, auto: config.updates.auto, state: updater.state },
  hasToken: !!getToken(), hotkeyOk: boundKey === config.hotkey, version: app.getVersion(), packaged: app.isPackaged
});
ipcMain.handle('get-settings', () => publicSettings());
ipcMain.handle('save-settings', (e, s) => {
  const before = { url: config.url, hasToken: !!getToken() };
  for (const k of ['url', 'hotkey']) if (typeof s[k] === 'string' && s[k].trim()) config[k] = s[k].trim();
  for (const k of ['startWithWindows', 'quiet', 'hideOnBlur']) if (typeof s[k] === 'boolean') config[k] = s[k];
  for (const k of ['quietFrom', 'quietTo', 'autoHide']) if (s[k] !== undefined && !isNaN(Number(s[k]))) config[k] = Number(s[k]);
  if (s.alertsOff && typeof s.alertsOff === 'object') config.alertsOff = s.alertsOff;
  if (s.github && typeof s.github.repo === 'string') config.github.repo = s.github.repo.trim();
  if (s.updates) { if (typeof s.updates.repo === 'string') config.updates.repo = s.updates.repo.trim(); if (typeof s.updates.auto === 'boolean') config.updates.auto = s.updates.auto; }
  if (s.token) writeSecret(FILES.token, s.token);
  if (s.githubToken !== undefined) writeSecret(FILES.github, s.githubToken);
  saveConfig(); applyStartWithWindows();
  const hotkeyOk = bindHotkey(); refreshTray();
  if (before.url !== config.url || before.hasToken !== !!getToken() || s.token) { ha.connect(); }
  return { ...publicSettings(), hotkeyOk };
});
ipcMain.handle('get-buttons', () => loadButtons());
ipcMain.handle('ha', (e, apiPath, body, method) => ha.rest(apiPath, body, method));
ipcMain.handle('ha-ws', (e, msg) => ha.call(msg));
ipcMain.handle('camera-url', (e, entity, still) => cameraUrl(entity, still));
ipcMain.handle('hide', () => fadeOut());
ipcMain.handle('get-bounds', () => win.getBounds());
ipcMain.handle('set-bounds', (e, b) => {
  win.setBounds({ x: Math.round(b.x), y: Math.round(b.y), width: Math.max(MIN.width, Math.round(b.width)), height: Math.max(MIN.height, Math.round(b.height)) });
});
ipcMain.handle('resize-done', () => rememberBounds());
ipcMain.handle('set-zoom', (e, z) => {
  config.zoom = Math.round(Math.min(1.75, Math.max(0.75, Number(z) || 1)) * 20) / 20;
  win.webContents.setZoomFactor(config.zoom); writeJSON(FILES.config, config);
  return config.zoom;
});
ipcMain.handle('set-top-camera', (e, entity) => { config.topCamera = entity; writeJSON(FILES.config, config); });
ipcMain.handle('open-buttons-file', () => { ensureButtonsFile(); return shell.openPath(FILES.buttons); });
ipcMain.handle('open-data-folder', () => shell.openPath(DATA));
ipcMain.handle('open-ha', (e, p) => shell.openExternal(ha.base() + (String(p || '/').startsWith('/') ? p : '/' + p)));
ipcMain.handle('open-external', (e, url) => { if (/^https:\/\//.test(url)) shell.openExternal(url); });
ipcMain.handle('sync-now', () => runBackup());
ipcMain.handle('sync-restore', async () => {
  const got = await sync.pull(['buttons.json', 'settings.json']);
  if (got['buttons.json']) { JSON.parse(got['buttons.json']); fs.writeFileSync(FILES.buttons, got['buttons.json'], 'utf8'); }
  if (got['settings.json']) {
    const s = JSON.parse(got['settings.json']);
    config = { ...config, ...s, bounds: config.bounds, github: { ...config.github, ...(s.github || {}) }, updates: { ...config.updates, ...(s.updates || {}) } };
    writeJSON(FILES.config, config); bindHotkey(); refreshTray(); applyStartWithWindows();
  }
  send('buttons-changed'); alerts.start();
  return { restored: Object.keys(got) };
});
ipcMain.handle('sync-history', () => { if (config.github.repo) shell.openExternal(`https://github.com/${config.github.repo}/commits`); });
ipcMain.handle('update-check', async () => { try { const s = await updater.check(); if (s.status === 'available' && config.updates.auto) await updater.download(); } catch (e) { updater.state = { status: 'error', msg: e.message }; } return updater.state; });
ipcMain.handle('update-download', async () => { try { await updater.download(); } catch (e) { updater.state = { status: 'error', msg: e.message }; } return updater.state; });
ipcMain.handle('update-install', () => updater.installAndRestart());

// ---------- start ----------
app.on('second-instance', () => fadeIn());
app.whenReady().then(() => {
  loadConfig();
  ensureButtonsFile();
  migrateButtons();
  createWindow(process.argv.includes('--hidden'));
  createTray();
  if (!bindHotkey()) setTimeout(() => send('hotkey-taken', config.hotkey), 1500);
  applyStartWithWindows();
  watchButtons();
  ha.connect();
  alerts.start();
  setTimeout(autoUpdate, 30000);
  setInterval(autoUpdate, 6 * 3600 * 1000);
});
app.on('window-all-closed', e => e.preventDefault());
app.on('will-quit', () => globalShortcut.unregisterAll());
