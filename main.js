const { app, BrowserWindow, globalShortcut, Tray, Menu, WebContentsView, nativeImage, ipcMain, screen, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const { spawn } = require('child_process');
// 音频输出改为浏览器主进程内处理：本机独立音频服务进程会反复崩溃（exit_code=5）导致
// 声音断续、视频卡在缓冲、游戏跟着掉帧；保留 Electron 自带的 disable-features 项再追加
try {
  const df = app.commandLine.getSwitchValue('disable-features');
  app.commandLine.appendSwitch('disable-features', df ? df + ',AudioServiceOutOfProcess' : 'AudioServiceOutOfProcess');
} catch (e) {}

// 桥接层（helper 的 stdin 管道、子进程 IPC）偶尔会在对端退出后抛 EPIPE，这里兜住避免弹错误框
process.on('uncaughtException', (err) => {
  try { log('uncaught: ' + ((err && err.stack) || err)); } catch (e) {}
});

const DOUYIN_URL = 'https://www.douyin.com/';
const AGEDM_URL = 'https://m.agedm.io/#/';
const HONGGUO_URL = 'https://hongguoduanju.com/?tab=feed'; // 推荐播放流：打开即看，不走下载落地页
const HONGGUO_GUARD_JS = require('./hongguo-guard');
const DEFAULT_SITES = [
  { name: '抖音', url: DOUYIN_URL },
  { name: '哔哩哔哩', url: 'https://www.bilibili.com/' },
  { name: 'age动漫', url: AGEDM_URL },
  { name: '红果短剧', url: HONGGUO_URL },
];
function isHongguoUrl(raw) {
  try { return /(^|\.)hongguoduanju\.com$/i.test(new URL(raw).hostname); } catch (e) { return false; }
}
function isHongguoDownloadUrl(raw) {
  try { return isHongguoUrl(raw) && /^\/download(\/|$)/i.test(new URL(raw).pathname); } catch (e) { return false; }
}
function hasHongguoHost(list) {
  return (list || []).some((s) => { try { return /(^|\.)hongguoduanju\.com$/i.test(new URL(s.url).hostname); } catch (e) { return false; } });
}
const BAR_H = 36;
const TRAY_ICON = 'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAALElEQVR4nGNgGDRAQlLhPymYdga8d3HBi4kyAJet9DNgGHhhYMNg4FLigAEAne/kDWQwQ5wAAAAASUVORK5CYII=';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0';

// 锁定用户数据目录：避免改 package.json 的 name 后抖音登录态/配置丢失
try { app.setPath('userData', path.join(app.getPath('appData'), 'ddnet-douyin-overlay')); } catch (e) {}
const cfgPath = path.join(app.getPath('userData'), 'overlay-config.json');
const logPath = path.join(app.getPath('userData'), 'overlay.log');
const defaults = {
  width: 860, height: 1040, x: null, y: null, muted: false, zoom: 1.0,
  followFocus: true,
  mouseLeaveHide: false, // 唤出后光标自动移到小窗；光标移出小窗范围立即收起并归还焦点
  changelogAuto: true,   // 检测到新版本时自动弹出更新日志
  seenChangelog: null,   // 已读更新日志的版本号（来自 package.json version）
  checkUpdate: true,     // 启动时只读官网版本文件，检查是否有新版本（不上传任何数据）
  autoUpdate: true,      // 发现新版后允许应用内一键更新（仅便携版；源码版不改用户代码）
  updateUrl: '',         // 版本文件地址，留空用内置官网地址（便于临时指向本地测试）
  notifiedVersion: null, // 已提示过的新版本，避免重复气泡
  sites: DEFAULT_SITES.map((s) => ({ ...s })), // 悬浮小窗可切换的网页列表
  currentSite: DOUYIN_URL,                     // 当前 / 启动时加载的网页
  hotkeys: { toggle: 'Ctrl+Alt+D', mute: 'Ctrl+Alt+M', mouse: 'Ctrl+A' },
};

function normalizeSiteUrl(raw) {
  let u = String(raw == null ? '' : raw).trim();
  if (!u) return null;
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
  try {
    const p = new URL(u);
    if ((p.protocol !== 'http:' && p.protocol !== 'https:') || !p.hostname) return null;
    return p.toString();
  } catch (e) { return null; }
}
function guessSiteName(u) {
  try { return new URL(u).hostname.replace(/^www\./, '').split('.')[0] || '网页'; }
  catch (e) { return '网页'; }
}
function sanitizeSites(list) {
  if (!Array.isArray(list)) return DEFAULT_SITES.map((s) => ({ ...s }));
  const out = [];
  const seen = new Set();
  for (const item of list.slice(0, 30)) {
    const u = normalizeSiteUrl(item && item.url);
    if (!u || seen.has(u)) continue;
    seen.add(u);
    const name = String((item && item.name) || '').trim().slice(0, 20) || guessSiteName(u);
    out.push({ name, url: u });
  }
  return out.length ? out : DEFAULT_SITES.map((s) => ({ ...s }));
}

let config = { ...defaults };
try {
  if (fs.existsSync(cfgPath)) config = { ...defaults, ...JSON.parse(fs.readFileSync(cfgPath, 'utf8')) };
} catch (e) {}
config.hotkeys = { ...defaults.hotkeys, ...(config.hotkeys || {}) };
config.sites = sanitizeSites(config.sites);
if (!config.sites.some((s) => s.url === config.currentSite)) config.currentSite = config.sites[0].url;
if (!config.sizeMigrated) { config.width = defaults.width; config.height = defaults.height; config.sizeMigrated = true; }

// ---- 版本 & 更新日志 ----
const APP_VERSION = (() => { try { return require('./package.json').version || '0.0.0'; } catch (e) { return '0.0.0'; } })();
const DEFAULT_UPDATE_URL = 'https://hezaixuan.github.io/linghuan-overlay/version.json';
let remoteUpdate = null; // { version, note, url, asset } 官网检测到的新版本
const IS_SOURCE_BUILD = !fs.existsSync(path.join(__dirname, 'node_modules'));
config.changelogAuto = config.changelogAuto !== false;
config.checkUpdate = config.checkUpdate !== false;
config.autoUpdate = config.autoUpdate !== false;
if (config.seenChangelog === undefined) config.seenChangelog = null;
let updating = false;
let updateState = { phase: 'idle', percent: 0, message: '' };

// 覆盖更新器是独立的 updater.js，随程序一起更新；运行时以 ELECTRON_RUN_AS_NODE=1
// 脱离主进程启动：等旧进程退出 -> 校验 zip -> 解压覆盖 -> 重启，个人配置始终留在 userData

function log(msg) {
  try { fs.appendFileSync(logPath, `[${new Date().toISOString()}] ${msg}\n`); } catch (e) {}
}
let saveTimer = null;
function saveConfigSoon() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      const b = win && !win.isDestroyed() ? win.getBounds() : null;
      if (b) { config.x = b.x; config.y = b.y; config.width = b.width; config.height = b.height; }
      fs.writeFileSync(cfgPath, JSON.stringify(config));
    } catch (e) { log('saveConfig failed: ' + e.message); }
  }, 400);
}

// 新增的内置站点对老用户补一次（只补一次，之后用户删除不再自动加回）
if (!Array.isArray(config.builtinMerged)) config.builtinMerged = ['douyin', 'bilibili'];
if (!config.builtinMerged.includes('agedm')) {
  const au = normalizeSiteUrl(AGEDM_URL);
  if (au && config.sites.length < 30 && !config.sites.some((s) => s.url === au)) {
    config.sites.push({ name: 'age动漫', url: au });
  }
  config.builtinMerged.push('agedm');
  saveConfigSoon();
}
if (!config.builtinMerged.includes('hongguo')) {
  const hu = normalizeSiteUrl(HONGGUO_URL);
  if (hu && config.sites.length < 30 && !hasHongguoHost(config.sites)) {
    config.sites.push({ name: '红果短剧', url: hu });
  }
  config.builtinMerged.push('hongguo');
  saveConfigSoon();
}

