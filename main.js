// =====================================================================
//  TMultiplex PC – quản lý nhiều tài khoản Telegram Desktop trên một máy
//  Mỗi tài khoản = 1 Telegram Desktop chạy với thư mục dữ liệu riêng (-workdir)
//  Không cần quyền Admin, không tạo user Windows
// =====================================================================
const { app, BrowserWindow, ipcMain, shell, dialog, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const { spawn } = require('child_process');

app.setName('TMultiplex PC');
app.setPath('userData', path.join(app.getPath('appData'), 'TMultiplex PC'));
app.setAppUserModelId('vn.ndcsemi.tmultiplex.pc');

let win = null;
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  });
}

const ICON = path.join(__dirname, 'assets', 'icon-small.png');
const COLORS = ['#7c3aed', '#059669', '#ea580c', '#db2777', '#0891b2', '#ca8a04', '#4f46e5', '#dc2626'];
const ID_RE = /^[a-f0-9]{10}$/;

// ---------------- Lưu trữ ----------------
// Thư mục dữ liệu Telegram của từng tài khoản (đường dẫn không có dấu cách cho chắc với Telegram)
const dataRoot = () => path.join(app.getPath('appData'), 'TMultiplexPC', 'accounts');
const workdir = (id) => path.join(dataRoot(), id);
const storeFile = () => path.join(app.getPath('userData'), 'accounts.json');
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');

let accounts = [];
let settings = {};
function loadAll() {
  try { accounts = JSON.parse(fs.readFileSync(storeFile(), 'utf8')) || []; } catch { accounts = []; }
  accounts = accounts.filter((a) => a && ID_RE.test(a.id));
  try { settings = JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) || {}; } catch { settings = {}; }
}
function saveStore() {
  try {
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    fs.writeFileSync(storeFile(), JSON.stringify(accounts, null, 2));
  } catch (e) { console.error('saveStore:', e); }
}
function saveSettings() {
  try { fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2)); } catch (e) { console.error(e); }
}
const byId = (id) => accounts.find((a) => a.id === id);

// ---------------- Tìm Telegram Desktop ----------------
function telegramExe() {
  const cands = [];
  if (settings.telegramPath) cands.push(settings.telegramPath);
  const APPDATA = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  const LOCAL = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  cands.push(
    path.join(APPDATA, 'Telegram Desktop', 'Telegram.exe'),
    path.join(LOCAL, 'Programs', 'Telegram Desktop', 'Telegram.exe'),
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Telegram Desktop', 'Telegram.exe'),
    path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Telegram Desktop', 'Telegram.exe')
  );
  return cands.find((p) => { try { return fs.statSync(p).isFile(); } catch { return false; } }) || null;
}

// ---------------- Chạy PowerShell ẩn ----------------
function runPS(script, timeoutMs = 20000) {
  const file = path.join(os.tmpdir(), 'tmp_' + crypto.randomBytes(8).toString('hex') + '.ps1');
  fs.writeFileSync(file, '\ufeff' + script, 'utf8');
  return new Promise((resolve) => {
    const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file], { windowsHide: true });
    let out = '';
    ps.stdout.on('data', (d) => { out += d; });
    const timer = setTimeout(() => { try { ps.kill(); } catch {} }, timeoutMs);
    const done = (code) => { clearTimeout(timer); fs.rm(file, { force: true }, () => {}); resolve({ code, out: out.trim() }); };
    ps.on('close', done);
    ps.on('error', () => done(-1));
  });
}

// ---------------- Theo dõi Telegram đang chạy ----------------
// Mỗi tiến trình Telegram mang theo "-workdir <thư mục>" trong dòng lệnh → biết chính xác tài khoản nào
const normDir = (p) => path.resolve(String(p || '')).replace(/[\\/]+$/, '').toLowerCase();
let procs = [];                 // [{ pid, dir }]  dir = null nếu là Telegram chính
let mainRunning = false;
const runningOf = (id) => procs.some((p) => p.dir === normDir(workdir(id)));

let polling = false;
async function pollRunning() {
  if (polling) return;
  polling = true;
  try {
    const r = await runPS(
      `Get-CimInstance Win32_Process -Filter "Name='Telegram.exe'" | ForEach-Object { '{0}|{1}' -f $_.ProcessId, $_.CommandLine }`);
    if (r.code !== 0) return;
    procs = r.out.split(/\r?\n/).filter(Boolean).map((line) => {
      const i = line.indexOf('|');
      const pid = Number(line.slice(0, i));
      const cmd = line.slice(i + 1);
      const m = cmd.match(/-workdir\s+(?:"([^"]+)"|(\S+))/i);
      return { pid, dir: m ? normDir(m[1] || m[2]) : null };
    }).filter((p) => p.pid);
    mainRunning = procs.some((p) => !p.dir);
  } finally { polling = false; }
}
setInterval(() => { if (win && !win.isDestroyed()) pollRunning(); }, 3000);

