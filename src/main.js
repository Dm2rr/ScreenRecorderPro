'use strict';
const { app, BrowserWindow, ipcMain, dialog, desktopCapturer, shell, globalShortcut, screen, session, Tray, Menu, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const fsp = fs.promises;
const https = require('https');
const os = require('os');
const { spawn } = require('child_process');
const Store = require('electron-store');

const store = new Store({
  name: 'screen-recorder-settings',
  defaults: {
    saveFolder: '', quality: 'high', fps: 60, countdown: 3,
    recordMic: true, recordSystemAudio: true, micDeviceId: '',
    hotkeys: { toggleRecording: 'F9', pauseRecording: 'F10', screenshot: 'F11' },
    showFloating: true, minimizeToTray: true, closeToTray: true, launchAtStartup: false
  }
});

let mainWindow = null;
let floatingWindow = null;
let playerWindow = null;
let tray = null;
let isQuitting = false;
let updateInfo = null;
const GITHUB_OWNER = 'dm2rr';
const GITHUB_REPO = 'ScreenRecorderPro';
let activeWrite = null;
let floatingState = { recording: false, paused: false, time: '00:00:00' };
const allowedSettings = new Set(['saveFolder','quality','fps','countdown','recordMic','recordSystemAudio','micDeviceId','hotkeys','showFloating','minimizeToTray','closeToTray','launchAtStartup']);
const validHotkeys = ['F1','F2','F3','F4','F5','F6','F7','F8','F9','F10','F11','F12','CommandOrControl+Shift+R','CommandOrControl+Shift+S'];

function getDefaultFolder() {
  const configured = store.get('saveFolder');
  return configured && path.isAbsolute(configured) ? configured : path.join(app.getPath('videos'), 'ScreenRecorderPro');
}
async function ensureFolder(folder = getDefaultFolder()) { await fsp.mkdir(folder, { recursive: true }); return folder; }
function isAllowedMediaPath(filePath) {
  if (typeof filePath !== 'string' || !path.isAbsolute(filePath)) return false;
  const resolved = path.resolve(filePath);
  const roots = [getDefaultFolder(), app.getPath('videos'), app.getPath('pictures')].map(p => path.resolve(p));
  const supported = /\.(webm|mp4|mkv|mov|png|jpg|jpeg)$/i.test(resolved);
  return supported && roots.some(root => { const relative = path.relative(root, resolved); return relative === '' || (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative)); });
}
function sendToRenderer(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload);
  if (floatingWindow && !floatingWindow.isDestroyed()) floatingWindow.webContents.send(channel, payload);
}
function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1260, height: 820, minWidth: 980, minHeight: 650,
    title: 'Screen Recorder Pro', backgroundColor: '#090d17', show: false, frame: false,
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  mainWindow.loadFile(path.join(__dirname, 'index.html'));
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.on('close', (event) => { if (!isQuitting && store.get('closeToTray', true)) { event.preventDefault(); mainWindow.hide(); if (tray) tray.displayBalloon({ title: 'Screen Recorder Pro', content: 'التطبيق ما زال يعمل في الخلفية.' }); } });
  mainWindow.on('closed', () => { mainWindow = null; });
}
function createFloatingWindow() {
  if (floatingWindow && !floatingWindow.isDestroyed()) { floatingWindow.show(); return; }
  const area = screen.getPrimaryDisplay().workArea;
  floatingWindow = new BrowserWindow({
    width: 430, height: 76, x: Math.round(area.x + (area.width - 430) / 2), y: area.y + 18,
    frame: false, transparent: true, alwaysOnTop: true, resizable: false, movable: true,
    skipTaskbar: true, hasShadow: true, show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  floatingWindow.setContentProtection(true); // Exclude the floating controls from supported Windows screen-capture APIs.
  floatingWindow.loadFile(path.join(__dirname, 'floating.html'));
  floatingWindow.once('ready-to-show', () => { floatingWindow.show(); floatingWindow.webContents.send('floating:state', floatingState); });
  floatingWindow.on('closed', () => { floatingWindow = null; });
}
function registerHotkeys() {
  globalShortcut.unregisterAll();
  const keys = store.get('hotkeys');
  const map = [
    [keys.toggleRecording, 'hotkey:toggle'],
    [keys.pauseRecording, 'hotkey:pause'],
    [keys.screenshot, 'hotkey:screenshot']
  ];
  const used = new Set();
  for (const [accelerator, channel] of map) {
    if (!validHotkeys.includes(accelerator) || used.has(accelerator)) continue;
    used.add(accelerator);
    try { globalShortcut.register(accelerator, () => sendToRenderer(channel)); } catch (e) { console.error('Hotkey registration failed:', accelerator, e); }
  }
}
function assertSender(event) {
  const url = event.senderFrame?.url || '';
  if (!url.startsWith('file://')) throw new Error('Untrusted IPC sender');
}
function registerIpc() {
  ipcMain.handle('app:get-version', () => app.getVersion());
  ipcMain.handle('app:check-update', async () => checkForUpdate(true));
  ipcMain.handle('app:install-update', async () => installUpdate());
  ipcMain.handle('app:get-settings', () => ({ ...store.store, saveFolder: getDefaultFolder() }));
  ipcMain.handle('app:set-setting', async (event, key, value) => {
    assertSender(event);
    if (!allowedSettings.has(key)) throw new Error('Setting not allowed');
    if (key === 'fps' && ![30, 60].includes(Number(value))) throw new Error('FPS must be 30 or 60');
    if (key === 'quality' && !['low','medium','high','ultra'].includes(value)) throw new Error('Invalid quality');
    if (key === 'saveFolder' && value && !path.isAbsolute(value)) throw new Error('Invalid folder path');
    if (key === 'hotkeys') {
      if (!value || typeof value !== 'object') throw new Error('Invalid hotkeys');
      for (const v of Object.values(value)) if (!validHotkeys.includes(v)) throw new Error('Unsupported hotkey');
    }
    store.set(key, value);
    if (key === 'hotkeys') registerHotkeys();
    if (key === 'launchAtStartup' && process.platform === 'win32') app.setLoginItemSettings({ openAtLogin: !!value, path: process.execPath, args: ['--hidden'] });
    return true;
  });
  ipcMain.handle('capture:get-sources', async (event) => {
    assertSender(event);
    const sources = await desktopCapturer.getSources({ types: ['screen','window'], thumbnailSize: { width: 480, height: 270 }, fetchWindowIcons: true });
    return sources.map(s => ({ id: s.id, name: s.name, thumbnail: s.thumbnail.toDataURL(), displayId: s.display_id || '' }));
  });
  ipcMain.handle('dialog:choose-folder', async (event) => {
    assertSender(event);
    const result = await dialog.showOpenDialog(mainWindow, { title: 'اختر مجلد حفظ التسجيلات', properties: ['openDirectory','createDirectory'] });
    return result.canceled ? null : result.filePaths[0];
  });
  ipcMain.handle('recording:begin', async (event, suggestedName) => {
    assertSender(event);
    if (activeWrite) throw new Error('يوجد تسجيل قيد الحفظ بالفعل');
    const folder = await ensureFolder();
    const safeName = String(suggestedName || `Recording-${Date.now()}.webm`).replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').slice(0, 120);
    const result = await dialog.showSaveDialog(mainWindow, { title: 'حفظ التسجيل', defaultPath: path.join(folder, safeName), filters: [{ name: 'WebM Video', extensions: ['webm'] }] });
    if (result.canceled || !result.filePath) return { canceled: true };
    const stream = fs.createWriteStream(result.filePath, { flags: 'w' });
    activeWrite = { stream, filePath: result.filePath, bytes: 0 };
    await new Promise((resolve, reject) => { stream.once('open', resolve); stream.once('error', reject); });
    return { canceled: false, filePath: result.filePath };
  });
  ipcMain.handle('recording:append', async (event, chunk) => {
    assertSender(event);
    if (!activeWrite) throw new Error('لا يوجد ملف تسجيل مفتوح');
    const buffer = Buffer.from(chunk);
    activeWrite.bytes += buffer.length;
    if (!activeWrite.stream.write(buffer)) await new Promise((resolve, reject) => { activeWrite.stream.once('drain', resolve); activeWrite.stream.once('error', reject); });
    return activeWrite.bytes;
  });
  ipcMain.handle('recording:finish', async (event) => {
    assertSender(event);
    if (!activeWrite) return null;
    const current = activeWrite; activeWrite = null;
    await new Promise((resolve, reject) => { current.stream.once('finish', resolve); current.stream.once('error', reject); current.stream.end(); });
    sendToRenderer('recording:saved', { filePath: current.filePath, bytes: current.bytes });
    return { filePath: current.filePath, bytes: current.bytes };
  });
  ipcMain.handle('recording:cancel', async (event) => {
    assertSender(event);
    if (!activeWrite) return true;
    const current = activeWrite; activeWrite = null;
    current.stream.destroy();
    try { await fsp.unlink(current.filePath); } catch (_) {}
    return true;
  });
  ipcMain.handle('media:save-screenshot', async (event, dataUrl, suggestedName) => {
    assertSender(event);
    if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/png;base64,')) throw new Error('Invalid screenshot data');
    const folder = await ensureFolder();
    const safeName = String(suggestedName || `Screenshot-${Date.now()}.png`).replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').slice(0, 120);
    const result = await dialog.showSaveDialog(mainWindow, { title: 'حفظ لقطة الشاشة', defaultPath: path.join(folder, safeName), filters: [{ name: 'PNG Image', extensions: ['png'] }] });
    if (result.canceled || !result.filePath) return { canceled: true };
    const base64 = dataUrl.slice('data:image/png;base64,'.length);
    await fsp.writeFile(result.filePath, Buffer.from(base64, 'base64'));
    return { canceled: false, filePath: result.filePath };
  });
  ipcMain.handle('media:list', async (event) => {
    assertSender(event);
    const folders = [...new Set([getDefaultFolder(), app.getPath('videos'), app.getPath('pictures')])];
    const rows = [];
    for (const folder of folders) {
      try {
        for (const name of await fsp.readdir(folder)) {
          if (!/\.(webm|mp4|mkv|mov|png|jpg|jpeg)$/i.test(name)) continue;
          const fullPath = path.join(folder, name);
          try { const stat = await fsp.stat(fullPath); if (stat.isFile()) rows.push({ name, path: fullPath, size: stat.size, modified: stat.mtimeMs, type: /\.(png|jpe?g)$/i.test(name) ? 'image' : 'video' }); } catch (_) {}
        }
      } catch (_) {}
    }
    return rows.sort((a,b) => b.modified - a.modified);
  });
  ipcMain.handle('media:open', async (event, filePath) => { assertSender(event); if (!isAllowedMediaPath(filePath)) throw new Error('Invalid media path'); await shell.openPath(filePath); return true; });
  ipcMain.handle('media:show-in-folder', async (event, filePath) => { assertSender(event); if (!isAllowedMediaPath(filePath)) throw new Error('Invalid media path'); shell.showItemInFolder(filePath); return true; });
  ipcMain.handle('media:delete', async (event, filePath) => {
    assertSender(event);
    if (!isAllowedMediaPath(filePath)) throw new Error('Invalid media path');
    const answer = await dialog.showMessageBox(mainWindow, { type: 'warning', buttons: ['إلغاء','حذف'], defaultId: 0, cancelId: 0, message: 'هل تريد حذف هذا الملف نهائياً؟', detail: path.basename(filePath) });
    if (answer.response !== 1) return false;
    await fsp.unlink(filePath); return true;
  });
  ipcMain.on('window:minimize', () => mainWindow?.minimize());
  ipcMain.on('window:toggle-maximize', () => { if (!mainWindow) return; mainWindow.isMaximized() ? mainWindow.unmaximize() : mainWindow.maximize(); });
  ipcMain.on('window:close', () => mainWindow?.close());
  ipcMain.on('window:show', () => { if (!mainWindow || mainWindow.isDestroyed()) createMainWindow(); else { mainWindow.show(); mainWindow.focus(); } });
  ipcMain.on('floating:toggle', () => { if (!floatingWindow) createFloatingWindow(); else floatingWindow.isVisible() ? floatingWindow.hide() : floatingWindow.show(); });
  ipcMain.on('floating:close', () => floatingWindow?.hide());
  ipcMain.on('floating:action', (_event, action) => { if (['start','stop','pause','resume','screenshot'].includes(action)) sendToRenderer(`floating:${action}`); });
  ipcMain.on('floating:set-state', (_event, state) => { if (state && typeof state === 'object') floatingState = { recording: !!state.recording, paused: !!state.paused, time: String(state.time || '00:00:00') }; if (floatingWindow && !floatingWindow.isDestroyed()) floatingWindow.webContents.send('floating:state', floatingState); });
  ipcMain.on('player:open', (event, filePath) => { try { assertSender(event); if (isAllowedMediaPath(filePath)) openPlayer(filePath); } catch (e) { console.error(e); } });
}
function openPlayer(filePath) {
  if (!isAllowedMediaPath(filePath)) return;
  if (playerWindow && !playerWindow.isDestroyed()) playerWindow.close();
  playerWindow = new BrowserWindow({ width: 1120, height: 720, minWidth: 760, minHeight: 480, title: 'Screen Recorder Pro — Player', backgroundColor: '#080b13', autoHideMenuBar: true, webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
  playerWindow.loadFile(path.join(__dirname, 'player.html'));
  playerWindow.webContents.once('did-finish-load', () => playerWindow?.webContents.send('player:source', { path: filePath, url: require('url').pathToFileURL(filePath).href }));
  playerWindow.on('closed', () => { playerWindow = null; });
}

function createTray() {
  if (tray) return;
  const iconPath = path.join(__dirname, '..', 'assets', 'icon.png');
  const icon = fs.existsSync(iconPath) ? nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 }) : nativeImage.createEmpty();
  tray = new Tray(icon); tray.setToolTip('Screen Recorder Pro');
  const menu = Menu.buildFromTemplate([
    { label: 'فتح Screen Recorder Pro', click: () => { if (!mainWindow || mainWindow.isDestroyed()) createMainWindow(); else { mainWindow.show(); mainWindow.focus(); } } },
    { label: 'إظهار / إخفاء الشريط العائم', click: () => { if (!floatingWindow || floatingWindow.isDestroyed()) createFloatingWindow(); else floatingWindow.isVisible() ? floatingWindow.hide() : floatingWindow.show(); } },
    { type: 'separator' },
    { label: 'التحقق من التحديثات', click: () => checkForUpdate(true) },
    { label: 'إنهاء التطبيق', click: () => { isQuitting = true; app.quit(); } }
  ]);
  tray.setContextMenu(menu); tray.on('double-click', () => { if (!mainWindow || mainWindow.isDestroyed()) createMainWindow(); else { mainWindow.show(); mainWindow.focus(); } });
}
function getJson(url, redirects = 0) { return new Promise((resolve, reject) => { if (redirects > 5) return reject(new Error('Too many redirects')); https.get(url, { headers: { 'User-Agent': 'ScreenRecorderPro-Updater', 'Accept': 'application/vnd.github+json' } }, res => { if ([301,302,303,307,308].includes(res.statusCode) && res.headers.location) return getJson(res.headers.location, redirects + 1).then(resolve, reject); let body=''; res.setEncoding('utf8'); res.on('data', c => body += c); res.on('end', () => { if (res.statusCode !== 200) return reject(new Error(`GitHub returned ${res.statusCode}`)); try { resolve(JSON.parse(body)); } catch (e) { reject(e); } }); }).on('error', reject); }); }
function compareVersions(a,b) { const x=String(a).replace(/^v/,'').split('.').map(Number), y=String(b).replace(/^v/,'').split('.').map(Number); for(let i=0;i<3;i++){if((x[i]||0)>(y[i]||0))return 1;if((x[i]||0)<(y[i]||0))return -1;}return 0; }
async function checkForUpdate(showMessage = false) {
  if (!app.isPackaged) return { available: false, development: true, message: 'التحديثات تعمل بعد تثبيت النسخة المنشورة.' };
  if (GITHUB_OWNER.startsWith('YOUR_')) return { available: false, configured: false, message: 'لم يتم ربط مستودع التحديثات بعد.' };
  try { const release = await getJson(`https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`); const asset = (release.assets || []).find(a => /\.exe$/i.test(a.name)); if (!asset) throw new Error('لم يتم العثور على ملف تثبيت EXE في آخر إصدار.'); const available = compareVersions(release.tag_name, app.getVersion()) > 0; updateInfo = available ? { version: release.tag_name, url: asset.browser_download_url, name: asset.name } : null; const result = { available, version: release.tag_name, notes: release.body || '', message: available ? `يتوفر تحديث ${release.tag_name}` : 'أنت تستخدم أحدث إصدار.' }; if (showMessage && mainWindow) dialog.showMessageBox(mainWindow, { type: 'info', message: result.message, detail: available ? 'يمكنك تنزيل التحديث وتثبيته الآن.' : '' }); return result; } catch (e) { if (showMessage && mainWindow) dialog.showMessageBox(mainWindow, { type: 'warning', message: 'تعذر التحقق من التحديثات', detail: e.message }); return { available: false, error: e.message }; }
}
function downloadFile(url, destination, redirects = 0) { return new Promise((resolve,reject) => { if (redirects > 8) return reject(new Error('Too many download redirects')); https.get(url, { headers: { 'User-Agent': 'ScreenRecorderPro-Updater' } }, res => { if ([301,302,303,307,308].includes(res.statusCode) && res.headers.location) { res.resume(); return downloadFile(res.headers.location,destination,redirects+1).then(resolve,reject); } if (res.statusCode !== 200) { res.resume(); return reject(new Error(`Download failed: ${res.statusCode}`)); } const out=fs.createWriteStream(destination); res.pipe(out); out.on('finish',()=>out.close(()=>resolve(destination))); out.on('error',reject); }).on('error',reject); }); }
async function installUpdate() { if (!updateInfo) return { ok:false, message:'لا يوجد تحديث جاهز.' }; const file=path.join(os.tmpdir(), `ScreenRecorderPro-${Date.now()}.exe`); try { await downloadFile(updateInfo.url,file); const child=spawn(file,['/S'],{ detached:true, stdio:'ignore' }); child.unref(); isQuitting=true; app.quit(); return { ok:true }; } catch(e) { return { ok:false, message:e.message }; } }

app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
    const trusted = (webContents.getURL() || '').startsWith('file://');
    callback(trusted && permission === 'media');
  });
  session.defaultSession.setPermissionCheckHandler((webContents, permission) => {
    const trusted = webContents && (webContents.getURL() || '').startsWith('file://');
    return !!trusted && permission === 'media';
  });
  app.setAppUserModelId('com.screenrecorderpro.desktop');
  registerIpc(); createMainWindow(); registerHotkeys(); createTray();
  if (process.platform === 'win32' && store.get('launchAtStartup')) app.setLoginItemSettings({ openAtLogin: true, path: process.execPath, args: ['--hidden'] });
  if (store.get('showFloating')) createFloatingWindow();
  if (app.isPackaged) setTimeout(() => checkForUpdate(false).then(r => { if (r.available && mainWindow) dialog.showMessageBox(mainWindow, { type:'info', buttons:['لاحقاً','تحديث الآن'], defaultId:1, cancelId:0, message:`يتوفر تحديث جديد ${r.version}`, detail:'هل تريد تنزيل التحديث وتثبيته؟' }).then(x => { if (x.response===1) installUpdate(); }); }), 12000);
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createMainWindow(); });
});
app.on('before-quit', () => { isQuitting = true; });
app.on('will-quit', () => { globalShortcut.unregisterAll(); tray?.destroy(); tray=null; if (activeWrite) { const partial = activeWrite.filePath; activeWrite.stream.destroy(); activeWrite = null; fsp.unlink(partial).catch(() => {}); } });
app.on('window-all-closed', () => { /* Keep tray/background services alive until the user chooses Quit. */ });