let win = null;
let view = null;                 // 当前显示的站点视图（始终等于 activeEntry().view）
let views = new Map();           // url -> { view, lastUsed }，缓存最近访问站点，切换不刷新
let activeUrl = null;
const MAX_CACHED_VIEWS = 4;      // 最多缓存 4 个站点页面（默认四站）：兼顾秒切不丢进度与内存占用
let tray = null;
let settingsWin = null;
let changelogWin = null;
let muted = !!config.muted;
let originHwnd = 0; // 打开小窗前的前台窗口句柄，收起时把焦点精确还给它
if (config.followFocus === undefined) config.followFocus = defaults.followFocus;
config.mouseLeaveHide = !!config.mouseLeaveHide;

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => showOverlay());
  app.on('child-process-gone', (e, details) => log('child gone: ' + JSON.stringify(details)));
  app.whenReady().then(boot).catch((e) => log('boot failed: ' + e.message));
}

function boot() {
  log('boot start');
  Menu.setApplicationMenu(null);
  const display = screen.getPrimaryDisplay().workArea;
  const w = Math.max(320, Math.min(1200, Number(config.width) || 480));
  const h = Math.max(400, Math.min(1400, Number(config.height) || 820));
  const x = Number.isFinite(config.x) ? config.x : display.x + display.width - w - 30;
  const y = Number.isFinite(config.y) ? config.y : display.y + 80;

  win = new BrowserWindow({
    width: w,
    height: h,
    x, y,
    frame: false,
    show: false,
    resizable: true,
    movable: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    fullscreenable: false,
    hasShadow: true,
    icon: path.join(__dirname, 'icon.ico'),
    backgroundColor: '#111217',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js'),
    },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  try { win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }); } catch (e) {}

  const ses = sessionForDouyin();
  ses.setUserAgent(UA);
  ses.setPermissionRequestHandler((wc, permission, callback) => {
    callback(['clipboard-read', 'clipboard-write'].includes(permission));
  });
  // 红果短剧只保留浏览/播放：任何下载请求直接取消
  ses.on('will-download', (e, item, wc) => {
    let page = '';
    try { page = (wc && wc.getURL && wc.getURL()) || ''; } catch (err) {}
    if (isHongguoUrl(item.getURL()) || isHongguoUrl(page)) {
      e.preventDefault();
      log('blocked download: ' + item.getURL());
    }
  });

  activeUrl = config.currentSite;
  view = createSiteView(activeUrl);
  views.set(activeUrl, { view, lastUsed: Date.now() });
  win.contentView.addChildView(view);

  win.loadFile(path.join(__dirname, 'index.html'));
  win.webContents.on('did-finish-load', () => broadcastSiteState());
  layoutView();

  win.on('resize', () => { layoutView(); saveConfigSoon(); });
  win.on('moved', saveConfigSoon);
  win.on('closed', () => { win = null; view = null; activeUrl = null; views.clear(); });

  createTray();
  registerShortcuts();
  ensureHelper();
  // 有新版本要弹更新日志时：先预热辅助进程、弹日志，暂不呼出小窗，
  // 避免小窗的抢焦点 / 移光标把日志窗口盖住；看完日志关闭后再照常呼出
  const needChangelog = config.changelogAuto && config.seenChangelog !== APP_VERSION;
  if (needChangelog) {
    helperCmd('PING');
    setTimeout(() => openChangelog(true), 700);
  } else {
    // 先等辅助进程预热完成（PING 回来），再呼出：保证捕获原窗口/移动光标都能立刻拿到响应
    helperCmd('PING').then(() => showOverlay());
  }
  log('boot done');
  // 性能保护：子进程降到低于正常优先级，并记录一次 GPU 加速状态方便排查卡顿
  lowerChildPriority();
  priorityTimer = setInterval(() => { lowerChildPriority(); enforceHiddenQuiet(); }, 4000);
  setTimeout(logGpuStatus, 3000);
  // 启动时只读一次官网版本文件（几百字节、不上传任何数据），失败静默
  setTimeout(checkUpdate, 4000);
}

// 收起期间兜底：页面若自行恢复播放（切下一个视频/刷新/重载），每 4 秒再压一次
function enforceHiddenQuiet() {
  try {
    if (!win || win.isDestroyed()) return;
    if (!win.isVisible()) runInAllViews(PAUSE_JS);
  } catch (e) {}
}

// ---- 性能：把悬浮窗自己的子进程（渲染/GPU/音频）降到“低于正常”优先级，让游戏优先拿到 CPU ----
let priorityTimer = null;
function lowerChildPriority() {
  try {
    const P = os.constants.priority.PRIORITY_BELOW_NORMAL;
    for (const m of app.getAppMetrics()) {
      if (!m.pid || m.pid === process.pid) continue;
      // Utility 进程承载音频/网络等实时任务，降权会造成声音断续甚至无声
      if (m.type === 'Utility' || /audio/i.test(m.name || '')) continue;
      try { os.setPriority(m.pid, P); } catch (e) {}
    }
  } catch (e) {}
}

function logGpuStatus() {
  try {
    const f = app.getGPUFeatureStatus();
    const keys = ['gpu_compositing', 'video_decode', '2d_canvas', 'rasterization', 'webgl'];
    log('gpu status: ' + keys.map((k) => k + '=' + f[k]).join(', '));
  } catch (e) { log('gpu status err: ' + e.message); }
}

function sessionForDouyin() {
  const { session } = require('electron');
  return session.fromPartition('persist:douyin');
}

function layoutView() {
  if (!win || !view || win.isDestroyed()) return;
  const [w, h] = win.getSize();
  view.setBounds({ x: 0, y: BAR_H, width: w, height: Math.max(1, h - BAR_H) });
}

// ---- 常驻系统辅助进程 ----
// 一次启动、后续直接写 stdin，避免每次激活都新起 PowerShell（那正是之前"慢"的原因）
let helperProc = null;
let helperBuf = '';
let helperPending = [];

function ensureHelper() {
  if (helperProc && !helperProc.killed && helperProc.exitCode === null) return;
  helperBuf = '';
  helperPending = [];
  try {
    helperProc = spawn('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
      '-File', path.join(__dirname, 'winhelper-daemon.ps1'),
    ], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    helperProc.stdout.setEncoding('utf8');
    // 辅助进程若被外部结束（任务管理器/杀毒），写 stdin 会抛 EPIPE，不能让主进程弹错误框或崩溃
    helperProc.stdin.on('error', () => { log('helper stdin error (ignored)'); });
    helperProc.stdin.on('close', () => { helperProc = null; });
    helperProc.stdout.on('data', (chunk) => {
      helperBuf += chunk;
      let i;
      while ((i = helperBuf.indexOf('\n')) >= 0) {
        const line = helperBuf.slice(0, i).trim();
        helperBuf = helperBuf.slice(i + 1);
        if (!line) continue;
        const resolve = helperPending.shift();
        if (resolve) resolve(line);
      }
    });
    helperProc.on('exit', () => { helperProc = null; });
    helperProc.on('error', () => { helperProc = null; });
  } catch (e) { log('helper spawn failed: ' + e.message); }
}

function helperCmd(cmd, timeoutMs) {
  return new Promise((resolve) => {
    ensureHelper();
    if (!helperProc) { resolve(''); return; }
    let done = false;
    const finish = (line) => { if (!done) { done = true; resolve(line); } };
    helperPending.push(finish);
    try { helperProc.stdin.write(cmd + '\n'); }
    catch (e) {
      const ix = helperPending.indexOf(finish);
      if (ix >= 0) helperPending.splice(ix, 1);
      resolve('');
      return;
    }
    setTimeout(() => {
      if (done) return;
      const ix = helperPending.indexOf(finish);
      if (ix >= 0) helperPending.splice(ix, 1);
      done = true;
      resolve('');
    }, timeoutMs || 1500);
  });
}

// 抢焦点前记录当前前台窗口（你打开小窗前所在的界面），收起时精确归还给它
// 捕获失败（辅助进程超时 / 前台已经是小窗自己）时保留上一次有效窗口，不要清空
async function captureOrigin() {
  const res = await helperCmd('CAPTURE', 400);
  const parts = res.split('|');
  const hwnd = Number(parts[1]) || 0;
  const pid = Number(parts[2]) || 0;
  if (hwnd > 0 && pid !== process.pid) {
    originHwnd = hwnd;
    log('origin captured: hwnd=' + hwnd + ' pid=' + pid + ' name=' + (parts[3] || ''));
  } else {
    log('origin skipped: hwnd=' + hwnd + ' name=' + (parts[3] || '') + (originHwnd ? ' (kept ' + originHwnd + ')' : ''));
  }
}