function launch(args) {
  const exe = telegramExe();
  if (!exe) return false;
  spawn(exe, args, { detached: true, stdio: 'ignore', cwd: path.dirname(exe) }).unref();
  return true;
}

async function killAccount(id) {
  await pollRunning();
  const pids = procs.filter((p) => p.dir === normDir(workdir(id))).map((p) => p.pid);
  for (const pid of pids) {
    await new Promise((res) => {
      const k = spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true });
      k.on('close', res); k.on('error', res);
    });
  }
  if (pids.length) await new Promise((r) => setTimeout(r, 1200));
  await pollRunning();
  return pids.length;
}

// ---------------- Ảnh đại diện tự chọn ----------------
const avatarDir = () => path.join(app.getPath('userData'), 'avatars');
const avatarFile = (id) => path.join(avatarDir(), id + '.png');
const IMG_EXT = /\.(png|jpe?g|webp|bmp|gif)$/i;
function avatarData(id) {
  try { return 'data:image/png;base64,' + fs.readFileSync(avatarFile(id)).toString('base64'); } catch { return null; }
}
function saveAvatarFrom(id, file) {
  if (!IMG_EXT.test(file) || !fs.existsSync(file)) return false;
  let img = nativeImage.createFromPath(file);
  if (img.isEmpty()) return false;
  const { width: w, height: h } = img.getSize();
  const side = Math.min(w, h);
  img = img.crop({ x: Math.floor((w - side) / 2), y: Math.floor((h - side) / 2), width: side, height: side })
           .resize({ width: 256, height: 256, quality: 'best' });
  fs.mkdirSync(avatarDir(), { recursive: true });
  fs.writeFileSync(avatarFile(id), img.toPNG());
  return true;
}

const publicAccounts = () => accounts.map((a) => ({
  id: a.id, name: a.name, color: a.color, avatar: avatarData(a.id),
  running: runningOf(a.id), firstRun: !a.launched, proxyLabel: a.proxyLabel || ''
}));

// ---------------- IPC ----------------
ipcMain.handle('info', () => {
  const exe = telegramExe();
  return { telegramInstalled: !!exe, telegramPath: exe || '', mainRunning };
});
ipcMain.handle('list', () => publicAccounts());
ipcMain.handle('status', () => ({
  main: mainRunning,
  accounts: Object.fromEntries(accounts.map((a) => [a.id, runningOf(a.id)]))
}));

ipcMain.handle('add', (_e, name) => {
  const id = crypto.randomBytes(5).toString('hex');
  fs.mkdirSync(workdir(id), { recursive: true });
  const acc = {
    id, name: String(name || '').trim().slice(0, 40) || 'Telegram ' + (accounts.length + 1),
    color: COLORS[accounts.length % COLORS.length], launched: false
  };
  accounts.push(acc);
  saveStore();
  return { ok: true, id };
});

ipcMain.handle('open', async (_e, id) => {
  const acc = byId(id);
  if (!acc) return { ok: false, error: 'notfound' };
  fs.mkdirSync(workdir(id), { recursive: true });
  if (!launch(['-workdir', workdir(id)])) return { ok: false, error: 'notelegram' };
  if (!acc.launched) { acc.launched = true; saveStore(); }
  setTimeout(pollRunning, 1500);
  return { ok: true };
});

ipcMain.handle('open-main', () => ({ ok: launch([]) }));

ipcMain.handle('close', async (_e, id) => ({ ok: !!byId(id), closed: byId(id) ? await killAccount(id) : 0 }));

ipcMain.handle('rename', (_e, id, name) => {
  const acc = byId(id);
  const n = String(name || '').trim().slice(0, 40);
  if (!acc || !n) return false;
  acc.name = n;
  saveStore();
  return true;
});

ipcMain.handle('reorder', (_e, ids) => {
  if (!Array.isArray(ids)) return false;
  const pos = new Map(ids.map((id, i) => [id, i]));
  accounts.sort((a, b) => (pos.get(a.id) ?? 999) - (pos.get(b.id) ?? 999));
  saveStore();
  return true;
});

