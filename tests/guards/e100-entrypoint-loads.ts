/**
 * E100: البرنامج بيبدأ — مش بس الملف بيتـparse.
 *
 * اللي حصل النهاردة: electron/main.cjs كان فيه `as any` جوه .cjs. الملف ماكانش
 * بيتـparse، وإلكترون بيموت قبل ما يفتح نافذة. خمس حراس بيذكروا main.cjs،
 * وكلهم بيقروه كنص (readFileSync وبحث عن سطر) — ولا واحد فيهم حمّله.
 *
 * الحارس ده بيحمّل نقطة الدخول فعلاً بموديول electron مستعار، ويتحقق إنها
 * وصلت app.whenReady وفتحت نافذة (BrowserWindow اتعملت و loadFile/loadURL
 * اتنادى). يعني بيقيس «البرنامج بيبدأ» مش «الملف موجود».
 */
import assert from 'node:assert';

// الحارس ده بيسيب مؤقتات شغالة جوه البرنامج، فلو الفحص فشل العملية كانت بتفضل
// معلّقة لحد الـtimeout في CI. دلوقتي الفشل بيخرج بكود غير صفري فوراً.
process.on('uncaughtException', (e) => { console.error(e); process.exit(1); });
process.on('unhandledRejection', (e) => { console.error(e); process.exit(1); });
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Module, { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../..');
const requireCjs = createRequire(import.meta.url);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'e100-main-'));

// ── موديول electron مستعار: بيسجّل كل حاجة بتحصل ──
const calls: string[] = [];
const windows: any[] = [];
let whenReadyCalled = 0;

class FakeBrowserWindow {
  webContents = { on: () => {}, send: () => {}, openDevTools: () => {} };
  constructor(opts: any) {
    calls.push('BrowserWindow:new');
    windows.push(this);
    this.opts = opts;
  }
  opts: any;
  loadFile(p: string) { calls.push('loadFile:' + path.basename(String(p))); return Promise.resolve(); }
  loadURL(u: string) { calls.push('loadURL:' + u); return Promise.resolve(); }
  on() { return this; }
  once() { return this; }
  show() {} focus() {} maximize() {} isDestroyed() { return false; }
  isMinimized() { return false; } restore() {} setMenu() {} setTitle() {}
  static getAllWindows() { return windows; }
  static fromWebContents() { return null; }
}

const fakeApp = {
  commandLine: { appendSwitch: () => calls.push('appendSwitch') },
  requestSingleInstanceLock: () => true,
  on: () => {},
  whenReady: () => { whenReadyCalled++; calls.push('whenReady'); return Promise.resolve(); },
  quit: () => calls.push('quit'),
  exit: () => {},
  getPath: (n: string) => path.join(tmp, n === 'userData' ? 'userData' : 'docs'),
  getVersion: () => '1.7.6',
  isPackaged: false,
  setAppUserModelId: () => {},
  disableHardwareAcceleration: () => {}
};
let ipcHandlers = 0;
const fakeIpcMain = { handle: (ch: string) => { ipcHandlers++; calls.push('ipc:' + ch); }, on: () => {}, removeHandler: () => {} };
const fakeDialog = {
  showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
  showSaveDialog: async () => ({ canceled: true, filePath: '' }),
  showMessageBox: async () => ({ response: 0 }),
  showErrorBox: () => {}
};
const fakeShell = { openExternal: async () => {}, openPath: async () => {} };
const fakeMenu = { setApplicationMenu: () => {}, buildFromTemplate: () => ({}) };
const fakeTray = class { setToolTip() {} setContextMenu() {} on() {} };
const fakeNativeImage = { createFromPath: () => ({ isEmpty: () => true }) };

const driver = (() => {
  const alt = process.env.AGRI_SQLITE_NODE;
  if (alt) { try { return requireCjs(alt); } catch { /* fall through */ } }
  return requireCjs('./lib/sqlite-shim.cjs');
})();

const origLoad = (Module as any)._load;
(Module as any)._load = function (req: string) {
  if (req === 'electron') {
    return { app: fakeApp, BrowserWindow: FakeBrowserWindow, ipcMain: fakeIpcMain,
      dialog: fakeDialog, shell: fakeShell, Menu: fakeMenu, Tray: fakeTray,
      nativeImage: fakeNativeImage, screen: { getPrimaryDisplay: () => ({ workAreaSize: { width: 1920, height: 1080 } }) } };
  }
  if (req === 'better-sqlite3') return driver;
  return origLoad.apply(this, arguments as any);
};

let loadError: any = null;
try {
  const mainPath = path.join(root, 'electron/main.cjs');
  delete requireCjs.cache[requireCjs.resolve(mainPath)];
  requireCjs(mainPath);
  // whenReady().then(...) بيتنفّذ في مايكروتاسك — نستنى دورة واحدة
  await new Promise(r => setTimeout(r, 50));
} catch (err: any) {
  loadError = err;
} finally {
  (Module as any)._load = origLoad;
}

assert.strictEqual(loadError, null,
  'تحميل electron/main.cjs وقع: ' + (loadError && (loadError.stack || loadError.message)));
assert.ok(whenReadyCalled >= 1, 'نقطة الدخول وصلت app.whenReady (اتنادت ' + whenReadyCalled + ' مرة)');
assert.ok(calls.includes('BrowserWindow:new'), 'وفتحت نافذة فعلاً (BrowserWindow اتعملت). اللي حصل: ' + calls.join(' · '));
assert.ok(calls.some(c => c.startsWith('loadFile:') || c.startsWith('loadURL:')),
  'وحطّت فيها محتوى (loadFile/loadURL). اللي حصل: ' + calls.join(' · '));

// عدد معالجات IPC: لو واحد اتمسح بالغلط في تعديل، الحارس بيقوله
assert.ok(ipcHandlers >= 20, `عدد معالجات IPC المسجَّلة ${ipcHandlers} — متوقع 20 على الأقل (24 وقت كتابة الحارس)`);

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`PASS E100: نقطة الدخول اتحمّلت ووصلت app.whenReady وفتحت نافذة (${ipcHandlers} معالج IPC) — ` + calls.filter(c => /whenReady|BrowserWindow|load/.test(c)).join(' · '));
// البرنامج بيسيب مؤقتات شغالة (النسخ الاحتياطي الدوري) — الحارس بيقفل بنفسه
process.exit(0);