// 把焦点精确还给打开前的窗口（毫秒级，ALT 轻击突破前台锁）
async function restoreFocus() {
  if (!originHwnd) { log('restoreFocus: no origin, natural'); return; }
  const res = await helperCmd('FOCUS ' + originHwnd);
  log('restoreFocus hwnd=' + originHwnd + ' -> ' + res);
}

// 焦点交给小窗：先入队记录原窗口，再立即抢焦点（不等辅助进程），避免窗口已显示却拿不到键盘/点击
function focusOverlay() {
  let grabbed = false;
  const grab = () => { if (!grabbed) { grabbed = true; grabFocusToOverlay(); } };
  captureOrigin().then(grab);
  setTimeout(grab, 120);
}

// 呼出后的焦点看护：Windows 前台锁或游戏抢焦点导致第一次 focus 失败时自动补抢
let focusRetryTimer = null;
function watchFocusTakeover() {
  if (focusRetryTimer) clearTimeout(focusRetryTimer);
  let tries = 0;
  const check = () => {
    if (!win || win.isDestroyed() || !win.isVisible()) { focusRetryTimer = null; return; }
    if (win.isFocused()) { focusRetryTimer = null; return; }
    tries++;
    log('focus retry ' + tries);
    grabFocusToOverlay();
    if (tries < 4) focusRetryTimer = setTimeout(check, 180);
  };
  focusRetryTimer = setTimeout(check, 160);
}

const hotkeyHandlers = {
  toggle: () => {
    log('hotkey toggle');
    if (win && !win.isDestroyed() && win.isVisible()) hideOverlay(); else showOverlay();
  },
  mute: () => { log('hotkey mute'); toggleMute(); },
  mouse: () => { log('hotkey switch focus'); switchFocus(); },
};

function registerHotkeys(hk) {
  globalShortcut.unregisterAll();
  const results = {};
  for (const name of Object.keys(hotkeyHandlers)) {
    const accel = hk[name];
    results[name] = accel ? globalShortcut.register(accel, hotkeyHandlers[name]) : true;
    log(`hotkey ${name}=${accel || 'disabled'} -> ${results[name]}`);
  }
  return results;
}

function registerShortcuts() { registerHotkeys(config.hotkeys); }

function openSettings() {
  if (settingsWin && !settingsWin.isDestroyed()) { settingsWin.focus(); return; }
  // 先隐藏创建，等内容真正渲染完成（ready-to-show）再显示，避免出现白屏空窗口
  settingsWin = new BrowserWindow({
    width: 1020, height: 700, minWidth: 900, minHeight: 600,
    resizable: true, minimizable: true, maximizable: true,
    frame: false, hasShadow: true,
    show: false, center: true,
    backgroundColor: '#f5f4fb',
    alwaysOnTop: true,
    icon: path.join(__dirname, 'icon.ico'),
    title: '灵幻悬浮小窗 · 设置',
    webPreferences: {
      nodeIntegration: false, contextIsolation: true,
      preload: path.join(__dirname, 'settings-preload.js'),
    },
  });
  // 设置窗打开期间把小窗降到普通置顶，确保设置窗不会被小窗盖住
  try { if (win && !win.isDestroyed()) win.setAlwaysOnTop(true, 'floating'); } catch (e) {}
  stopMouseLeaveWatch(); // 调设置时鼠标会离开小窗，暂停“移出即收起”
  globalShortcut.unregisterAll();
  log('hotkeys suspended while settings open');

  let shown = false;
  const reveal = (why) => {
    if (shown || !settingsWin || settingsWin.isDestroyed()) return;
    shown = true;
    try { settingsWin.setAlwaysOnTop(true, 'screen-saver'); settingsWin.moveTop(); settingsWin.show(); settingsWin.focus(); } catch (e) {}
    try { settingsWin.webContents.invalidate(); } catch (e) {}
    log('settings revealed (' + why + ')');
  };

  const wc = settingsWin.webContents;
  wc.on('did-fail-load', (e, code, desc, url, isMain) => {
    log('settings did-fail-load ' + code + ' ' + desc + ' ' + url);
    if (isMain) setTimeout(() => { try { settingsWin && settingsWin.loadFile(path.join(__dirname, 'settings.html')); } catch (err) {} }, 300);
  });
  wc.on('render-process-gone', (e, d) => {
    log('settings render-gone: ' + JSON.stringify(d));
    if (settingsWin && !settingsWin.isDestroyed()) setTimeout(() => { try { settingsWin.reload(); } catch (err) {} }, 300);
  });
  wc.on('did-finish-load', () => { log('settings did-finish-load'); reveal('did-finish-load'); });
  settingsWin.once('ready-to-show', () => reveal('ready-to-show'));
  // 兜底：即使事件没来，最多 1 秒也把窗口显示出来
  const fallbackTimer = setTimeout(() => reveal('fallback'), 1000);
  settingsWin.loadFile(path.join(__dirname, 'settings.html')).catch((e) => log('settings load error: ' + e.message));

  settingsWin.on('closed', () => {
    clearTimeout(fallbackTimer);
    settingsWin = null;
    try { if (win && !win.isDestroyed()) win.setAlwaysOnTop(true, 'screen-saver'); } catch (e) {}
    registerShortcuts();
    if (config.mouseLeaveHide && win && !win.isDestroyed() && win.isVisible()) startMouseLeaveWatch();
    log('hotkeys resumed');
  });
  log('settings opened');
}

// ---- 更新日志窗口：新版本自动弹出 / 托盘 & 设置手动打开 ----
function openChangelog(auto) {
  if (changelogWin && !changelogWin.isDestroyed()) { changelogWin.focus(); return; }
  // 设置窗若开着先关掉，避免两个置顶窗叠在一起、快捷键状态错乱
  if (settingsWin && !settingsWin.isDestroyed()) {
    settingsWin.close();
    setTimeout(() => openChangelog(auto), 350); // 等设置窗 closed 回调跑完（恢复热键/焦点）再弹
    return;
  }
  changelogWin = new BrowserWindow({
    width: 560, height: 720, resizable: false, minimizable: false,
    show: false, center: true,
    backgroundColor: '#f6f7f9',
    alwaysOnTop: true,
    icon: path.join(__dirname, 'icon.ico'),
    title: '更新日志 · 灵幻',
    webPreferences: {
      nodeIntegration: false, contextIsolation: true,
      preload: path.join(__dirname, 'changelog-preload.js'),
    },
  });
  // 日志窗打开期间：暂停移出收起与热键，避免误触
  stopMouseLeaveWatch();
  globalShortcut.unregisterAll();
  try { if (win && !win.isDestroyed()) win.setAlwaysOnTop(true, 'floating'); } catch (e) {}

  let shown = false;
  const reveal = (why) => {
    if (shown || !changelogWin || changelogWin.isDestroyed()) return;
    shown = true;
    try { changelogWin.setAlwaysOnTop(true, 'screen-saver'); changelogWin.moveTop(); changelogWin.show(); changelogWin.focus(); } catch (e) {}
    try { changelogWin.webContents.invalidate(); } catch (e) {}
    log('changelog revealed (' + why + ')');
  };
  const wc = changelogWin.webContents;
  wc.on('did-fail-load', (e, code, desc, url, isMain) => {
    log('changelog did-fail-load ' + code + ' ' + desc + ' ' + url);
    if (isMain) setTimeout(() => { try { changelogWin && changelogWin.loadFile(path.join(__dirname, 'changelog.html')); } catch (err) {} }, 300);
  });
  wc.on('render-process-gone', (e, d) => {
    log('changelog render-gone: ' + JSON.stringify(d));
    if (changelogWin && !changelogWin.isDestroyed()) setTimeout(() => { try { changelogWin.reload(); } catch (err) {} }, 300);
  });
  wc.on('did-finish-load', () => { reveal('did-finish-load'); try { wc.send('update-state', updateState); } catch (e) {} });
  changelogWin.once('ready-to-show', () => reveal('ready-to-show'));
  const fallbackTimer = setTimeout(() => reveal('fallback'), 1000);
  changelogWin.loadFile(path.join(__dirname, 'changelog.html')).catch((e) => log('changelog load error: ' + e.message));

  changelogWin.on('closed', () => {
    clearTimeout(fallbackTimer);
    changelogWin = null;
    // 看过即标记已读，下次同版本不再自动弹
    config.seenChangelog = APP_VERSION;
    saveConfigSoon();
    refreshTrayMenu();
    try { if (win && !win.isDestroyed()) win.setAlwaysOnTop(true, 'screen-saver'); } catch (e) {}
    registerShortcuts();
    // 自动弹出的场景：启动时为让日志先显示而没呼出小窗，这里补上正常启动行为
    if (auto && win && !win.isDestroyed() && !win.isVisible()) setTimeout(showOverlay, 250);
    if (config.mouseLeaveHide && win && !win.isDestroyed() && win.isVisible() && win.isFocused()) startMouseLeaveWatch();
    log('changelog closed (seen=' + config.seenChangelog + ')');
  });
  log('changelog opened' + (auto ? ' (auto, new version)' : ''));
}