ipcMain.handle('remove', async (_e, id) => {
  const acc = byId(id);
  if (!acc) return { ok: false };
  await killAccount(id);
  const dir = workdir(id);
  // Chỉ xoá đúng thư mục của tài khoản này, nằm trong thư mục accounts của app
  if (path.dirname(dir) === dataRoot() && ID_RE.test(path.basename(dir))) {
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); }
    catch (e) { return { ok: false, error: 'locked' }; }
  }
  fs.rmSync(avatarFile(id), { force: true });
  accounts = accounts.filter((a) => a.id !== id);
  saveStore();
  return { ok: true };
});

ipcMain.handle('open-folder', (_e, id) => {
  if (!byId(id)) return false;
  fs.mkdirSync(workdir(id), { recursive: true });
  shell.openPath(workdir(id));
  return true;
});

// Gắn proxy: mở link tg:// trong đúng Telegram của tài khoản → Telegram hỏi "Bật proxy?"
ipcMain.handle('proxy', async (_e, id, cfg) => {
  const acc = byId(id);
  if (!acc || !cfg) return { ok: false };
  const host = String(cfg.host || '').trim();
  const port = Number(cfg.port);
  if (!/^[A-Za-z0-9.\-]{1,253}$/.test(host) || !Number.isInteger(port) || port < 1 || port > 65535) return { ok: false, error: 'invalid' };
  let link;
  if (cfg.type === 'mtproto') {
    const secret = String(cfg.secret || '').trim();
    if (!/^[A-Za-z0-9_\-=+/]{16,}$/.test(secret)) return { ok: false, error: 'invalid' };
    link = `tg://proxy?server=${encodeURIComponent(host)}&port=${port}&secret=${encodeURIComponent(secret)}`;
  } else {
    link = `tg://socks?server=${encodeURIComponent(host)}&port=${port}`;
    if (cfg.user) link += `&user=${encodeURIComponent(cfg.user)}&pass=${encodeURIComponent(cfg.pass || '')}`;
  }
  if (!launch(['-workdir', workdir(id), '--', link])) return { ok: false, error: 'notelegram' };
  acc.proxyLabel = `${cfg.type === 'mtproto' ? 'MTProto' : 'SOCKS5'} ${host}:${port}`;
  if (!acc.launched) acc.launched = true;
  saveStore();
  setTimeout(pollRunning, 1500);
  return { ok: true, label: acc.proxyLabel };
});
ipcMain.handle('proxy-clear-label', (_e, id) => {
  const acc = byId(id);
  if (!acc) return false;
  acc.proxyLabel = '';
  saveStore();
  return true;
});

ipcMain.handle('pick-telegram', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Chọn file Telegram.exe', properties: ['openFile'],
    filters: [{ name: 'Telegram Desktop', extensions: ['exe'] }]
  });
  if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
  if (!/telegram\.exe$/i.test(r.filePaths[0])) return { ok: false, error: 'notexe' };
  settings.telegramPath = r.filePaths[0];
  saveSettings();
  return { ok: true, path: r.filePaths[0] };
});

ipcMain.handle('pick-avatar', async (_e, id) => {
  if (!byId(id)) return { ok: false };
  const r = await dialog.showOpenDialog(win, {
    title: 'Chọn ảnh đại diện', properties: ['openFile'],
    filters: [{ name: 'Ảnh', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif'] }]
  });
  if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
  return saveAvatarFrom(id, r.filePaths[0]) ? { ok: true, avatar: avatarData(id) } : { ok: false };
});
ipcMain.handle('set-avatar-file', (_e, id, file) => {
  if (!byId(id) || typeof file !== 'string') return { ok: false };
  return saveAvatarFrom(id, file) ? { ok: true, avatar: avatarData(id) } : { ok: false };
});
ipcMain.handle('clear-avatar', (_e, id) => {
  if (!byId(id)) return false;
  fs.rmSync(avatarFile(id), { force: true });
  return true;
});

ipcMain.handle('open-external', (_e, url) => {
  if (/^https:\/\/(desktop\.telegram\.org|telegram\.org)\//.test(url)) shell.openExternal(url);
});

// ---------------- Cửa sổ ----------------
function createWindow() {
  win = new BrowserWindow({
    width: 480, height: 760, minWidth: 400, minHeight: 560,
    title: 'TMultiplex PC', icon: ICON, backgroundColor: '#17181b', autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#17181b', symbolColor: '#c9cdd3', height: 40 },
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false }
  });
  win.removeMenu();
  win.loadFile('index.html');
}

app.whenReady().then(() => {
  loadAll();
  createWindow();
  pollRunning();
});
app.on('window-all-closed', () => app.quit());