const PAUSE_JS = `(function(){
  window.__lhHidden = true;
  var vids = document.querySelectorAll('video, audio');
  for (var i = 0; i < vids.length; i++) {
    try {
      var v = vids[i];
      if (!v.paused) v.dataset.overlayPaused = '1';
      // 记下隐藏前的静音/音量，回来时还原被站点自动播放策略改成的静音
      if (v.dataset.lhOrigMuted === undefined) v.dataset.lhOrigMuted = v.muted ? '1' : '0';
      if (v.dataset.lhOrigVol === undefined) v.dataset.lhOrigVol = String(v.volume);
      v.pause();
    } catch (e) {}
  }
  if (!window.__lhGuard) {
    window.__lhGuard = true;
    document.addEventListener('play', function (e) {
      if (window.__lhHidden) {
        try {
          var t = e.target;
          if (t) { if (t.tagName === 'VIDEO' || t.tagName === 'AUDIO') { t.dataset.overlayPaused = '1'; t.pause(); } }
        } catch (err) {}
      }
    }, true);
    // 用户能点到页面说明小窗必然可见：手指/鼠标一落就解除隐藏拦截，避免残留标志让点播放没反应
    var unlock = function () { window.__lhHidden = false; };
    document.addEventListener('pointerdown', unlock, true);
    document.addEventListener('mousedown', unlock, true);
    document.addEventListener('keydown', unlock, true);
  }
})()`;
const RESUME_JS = `(function(){
  window.__lhHidden = false;
  function kick(v, tries) {
    try {
      if (!v.isConnected) return;
      if (!v.paused) { delete v.dataset.overlayPaused; return; }
      var restoreAudio = function () {
        try {
          if (v.dataset.lhOrigMuted === '0' && v.muted) v.muted = false;
          var ov = Number(v.dataset.lhOrigVol);
          if (v.dataset.lhOrigMuted === '0' && isFinite(ov) && ov > 0.2 && v.volume < 0.2) v.volume = ov;
        } catch (e) {}
      };
      var p = v.play();
      if (!p || !p.then) { delete v.dataset.overlayPaused; restoreAudio(); return; }
      p.then(function () { delete v.dataset.overlayPaused; restoreAudio(); }).catch(function () {
        // 小窗刚显示时可能还没获得焦点/可见性，稍后重试几次
        if (tries > 0) setTimeout(function () { kick(v, tries - 1); }, 220);
      });
    } catch (e) {}
  }
  var vids = document.querySelectorAll('video, audio');
  for (var i = 0; i < vids.length; i++) {
    var v = vids[i];
    // 隐藏期间站点仍可能在播（只是被 webContents 静音）：同样还原被自动播放策略压成的静音
    if (v.dataset.lhOrigMuted === '0' && v.muted) { try { v.muted = false; } catch (e) {} }
    if (v.dataset.overlayPaused === '1') kick(v, 4);
  }
})()`;

function runInEntry(entry, code) {
  if (!entry || !entry.view || entry.view.webContents.isDestroyed()) return;
  try { const p = entry.view.webContents.executeJavaScript(code); if (p && p.catch) p.catch(() => {}); } catch (e) {}
}
function pauseEntry(entry) {
  if (!entry || !entry.view || entry.view.webContents.isDestroyed()) return null;
  try { return entry.view.webContents.executeJavaScript(PAUSE_JS).catch(() => {}); } catch (e) { return null; }
}
function pauseAllViews() {
  const tasks = [];
  for (const entry of views.values()) {
    const p = pauseEntry(entry);
    if (p) tasks.push(p);
  }
  return tasks;
}
function activeEntry() { return activeUrl ? views.get(activeUrl) || null : null; }
function runInView(code) { runInEntry(activeEntry(), code); }
function runInAllViews(code) { for (const entry of views.values()) runInEntry(entry, code); }
function setViewAudio(m) {
  const entry = activeEntry();
  if (entry && !entry.view.webContents.isDestroyed()) {
    try { entry.view.webContents.setAudioMuted(m); } catch (e) {}
  }
}
function muteAllViews(m) {
  for (const entry of views.values()) {
    try { if (!entry.view.webContents.isDestroyed()) entry.view.webContents.setAudioMuted(m); } catch (e) {}
  }
}

// 为每个站点建独立页面，切换时只换显示、不重新加载，视频进度和页面状态都保留
function createSiteView(url) {
  const v = new WebContentsView({
    webPreferences: { nodeIntegration: false, contextIsolation: true, backgroundThrottling: true, partition: 'persist:douyin' },
  });
  v.setBackgroundColor('#000000');
  v.webContents.setWindowOpenHandler(({ url: target }) => {
    if (/^https?:\/\//i.test(target) && !isHongguoDownloadUrl(target)) v.webContents.loadURL(target);
    else log('blocked window.open: ' + String(target || '').slice(0, 160));
    return { action: 'deny' };
  });
  v.webContents.on('will-navigate', (e, target) => {
    if (!/^https?:\/\//i.test(target)) { e.preventDefault(); log('blocked navigation: ' + String(target || '').slice(0, 160)); return; }
    if (isHongguoDownloadUrl(target)) { e.preventDefault(); log('blocked hongguo download nav: ' + target); }
  });
  // 任何框架（含 iframe 广告位）想跳转到 bitbrowser:// / snssdk:// 等自定义协议：一律拦掉，
  // 否则 Chromium 会交给 Windows 弹「获取打开此链接的应用」，站点反复尝试就会弹出一串
  const blockCustomNav = (details) => {
    const target = (details && details.url) || '';
    if (!target) return;
    if (/^(https?|about|blob|data|chrome-error):/i.test(target)) return;
    try { if (details && details.preventDefault) details.preventDefault(); } catch (e) {}
    log('blocked custom-scheme nav: ' + target.slice(0, 160));
  };
  v.webContents.on('will-frame-navigate', blockCustomNav);
  v.webContents.on('will-redirect', blockCustomNav);
  v.webContents.on('did-create-window', (child) => { try { child.close(); } catch (e) {} });
  // 红果短剧：落地首页自动滚入推荐播放流；隐藏下载入口 / 拦截下载与 App 唤起
  const applyHongguoGuard = () => {
    const wc = v.webContents;
    if (wc.isDestroyed() || !isHongguoUrl(wc.getURL())) return;
    try { const p = wc.executeJavaScript(HONGGUO_GUARD_JS); if (p && p.catch) p.catch(() => {}); } catch (e) {}
  };
  v.webContents.on('dom-ready', applyHongguoGuard);
  v.webContents.on('did-navigate-in-page', () => {
    applyHongguoGuard();
  });
  v.webContents.on('did-finish-load', () => {
    const loaded = v.webContents.getURL();
    log('site loaded: ' + loaded);
    const quiet = loaded !== activeUrl || !win || win.isDestroyed() || !win.isVisible();
    if (quiet) {
      runInEntry({ view: v }, PAUSE_JS); // 非当前 / 收起状态：暂停播放并拦截后续自动播放
      try { v.webContents.setAudioMuted(true); } catch (e) {}
    } else {
      try { v.webContents.setAudioMuted(muted); } catch (e) {}
    }
  });
  v.webContents.on('did-fail-load', (e, code, desc) => log('site load failed: ' + code + ' ' + desc));
  v.webContents.on('enter-html-full-screen', () => log('html fullscreen entered'));
  v.webContents.loadURL(url);
  try { v.webContents.setZoomFactor(Number(config.zoom) || 1.0); } catch (e) {}
  return v;
}

// 超出缓存上限时回收最久未访问的后台页面，避免添加很多网址后内存堆积
function evictViews(keepUrl) {
  while (views.size > MAX_CACHED_VIEWS) {
    let oldest = null;
    for (const [u, e] of views) {
      if (u === keepUrl || u === activeUrl) continue;
      if (!oldest || e.lastUsed < oldest.lastUsed) oldest = { url: u, entry: e };
    }
    if (!oldest) break;
    try { oldest.entry.view.webContents.destroy(); } catch (e) {}
    views.delete(oldest.url);
    log('site evicted: ' + oldest.url);
  }
}

// ---- 多站点切换：最近访问的页面保持后台暂停，切回时原位续播 ----
function currentSiteName(url) {
  const u = url || config.currentSite;
  const s = config.sites.find((x) => x.url === u);
  return s ? s.name : guessSiteName(u);
}
function broadcastSiteState() {
  if (!win || win.isDestroyed()) return;
  try {
    win.webContents.send('site-state', {
      current: config.currentSite,
      name: currentSiteName(config.currentSite),
      sites: config.sites,
    });
  } catch (e) {}
}
function switchSite(rawUrl) {
  const u = normalizeSiteUrl(rawUrl);
  if (!u) { log('site switch rejected: ' + rawUrl); return false; }
  if (!win || win.isDestroyed()) return false;
  if (u === activeUrl && views.has(u)) return true;

  const prev = activeEntry();
  if (prev) {
    runInEntry(prev, PAUSE_JS); // 暂停但不销毁：保留 DOM、滚动位置与视频进度
    try { prev.view.webContents.setAudioMuted(true); } catch (e) {}
    try { win.contentView.removeChildView(prev.view); } catch (e) {}
  }

  let entry = views.get(u);
  if (entry && !entry.view.webContents.isDestroyed()) {
    entry.lastUsed = Date.now();
  } else {
    entry = { view: createSiteView(u), lastUsed: Date.now() };
    views.set(u, entry);
    log('site created: ' + u);
  }
  activeUrl = u;
  view = entry.view;
  win.contentView.addChildView(entry.view);
  layoutView();
  if (win.isVisible()) {
    runInView(RESUME_JS);
    setViewAudio(muted);
  } else {
    runInView(PAUSE_JS);
    setViewAudio(true);
  }
  evictViews(u);
  config.currentSite = u;
  saveConfigSoon();
  broadcastSiteState();
  refreshTrayMenu();
  try { tray.setToolTip('灵幻悬浮小窗 · 当前 ' + currentSiteName(u) + ' · ' + (config.hotkeys.toggle || '未设置') + ' 呼出'); } catch (e) {}
  log('site switch -> ' + u + ' (cached=' + views.size + ')');
  return true;
}

// 把焦点真正抢到小窗：游戏失焦后自动释放鼠标，就能操作抖音
function grabFocusToOverlay() {
  if (!win || win.isDestroyed()) return;
  try {
    win.setAlwaysOnTop(false);
    win.setAlwaysOnTop(true, 'screen-saver');
    win.focus();
    win.moveTop();
    win.webContents.focus();
  } catch (e) { log('grabFocus error: ' + e.message); }
  log('grabFocus: focused=' + win.isFocused());
  // Electron 的 focus() 在 Windows 前台锁下可能静默失败：用辅助进程 ALT 轻击 + SetForegroundWindow 兜底
  if (!win.isFocused()) {
    try {
      const hwnd = win.getNativeWindowHandle().readInt32LE(0);
      if (hwnd) helperCmd('FOCUS ' + hwnd, 800).then((res) => log('grabFocus helper hwnd=' + hwnd + ' -> ' + res));
    } catch (e) {}
  }
}

// ---- 鼠标移出小窗即收起：唤出后把光标移到小窗中央，光标一旦离开窗口范围立刻收起并归还焦点 ----
let mouseWatchTimer = null;
let mouseArmed = false; // 必须先观察到光标进入过小窗，才开始判定“离开”（避免刚呼出、光标还在路上时误收）
let mouseOutsideTicks = 0;
let mouseWatchStart = 0;
let mouseRewarped = false;
const EDGE_MARGIN = 20; // 窗口边缘外 20 DIP 的安全区：拖边框/右下角改尺寸时不会误收
let leftHeld = false; // 左键是否按住（正在拖拽调整大小）
let btnCheckPending = false;

function stopMouseLeaveWatch() {
  if (mouseWatchTimer) { clearInterval(mouseWatchTimer); mouseWatchTimer = null; }
  mouseArmed = false;
  mouseOutsideTicks = 0;
  leftHeld = false;
}

// 拖拽调整大小时，光标可能被拖到窗口外；按住左键期间不收起
function refreshLeftHeld() {
  if (btnCheckPending) return;
  btnCheckPending = true;
  helperCmd('MOUSEBTN', 200).then((res) => {
    leftHeld = /BTN\|1/.test(res || '');
    btnCheckPending = false;
  });
}

function startMouseLeaveWatch() {
  stopMouseLeaveWatch();
  if (!config.mouseLeaveHide || !win || win.isDestroyed()) return;
  mouseWatchStart = Date.now();
  mouseRewarped = false;
  mouseWatchTimer = setInterval(() => {
    try {
      if (!config.mouseLeaveHide || !win || win.isDestroyed() || !win.isVisible()) { stopMouseLeaveWatch(); return; }
      if (settingsWin && !settingsWin.isDestroyed()) return; // 设置窗打开时不触发
      const pt = screen.getCursorScreenPoint();
      const b = win.getBounds();
      const inside = pt.x >= b.x && pt.x < b.x + b.width && pt.y >= b.y && pt.y < b.y + b.height;
      if (inside) {
        if (!mouseArmed) log('mouse entered overlay: armed');
        mouseArmed = true;
        mouseOutsideTicks = 0;
        leftHeld = false;
        return;
      }
      if (!mouseArmed) {
        // 游戏把光标抢回去时补一次移动；刚呼出 800ms 内不因光标不在窗内而误收
        if (Date.now() - mouseWatchStart < 700 && !mouseRewarped) { mouseRewarped = true; warpCursorToOverlay(); }
        return;
      }
      // 边缘安全区：贴着/略出边框（改尺寸、拖右下角）时不算离开
      const nearEdge = pt.x >= b.x - EDGE_MARGIN && pt.x < b.x + b.width + EDGE_MARGIN
        && pt.y >= b.y - EDGE_MARGIN && pt.y < b.y + b.height + EDGE_MARGIN;
      if (nearEdge) { refreshLeftHeld(); mouseOutsideTicks = 0; return; }
      if (!btnCheckPending) refreshLeftHeld(); // 发起按键查询，不阻塞本次计数
      if (leftHeld) { mouseOutsideTicks = 0; return; } // 拖拽中，不收起
      mouseOutsideTicks++;
      const needTicks = Date.now() - mouseWatchStart < 800 ? 6 : 2; // 呼出初期给游戏释放鼠标留缓冲
      if (mouseOutsideTicks >= needTicks) { // 稳定在安全区外才收起
        log('mouse left overlay at ' + pt.x + ',' + pt.y);
        stopMouseLeaveWatch();
        hideOverlay('mouse left');
      }
    } catch (e) {}
  }, 40);
}

// 把光标移到小窗中央（Electron 坐标为 DIP，SetCursorPos 需要物理像素）
async function warpCursorToOverlay() {
  if (!win || win.isDestroyed()) return;
  try {
    const b = win.getBounds();
    const dip = { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) };
    let p = dip;
    try { p = screen.dipToScreenPoint(dip); } catch (e) { p = dip; }
    const res = await helperCmd('CURSOR ' + Math.round(p.x) + ' ' + Math.round(p.y));
    log('cursor warped dip=' + dip.x + ',' + dip.y + ' px=' + Math.round(p.x) + ',' + Math.round(p.y) + ' -> ' + res);
  } catch (e) { log('warp cursor failed: ' + e.message); }
}

function setMouseLeaveHide(on, why) {
  config.mouseLeaveHide = !!on;
  saveConfigSoon();
  refreshTrayMenu();
  log('mouseLeaveHide=' + config.mouseLeaveHide + (why ? ' (' + why + ')' : ''));
  if (config.mouseLeaveHide) {
    if (win && !win.isDestroyed() && win.isVisible()) {
      if (win.isFocused()) {
        startMouseLeaveWatch();
        warpCursorToOverlay();
      }
    }
  } else {
    stopMouseLeaveWatch();
  }
}

function showOverlay() {
  if (!win || win.isDestroyed()) { log('window gone, ignoring show'); return; }
  const wasVisible = win.isVisible();
  if (!wasVisible) {
    win.showInactive();
    log('showInactive');
  }
  win.setAlwaysOnTop(true, 'screen-saver');
  layoutView();
  // 先抢焦点再续播：页面拿到焦点后调用 play() 不会被自动播放策略拒绝
  if (config.mouseLeaveHide) {
    // 鼠标联动模式：呼出即接管焦点并把光标移进小窗，随后光标离开即收起
    if (!wasVisible) { focusOverlay(); startMouseLeaveWatch(); warpCursorToOverlay(); refreshTrayMenu(); }
  } else if (config.followFocus && !wasVisible) {
    focusOverlay(); // 跟随模式：打开即可操作（先记原窗口）
  }
  if (config.followFocus || config.mouseLeaveHide) watchFocusTakeover();
  setViewAudio(muted);
  runInView(RESUME_JS);
  // 刚显示时窗口可能还没被系统标记为可见/前台，稍后补续播与解除静音（幂等）
  for (const delay of [280, 700]) {
    setTimeout(() => {
      try {
        if (!win || win.isDestroyed() || !win.isVisible()) return;
        if (config.mouseLeaveHide && !win.isFocused()) return;
        setViewAudio(muted);
        runInView(RESUME_JS);
      } catch (e) {}
    }, delay);
  }
  try {
    win.webContents.send('hotkey-state', config.hotkeys.toggle);
    win.webContents.send('focus-state', (config.followFocus || config.mouseLeaveHide) ? true : !!win.isFocused());
  } catch (e) {}
}

function hideOverlay(reason) {
  if (!win || win.isDestroyed()) return;
  stopMouseLeaveWatch();
  if (focusRetryTimer) { clearTimeout(focusRetryTimer); focusRetryTimer = null; }
  // 先等 PAUSE_JS 把「正在播放」的视频标记好再隐藏：
  // 否则 win.hide() 触发的页面 visibilitychange 会让站点先把视频暂停，标记丢失，下次呼出就不会续播
  const tasks = pauseAllViews();
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    if (!win || win.isDestroyed()) return;
    muteAllViews(true);
    win.hide();
    try { win.blur(); } catch (e) {}
    // 精确归还焦点到"打开小窗前的窗口"，而不是让 Windows 随机决定 → 稳定、即时
    restoreFocus();
    log('hidden' + (reason ? ' (' + reason + ')' : ''));
    refreshTrayMenu();
  };
  if (!tasks.length) { finish(); return; }
  Promise.all(tasks).then(finish).catch(finish);
  setTimeout(finish, 90); // 兜底：页面卡住也不拖着不收起
}

// 手动接管鼠标（兼容旧按钮/托盘入口）
function grabMouse() {
  if (!win || win.isDestroyed()) { log('grabMouse: no window'); return; }
  if (!win.isVisible()) win.show();
  layoutView();
  setViewAudio(muted);
  runInView(RESUME_JS);
  focusOverlay(); // 先记原窗口，再抢焦点
  watchFocusTakeover();
}

// Ctrl+A 一键切换：焦点在游戏/原界面 → 切到小窗；焦点在小窗 → 交还游戏/原界面
function switchFocus() {
  if (!win || win.isDestroyed()) { log('switchFocus: no window'); return; }
  if (!win.isVisible()) { grabMouse(); log('switchFocus -> hidden, shown & grabbed'); return; }
  const focused = !!win.isFocused();
  if (focused) {
    try { win.blur(); } catch (e) {}
    restoreFocus(); // 精确归还，不用点一下
    log('switchFocus -> previous window (restored)');
    try { win.webContents.send('focus-state', false); } catch (e) {}
  } else {
    grabMouse();
    log('switchFocus -> overlay');
    try { win.webContents.send('focus-state', true); } catch (e) {}
  }
}

function toggleMute() {
  muted = !muted;
  config.muted = muted;
  setViewAudio(muted || !win || !win.isVisible());
  if (win && !win.isDestroyed()) win.webContents.send('mute-state', muted);
  saveConfigSoon();
  refreshTrayMenu();
  log('mute=' + muted);
}

function setSize(w, h) {
  if (!win || win.isDestroyed()) return;
  win.setSize(Math.max(320, Math.min(1200, w)), Math.max(400, Math.min(1400, h)));
  layoutView();
  saveConfigSoon();
}

// ---- 联网检查新版本：只读 version.json，不上传任何数据；失败静默 ----
function compareVersions(a, b) {
  const pa = String(a || '').split('.').map(Number);
  const pb = String(b || '').split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] || 0, y = pb[i] || 0;
    if (x > y) return 1;
    if (x < y) return -1;
  }
  return 0;
}

function setUpdateState(patch) {
  updateState = { ...updateState, ...patch };
  for (const w of [changelogWin, settingsWin]) {
    try { if (w && !w.isDestroyed()) w.webContents.send('update-state', updateState); } catch (e) {}
  }
}
function canAutoUpdate() {
  return !IS_SOURCE_BUILD && !!config.autoUpdate && !!(remoteUpdate && remoteUpdate.asset);
}
function normalizeAsset(a) {
  if (!a || typeof a !== 'object') return null;
  const sha = String(a.sha256 || '').trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(sha)) return null;
  const urls = (Array.isArray(a.urls) ? a.urls : []).filter((u) => /^https?:\/\//i.test(String(u))).slice(0, 8);
  if (!urls.length) return null;
  return { name: String(a.name || 'LingHuan-Overlay-Portable.zip'), size: Number(a.size) || 0, sha256: sha, urls };
}

// 流式下载单个线路：边下边写临时文件并算 sha256，支持超时 / 断流 / 背压
function downloadFrom(url, dest, onProgress) {
  return new Promise((resolve, reject) => {
    let req;
    try { req = require('electron').net.request({ url, method: 'GET' }); }
    catch (e) { return reject(e); }
    req.setHeader('User-Agent', UA);
    let settled = false, out = null, received = 0, total = 0;
    const hash = crypto.createHash('sha256');
    const totalTimer = setTimeout(() => finish(new Error('下载超时')), 240000);
    let idleTimer = null;
    const resetIdle = () => {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => finish(new Error('连接长时间无响应')), 30000);
    };
    function finish(err, digest) {
      if (settled) return;
      settled = true;
      clearTimeout(totalTimer); clearTimeout(idleTimer);
      try { req.abort(); } catch (e) {}
      if (out) { try { out.destroy(); } catch (e) {} }
      if (err) reject(err); else resolve({ digest, received, total });
    }
    req.on('response', (res) => {
      if (res.statusCode !== 200) return finish(new Error('HTTP ' + res.statusCode));
      const cl = Number(res.headers['content-length'] || 0);
      if (cl && (cl < 1024 || cl > 600 * 1024 * 1024)) return finish(new Error('文件大小异常'));
      total = cl;
      out = fs.createWriteStream(dest);
      out.on('error', (e) => finish(e));
      out.on('drain', () => { try { res.resume(); } catch (e) {} });
      res.on('data', (chunk) => {
        received += chunk.length;
        hash.update(chunk);
        if (out && !out.write(chunk)) { try { res.pause(); } catch (e) {} }
        resetIdle();
        onProgress(received, total);
      });
      res.on('end', () => {
        if (!out) return finish(new Error('数据流为空'));
        out.end(() => {
          if (settled) return;
          finish(null, hash.digest('hex'));
        });
      });
      res.on('error', (e) => finish(e));
      resetIdle();
    });
    req.on('error', (e) => finish(e));
    req.end();
  });
}

async function downloadUpdate(asset) {
  const tmpDir = path.join(os.tmpdir(), 'linghuan-update');
  fs.mkdirSync(tmpDir, { recursive: true });
  const dest = path.join(tmpDir, 'update-' + remoteUpdate.version + '.zip');
  let lastEmit = 0;
  for (let i = 0; i < asset.urls.length; i++) {
    const url = asset.urls[i];
    try {
      log('update download line ' + (i + 1) + ': ' + url);
      setUpdateState({ phase: 'downloading', percent: 0, message: '正在下载 v' + remoteUpdate.version + '（线路 ' + (i + 1) + '/' + asset.urls.length + '）…' });
      const r = await downloadFrom(url, dest, (received, total) => {
        const now = Date.now();
        if (now - lastEmit < 200 && received < total) return;
        lastEmit = now;
        const pct = total ? Math.min(99, Math.floor(received * 100 / total)) : 0;
        setUpdateState({ percent: pct, message: total
          ? '正在下载 v' + remoteUpdate.version + ' · ' + (received / 1048576).toFixed(1) + ' / ' + (total / 1048576).toFixed(1) + ' MB（线路 ' + (i + 1) + '）'
          : '正在下载 v' + remoteUpdate.version + ' · 已接收 ' + (received / 1048576).toFixed(1) + ' MB（线路 ' + (i + 1) + '）' });
      });
      if (r.digest.toLowerCase() !== asset.sha256.toLowerCase()) {
        throw new Error('校验码不一致，已丢弃下载文件');
      }
      log('update downloaded bytes=' + r.received + ' sha256=' + r.digest);
      return dest;
    } catch (e) {
      log('update line ' + (i + 1) + ' failed: ' + (e && e.message));
      try { fs.unlinkSync(dest); } catch (err) {}
    }
  }
  throw new Error('所有下载线路均未成功，请检查网络或去官网手动下载');
}

function applyUpdate(zipPath) {
  const target = process.env.LH_UPDATE_TARGET || __dirname;
  const exe = path.join(target, 'node_modules', 'electron', 'dist', 'electron.exe');
  if (!fs.existsSync(exe)) throw new Error('找不到新版主程序，已取消覆盖');
  const updaterPath = path.join(__dirname, 'updater.js');
  const updLog = path.join(app.getPath('userData'), 'overlay-update.log');
  const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1' };
  let childPids = '';
  try { childPids = app.getAppMetrics().map((m) => m.pid).filter((p) => p && p !== process.pid).join(','); } catch (e) {}
  const args = [updaterPath,
    '--zip', zipPath, '--target', target, '--exe', exe, '--pid', String(process.pid), '--pids', childPids,
    '--sha', remoteUpdate.asset.sha256, '--log', updLog, '--prefix', '灵幻抖音悬浮窗-便携版/']; // 压缩包内顶层目录名：为兼容已发布的 v1.0.5 更新器暂沿用旧名
  try { fs.appendFileSync(updLog, '[' + new Date().toISOString() + '] spawned pid=' + process.pid + ' updater=' + updaterPath + '\n'); } catch (e) {}
  const child = spawn(process.execPath, args, { detached: true, stdio: 'ignore', env, windowsHide: true });
  child.unref();
  setUpdateState({ phase: 'installing', percent: 100, message: '下载校验完成，正在替换文件并自动重启…' });
  log('updater spawned pid=' + child.pid + ' target=' + target);
  setTimeout(() => app.quit(), 700);
}

async function startUpdate() {
  if (updating) return;
  if (!remoteUpdate) { log('update requested but no remote info'); checkUpdate(); return; }
  if (!canAutoUpdate()) {
    setUpdateState({ phase: 'manual', message: IS_SOURCE_BUILD ? '源码版不自动覆盖，以免改动被还原，已打开下载页' : '已打开下载页，请手动下载新版' });
    shell.openExternal(remoteUpdate.url);
    return;
  }
  updating = true;
  if (!changelogWin || changelogWin.isDestroyed()) openChangelog(false);
  try {
    const zipPath = await downloadUpdate(remoteUpdate.asset);
    applyUpdate(zipPath);
  } catch (e) {
    updating = false;
    const msg = (e && e.message) || '更新失败';
    log('update failed: ' + msg);
    setUpdateState({ phase: 'error', percent: 0, message: msg });
    try {
      tray.displayBalloon({ title: '灵幻 · 更新未完成', content: msg + '（右键托盘可重试或打开官网）', icon: path.join(__dirname, 'icon.ico') });
    } catch (err) {}
  }
}

function checkUpdate() {
  if (!config.checkUpdate) { log('update check disabled'); return; }
  const base = config.updateUrl || DEFAULT_UPDATE_URL;
  const url = base + (base.indexOf('?') >= 0 ? '&' : '?') + 't=' + Date.now();
  let done = false;
  try {
    const { net } = require('electron');
    const req = net.request({ url, method: 'GET' });
    const timer = setTimeout(() => {
      if (!done) { done = true; try { req.abort(); } catch (e) {} log('update check timeout'); }
    }, 8000);
    req.on('response', (res) => {
      let body = '';
      res.on('data', (c) => {
        body += c.toString('utf8');
        if (body.length > 16384) { try { res.destroy(); } catch (e) {} }
      });
      res.on('end', () => {
        clearTimeout(timer);
        if (done) return;
        done = true;
        try {
          if (res.statusCode !== 200) { log('update check http=' + res.statusCode); return; }
          const data = JSON.parse(body);
          const rv = data.version || '';
          log('update check remote=' + rv + ' local=' + APP_VERSION + ' sourceBuild=' + IS_SOURCE_BUILD);
          if (rv && compareVersions(rv, APP_VERSION) > 0) {
            remoteUpdate = {
              version: rv,
              note: data.note || '',
              url: data.url || 'https://hezaixuan.github.io/linghuan-overlay/download.html',
              asset: normalizeAsset(data.portable),
            };
            refreshTrayMenu();
            setUpdateState({ phase: 'available', version: rv, note: remoteUpdate.note, percent: 0, message: '' });
            if (config.notifiedVersion !== rv) {
              config.notifiedVersion = rv;
              saveConfigSoon();
              try {
                tray.displayBalloon({
                  title: '灵幻 · 发现新版本 v' + rv,
                  content: (remoteUpdate.note || '右键托盘查看更新') + (canAutoUpdate() ? '（右键托盘可一键更新）' : '（右键托盘打开下载页）'),
                  icon: path.join(__dirname, 'icon.ico'),
                });
                log('update balloon shown for ' + rv);
              } catch (e) { log('balloon failed: ' + e.message); }
            }
          }
        } catch (e) { log('update parse failed: ' + e.message); }
      });
    });
    req.on('error', (e) => { clearTimeout(timer); if (!done) { done = true; log('update check error: ' + (e && e.message)); } });
    req.end();
  } catch (e) { log('update check failed: ' + e.message); }
}

let trayMenuBuilder = null;
function refreshTrayMenu() {
  try { if (tray && trayMenuBuilder) tray.setContextMenu(trayMenuBuilder()); } catch (e) {}
}

function createTray() {
  try {
    const trayIcon = nativeImage.createFromPath(path.join(__dirname, 'icon.ico')).resize({ width: 16, height: 16 });
    tray = new Tray(trayIcon.isEmpty() ? nativeImage.createFromDataURL('data:image/png;base64,' + TRAY_ICON) : trayIcon);
    tray.setToolTip('灵幻悬浮小窗 · 当前 ' + currentSiteName() + ' · ' + (config.hotkeys.toggle || '未设置') + ' 呼出');
    trayMenuBuilder = () => Menu.buildFromTemplate([
      ...(remoteUpdate ? [
        ...(canAutoUpdate() ? [{ label: '一键更新到 v' + remoteUpdate.version + '（不用重新下载）', click: () => startUpdate() }] : []),
        { label: '发现新版本 v' + remoteUpdate.version + ' · 打开下载页', click: () => shell.openExternal(remoteUpdate.url) },
        { type: 'separator' },
      ] : []),
      { label: win && win.isVisible() ? '隐藏小窗' : '显示小窗', click: () => (win && win.isVisible() ? hideOverlay() : showOverlay()) },
      { label: '切换鼠标焦点（游戏 ⇄ 小窗）', click: switchFocus },
      { label: muted ? '取消静音' : '静音', click: toggleMute },
      {
        label: '切换网页（' + currentSiteName() + '）',
        submenu: [
          ...config.sites.map((s) => ({
            label: (s.url === config.currentSite ? '● ' : '   ') + s.name + ' · ' + s.url,
            click: () => switchSite(s.url),
          })),
          { type: 'separator' },
          { label: '管理网址…', click: openSettings },
        ],
      },
      { label: '设置（自定义快捷键）', click: openSettings },
      { label: '查看更新日志' + (config.seenChangelog !== APP_VERSION ? ' ●' : ''), click: () => openChangelog(false) },
      { type: 'separator' },
      { label: '鼠标移出小窗自动收起', type: 'checkbox', checked: !!config.mouseLeaveHide, click: (item) => setMouseLeaveHide(item.checked, 'tray') },
      { type: 'separator' },
      { label: '在浏览器打开抖音', click: () => shell.openExternal(DOUYIN_URL) },
      { label: '关于 · 灵幻', click: () => shell.openExternal('https://github.com/你的用户名/linghuan-douyin-overlay') },
      { label: '退出助手', click: () => app.quit() },
    ]);
    refreshTrayMenu();
    tray.on('click', () => (win && win.isVisible() ? hideOverlay() : showOverlay()));
  } catch (e) { log('tray failed: ' + e.message); }
}

ipcMain.on('overlay-hide', hideOverlay);
ipcMain.on('overlay-focus-game', switchFocus);
ipcMain.on('overlay-grab-mouse', switchFocus);
ipcMain.on('overlay-switch-focus', switchFocus);
ipcMain.on('overlay-toggle-mute', toggleMute);
ipcMain.on('overlay-set-size', (e, w, h) => setSize(w, h));
ipcMain.on('overlay-open-browser', () => shell.openExternal(DOUYIN_URL));
ipcMain.on('overlay-select-site', (e, url) => switchSite(url));
ipcMain.on('overlay-quit', () => app.quit());
ipcMain.on('overlay-open-settings', openSettings);
ipcMain.on('settings-close', () => { if (settingsWin && !settingsWin.isDestroyed()) settingsWin.close(); });
ipcMain.on('settings-minimize', () => { if (settingsWin && !settingsWin.isDestroyed()) settingsWin.minimize(); });
ipcMain.on('settings-toggle-max', () => {
  if (!settingsWin || settingsWin.isDestroyed()) return;
  if (settingsWin.isMaximized()) settingsWin.unmaximize(); else settingsWin.maximize();
});
ipcMain.on('overlay-open-changelog', () => openChangelog(false));
ipcMain.on('changelog-close', () => { if (changelogWin && !changelogWin.isDestroyed()) changelogWin.close(); });
ipcMain.on('update-start', () => startUpdate());
ipcMain.on('update-check', () => checkUpdate());
ipcMain.on('update-open-page', () => shell.openExternal(remoteUpdate ? remoteUpdate.url : 'https://hezaixuan.github.io/linghuan-overlay/download.html'));

ipcMain.handle('changelog-get', () => {
  try {
    const data = JSON.parse(fs.readFileSync(path.join(__dirname, 'changelog.json'), 'utf8'));
    return { current: APP_VERSION, releases: data.releases || [], canAutoUpdate: canAutoUpdate(), updateState: { ...updateState } };
  } catch (e) { log('changelog read failed: ' + e.message); return { current: APP_VERSION, releases: [], canAutoUpdate: false, updateState: { ...updateState } }; }
});
ipcMain.handle('changelog-seen', (e, version) => {
  if (version) { config.seenChangelog = version; saveConfigSoon(); refreshTrayMenu(); log('changelog seen=' + version); }
  return true;
});

ipcMain.handle('settings-get', () => ({
  hotkeys: { ...config.hotkeys }, followFocus: !!config.followFocus, mouseLeaveHide: !!config.mouseLeaveHide,
  changelogAuto: config.changelogAuto !== false, checkUpdate: config.checkUpdate !== false,
  autoUpdate: config.autoUpdate !== false, canAutoUpdate: canAutoUpdate(), isSourceBuild: IS_SOURCE_BUILD,
  sites: config.sites.map((s) => ({ ...s })), currentSite: config.currentSite,
  version: APP_VERSION, remoteVersion: remoteUpdate ? remoteUpdate.version : null,
  updateState: { ...updateState },
}));
ipcMain.handle('settings-save', (e, data) => {
  // 兼容旧格式：直接传 hotkeys 对象；新格式：{ hotkeys, followFocus }
  const src = (data && data.hotkeys) ? data.hotkeys : data;
  const next = {
    toggle: typeof src.toggle === 'string' ? src.toggle.trim() : '',
    mute: typeof src.mute === 'string' ? src.mute.trim() : '',
    mouse: typeof src.mouse === 'string' ? src.mouse.trim() : '',
  };
  const newFollow = (data && typeof data.followFocus === 'boolean') ? data.followFocus : config.followFocus;
  const newLeave = (data && typeof data.mouseLeaveHide === 'boolean') ? data.mouseLeaveHide : !!config.mouseLeaveHide;
  const results = registerHotkeys(next);
  if (settingsWin && !settingsWin.isDestroyed()) globalShortcut.unregisterAll();
  if (Object.values(results).some((ok) => !ok)) {
    registerHotkeys(config.hotkeys);
    if (settingsWin && !settingsWin.isDestroyed()) globalShortcut.unregisterAll();
    log('hotkey save failed, rolled back');
    return { ok: false, results };
  }
  config.hotkeys = next;
  config.followFocus = newFollow;
  config.mouseLeaveHide = newLeave;
  config.changelogAuto = (data && typeof data.changelogAuto === 'boolean') ? data.changelogAuto : config.changelogAuto;
  config.checkUpdate = (data && typeof data.checkUpdate === 'boolean') ? data.checkUpdate : config.checkUpdate;
  config.autoUpdate = (data && typeof data.autoUpdate === 'boolean') ? data.autoUpdate : config.autoUpdate;
  if (!config.checkUpdate) { remoteUpdate = null; config.notifiedVersion = null; setUpdateState({ phase: 'idle', percent: 0, message: '' }); }
  refreshTrayMenu();
  if (data && Array.isArray(data.sites)) {
    config.sites = sanitizeSites(data.sites);
    const wanted = normalizeSiteUrl(data.currentSite);
    if (wanted && config.sites.some((s) => s.url === wanted)) config.currentSite = wanted;
    else if (!config.sites.some((s) => s.url === config.currentSite)) config.currentSite = config.sites[0].url;
    const keep = new Set(config.sites.map((s) => s.url));
    for (const [u, e] of views) {
      if (!keep.has(u)) {
        if (u === activeUrl) {
          try { win.contentView.removeChildView(e.view); } catch (err) {}
          activeUrl = null; view = null;
        }
        try { e.view.webContents.destroy(); } catch (err) {}
        views.delete(u);
        log('site dropped: ' + u);
      }
    }
    switchSite(config.currentSite);
    broadcastSiteState();
  }
  saveConfigSoon();
  refreshTrayMenu();
  if (win && !win.isDestroyed()) { try { win.webContents.send('hotkey-state', next.toggle); } catch (e) {} }
  log('settings saved: hotkeys=' + JSON.stringify(next) + ' followFocus=' + newFollow + ' mouseLeaveHide=' + newLeave + ' sites=' + config.sites.length + ' current=' + config.currentSite);
  return { ok: true, results };
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  try { if (helperProc && !helperProc.killed) { helperProc.stdin.write('EXIT\n'); helperProc.kill(); } } catch (e) {}
  log('quit');
});
