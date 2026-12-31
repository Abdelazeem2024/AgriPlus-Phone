const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const licenseMod = require('./license.cjs');
const security = require('./security.cjs');
const integrityMod = require('./integrity.cjs');
const backupMod = require('./backup.cjs');

// تعطيل ميزة الإكمال التلقائي/الاقتراحات المدمجة في Chromium على مستوى التطبيق
// بالكامل — قبل جاهزية أي نافذة. سبب إضافته: خاصية autocomplete="off" على مستوى
// كل حقل بمفردها لم تعد كافية في إصدارات Chromium الحديثة لمنع ظهور صندوق
// اقتراحات أبيض فوق حقول البحث. هذا تعطيل شامل على مستوى العملية نفسها.
app.commandLine.appendSwitch('disable-features', 'Autofill,AutofillServerCommunication,AutocompleteHistoryManager');

const isDev = process.env.NODE_ENV === 'development';
let mainWindow = null;
let dbModule = null;

// E08: نسخة واحدة فقط من البرنامج. نافذتان كانتا بتحفظا لقطتين وتمسح كل واحدة
// شغل التانية بصمت. لو البرنامج مفتوح، التركيز يروح للنافذة الموجودة.
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
  process.exit(0); // لا نكمل إلى app.whenReady ولا نلمس القاعدة من النسخة التانية
} else {
  app.on('second-instance', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });
}

// فحص سلامة ملفات التفعيل عند الإقلاع — راجع electron/integrity.cjs للتفاصيل.
// لا نوقف البرنامج بالكامل عند اكتشاف تلاعب (تجنباً لتعطيل عملاء شرعيين بسبب
// مضاد فيروسات غيّر بايت بالخطأ)، لكن نمنع اعتماد أي تفعيل طالما الفحص فاشل.
const integrityResult = integrityMod.checkIntegrity();
if (integrityResult.checked && !integrityResult.ok) {
  console.error('⚠️ فشل فحص سلامة الملفات! الملفات المتأثرة:', integrityResult.mismatches.join(', '));
}
function isIntegrityOk() {
  return !integrityResult.checked || integrityResult.ok;
}

function getDb() {
  if (!dbModule) {
    dbModule = require('./db.cjs');
    dbModule.initDatabase();
  }
  return dbModule;
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    show: false,
    backgroundColor: '#0F172A',
    icon: path.join(__dirname, '../public/logo.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      // E42: الصفحة في sandbox كامل — أي سكربت يدخلها ما يوصلش للنظام
      sandbox: true,
      spellcheck: false
    },
    autoHideMenuBar: true
  });

  if (isDev) {
    mainWindow.loadURL('http://localhost:5173');
    mainWindow.webContents.openDevTools({ mode: 'detach' });
  } else {
    const indexPath = path.join(__dirname, '../dist/index.html');
    mainWindow.loadFile(indexPath).catch(err => console.error('loadFile error', err));
    mainWindow.webContents.on('did-fail-load', (_e, code, desc, url) => {
      console.error('did-fail-load', code, desc, url);
    });
    mainWindow.webContents.on('render-process-gone', (_e, details) => {
      console.error('render-process-gone', details);
    });
  }

  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.on('closed', () => { mainWindow = null; });
}

app.on('before-quit', () => {
  // البيانات محفوظة من الواجهة؛ القفل بيتم في will-quit. مفيش try/catch فاضي هنا
  // (كان بيلفّ جسم فاضي ويدّي إحساس بحماية مش موجودة — D-18).
  if (dbModule) app.once('will-quit', () => { try { dbModule.closeDb(); } catch (e) { console.error('إغلاق القاعدة فشل:', e && e.message); } });
});

// نوافذ الطباعة/التقارير المفتوحة عبر window.open() في الواجهة (تقارير، كشوف حساب).
// بدون هذا المعالج، Electron يترك نوافذ "يتيمة" بلا preload ولا إغلاق تلقائي،
// وتتكدّس عند فتح أكثر من تقرير فتُجمّد الواجهة الرئيسية. هذا هو الإصلاح الجذري لتلك المشكلة.
app.on('web-contents-created', (_event, contents) => {
  contents.setWindowOpenHandler(({ url }) => {
    // E41: النوافذ الداخلية فقط (تقارير البرنامج) — أي رابط خارجي بيترفض
    const internal = [isDev ? 'http://localhost:5173' : null].filter(Boolean);
    if (!security.isAllowedWindowUrl(url, internal)) return { action: 'deny' };
    return {
    action: 'allow',
    overrideBrowserWindowOptions: {
      width: 950,
      height: 750,
      autoHideMenuBar: true,
      backgroundColor: '#ffffff',
      icon: path.join(__dirname, '../public/logo.png'),
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false }
    }
    };
  });
});

// E42: سياسة محتوى على كل رد — الصفحة نفسها مالهاش CSP في index.html
app.on('ready', () => {
  const session = require('electron').session.defaultSession;
  session.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [security.cspHeader()]
      }
    });
  });
});

// U-23: نفس تنقية التشخيص في الواجهة — أسماء/مبالغ/مسارات ما تتسجلش حرفيًا
function sanitizeLogText(input) {
  return String(input ?? '')
    .replace(/«[^»]*»|"[^"\n]*"|'[^'\n]*'/g, '[محذوف]')
    .replace(/https?:\/\/\S+/g, '[محذوف]')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[محذوف]')
    .replace(/[A-Za-z]:\\[^\s"']+/g, '[محذوف]')
    .replace(/(?:file:\/\/)?(?:\/[\w.\-~%]+)+\/?/g, '[محذوف]')
    .replace(/(العميل|عميل|المندوب|مندوب|المورد|مورد|الصنف|صنف|الاسم|اسم|المحل|محل)\s+[\u0600-\u06FF]+(?:\s+[\u0600-\u06FF]+){0,2}/g, '$1 [محذوف]')
    .replace(/[A-Za-z0-9+/=_-]{24,}/g, '[محذوف]')
    .replace(/[0-9\u0660-\u0669\u06F0-\u06F9][0-9\u0660-\u0669\u06F0-\u06F9.,٬٫_-]*/g, '[رقم]')
    .slice(0, 1000);
}

// سجل أخطاء ملفي على جهاز العميل، مع تدوير عند 1 ميجابايت
function appendErrorLog(entry) {
  entry = {
    ...entry,
    message: sanitizeLogText(entry?.message || ''),
    stack: entry?.stack ? String(entry.stack).split('\n').slice(0, 30)
      .map((line) => (/^\s*at\s/.test(line)
        ? line.replace(/(?:file:\/\/)?(?:\/[\w.\-~%]+)+\//g, '').slice(0, 300)
        : sanitizeLogText(line))).join('\n').slice(0, 4000) : undefined
  };
  try {
    const file = path.join(app.getPath('userData'), 'errors.log');
    try {
      const st = fs.statSync(file);
      if (st.size > 1024 * 1024) fs.renameSync(file, file + '.1');
    } catch { /* الملف مش موجود بعد */ }
    fs.appendFileSync(file, JSON.stringify({ time: new Date().toISOString(), ...entry }) + '\n', 'utf8');
  } catch { /* لا يجوز أن يسقط التسجيل التطبيق */ }
}

process.on('uncaughtException', (err) => {
  appendErrorLog({ source: 'main.uncaughtException', message: err?.message || String(err), stack: err?.stack });
  console.error(err);
});
process.on('unhandledRejection', (reason) => {
  appendErrorLog({ source: 'main.unhandledRejection', message: String((reason && reason.message) || reason) });
});

app.whenReady().then(() => {
  // Init SQLite early
  try { getDb(); } catch (e) { console.error('DB init error:', e); }

  // ترحيل الترخيص من مكانه القديم (مستندات الحساب / userData) لمكان الجهاز،
  // مع تحقق فعلي بعد الترحيل — مش افتراض إن النسخ نجح.
  try {
    const legacyDirs = [];
    try { legacyDirs.push(app.getPath('documents')); } catch (_) {}
    try { legacyDirs.push(app.getPath('userData')); } catch (_) {}
    const mig = licenseMod.migrateLegacyState(deviceDir(), legacyDirs);
    if (mig.migrated) console.log('✔ ترحيل الترخيص:', mig.copied.join(', '), mig.verified && mig.verified.valid ? '(التحقق بعد الترحيل: صالح)' : '(التحقق بعد الترحيل: غير صالح — محتاج مراجعة)');
  } catch (e) { console.error('ترحيل الترخيص فشل:', e.message); }

  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });

  // النسخ الاحتياطي التلقائي اليومي — منفصل تماماً عن التصدير اليدوي.
  // نفحص عند الإقلاع (بعد تأخير بسيط حتى لا يُبطئ فتح البرنامج)، ثم كل ساعة
  // بعدها طوال بقاء البرنامج مفتوحاً، حتى يعمل تلقائياً بمجرد بدء يوم جديد
  // دون الحاجة لإغلاق البرنامج وإعادة فتحه.
  const runAutoBackupCheck = () => {
    try {
      const result = backupMod.maybeRunAutoBackup(() => getDb().exportJson());
      if (result.ran) console.log('✔ نسخة احتياطية تلقائية:', result.filePath);
    } catch (e) {
      console.error('خطأ في النسخ الاحتياطي التلقائي:', e.message);
    }
  };
  setTimeout(runAutoBackupCheck, 15000); // 15 ثانية بعد الإقلاع
  setInterval(runAutoBackupCheck, 60 * 60 * 1000); // كل ساعة بعدها
});

app.on('window-all-closed', () => {
  try { if (dbModule) dbModule.closeDb(); } catch (_) {}
  if (process.platform !== 'darwin') app.quit();
});

// ── IPC: System ──
ipcMain.on('show-message-sync', (event, message) => {
  dialog.showMessageBoxSync(mainWindow || undefined, {
    type: 'info',
    title: 'Agri Plus',
    message: String(message || ''),
    buttons: ['حسناً'],
    noLink: true
  });
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.focus();
    mainWindow.webContents.focus();
  }
  event.returnValue = true;
});

ipcMain.on('show-confirm-sync', (event, message) => {
  const result = dialog.showMessageBoxSync(mainWindow || undefined, {
    type: 'question',
    title: 'Agri Plus',
    message: String(message || ''),
    buttons: ['نعم', 'لا'],
    defaultId: 0,
    cancelId: 1,
    noLink: true
  });
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.focus();
    mainWindow.webContents.focus();
  }
  event.returnValue = result === 0;
});

// D-18 (r49): الاتجاه كان `landscape: false` مكتوبة بالحرف في المسارين ⇒ أي
// تقرير عرضي على سطح المكتب بيطلع طولي والجدول بيتقص، بينما مسار الويب
// (`src/lib/pdf.ts`) بيحترم الاتجاه. بقى الاتجاه جاي من الويب.
const isLandscape = (orientation) => String(orientation || '').toLowerCase() === 'landscape';

ipcMain.handle('print-to-pdf', async (_event, orientation) => {
  if (!mainWindow || mainWindow.isDestroyed()) return { success: false };
  try {
    const pdf = await mainWindow.webContents.printToPDF({
      printBackground: true,
      landscape: isLandscape(orientation),
      pageSize: 'A4'
    });
    const { filePath, canceled } = await dialog.showSaveDialog(mainWindow, {
      defaultPath: 'report.pdf',
      filters: [{ name: 'PDF', extensions: ['pdf'] }]
    });
    if (canceled || !filePath) return { success: false, canceled: true };
    fs.writeFileSync(filePath, pdf);
    return { success: true, path: filePath };
  } catch (e) {
    return { success: false, error: e.message };
  }
});

// تصدير محتوى تقرير HTML مُجهَّز مسبقاً (كشوف الحساب والتقارير) إلى ملف PDF حقيقي
// على القرص، مع مربع حوار "اختر مكان الحفظ" الأصلي لنظام التشغيل. منفصل عمداً عن
// print-to-pdf أعلاه (الذي يطبع محتوى النافذة الرئيسية نفسها فقط).
ipcMain.handle('export-html-to-pdf', async (_event, htmlContent, suggestedFileName, orientation) => {
  let hiddenWin = null;
  let tmpFilePath = null;
  try {
    const { filePath, canceled } = await dialog.showSaveDialog(mainWindow, {
      defaultPath: suggestedFileName || 'report.pdf',
      filters: [{ name: 'PDF', extensions: ['pdf'] }]
    });
    if (canceled || !filePath) return { success: false, canceled: true };

    tmpFilePath = path.join(app.getPath('temp'), `agriplus-export-${Date.now()}.html`);
    fs.writeFileSync(tmpFilePath, htmlContent, 'utf8');

    hiddenWin = new BrowserWindow({
      show: false,
      webPreferences: { sandbox: true }
    });
    await hiddenWin.loadFile(tmpFilePath);

    const pdfBuffer = await hiddenWin.webContents.printToPDF({
      printBackground: true,
      landscape: isLandscape(orientation),
      pageSize: 'A4',
      margins: { top: 0, bottom: 0, left: 0, right: 0 }
    });
    fs.writeFileSync(filePath, pdfBuffer);
    return { success: true, path: filePath };
  } catch (e) {
    return { success: false, message: e.message };
  } finally {
    if (hiddenWin && !hiddenWin.isDestroyed()) hiddenWin.destroy();
    if (tmpFilePath) { try { fs.unlinkSync(tmpFilePath); } catch { /* ignore */ } }
  }
});

ipcMain.handle('focus-window', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
    mainWindow.webContents.focus();
  }
  return true;
});

// مجلد المستندات: لا يمسحه تحديث البرنامج ولا إلغاء التثبيت، فمعرّف الجهاز
// وسجل التفعيل بيعيشوا فيه (شكوى المالك: كود صالح بيترفض بعد التحديث/إعادة التثبيت)
function deviceDir() {
  // الأولوية لمكان على مستوى الجهاز (ProgramData) عشان الترخيص يبان لأي حساب
  // ويندوز على نفس الجهاز؛ ولو مش متاح نرجع لمستندات الحساب زي الأول.
  try {
    const mw = licenseMod.machineWideDir();
    if (mw) { fs.mkdirSync(mw, { recursive: true }); return mw; }
  } catch (_) { /* نكمل بالمكان القديم */ }
  try { return app.getPath('documents'); } catch (_) { return app.getPath('userData'); }
}

ipcMain.handle('get-machine-id', () => licenseMod.getOrCreateDeviceId(deviceDir()));

// E-15: جسر وحدة الصوت — نفس الدوال المشحونة في electron/aiVoice.cjs
ipcMain.handle('voice-status', () => {
  try {
    const voice = require('./aiVoice.cjs');
    return { success: true, ...voice.getStatus() };
  } catch (err) {
    return { success: false, error: err.message };
  }
});
// E-15: الواجهة بتسأل «الصوت متاح؟» قبل ما توري الزرار.
ipcMain.handle('voice-available', () => {
  try {
    const voice = require('./aiVoice.cjs');
    const st = voice.getStatus ? voice.getStatus() : {};
    return st && st.available === false ? false : true;
  } catch (err) {
    return false;
  }
});

ipcMain.handle('voice-transcribe', async (_, payload) => {
  try {
    const voice = require('./aiVoice.cjs');
    return { success: true, text: await voice.transcribeAudio(payload) };
  } catch (err) {
    return { success: false, error: err.message };
  }
});
ipcMain.handle('get-activation-record', () => licenseMod.readActivationRecord(deviceDir()));
// إلغاء التفعيل على الجهاز ده (نقل الترخيص): مسار صريح، مش ضمني
ipcMain.handle('license-clear', () => {
  try {
    const db = getDb();
    if (typeof db.clearLicense === 'function') return db.clearLicense();
    return { success: licenseMod.clearActivation(deviceDir()) };
  } catch (e) {
    return { success: false, message: e.message };
  }
});
ipcMain.handle('save-activation-record', (_, rec) => licenseMod.writeActivationRecord(deviceDir(), rec));

// AGP-098: معرّف الجهاز بيتقرأ هنا من ملفات الجهاز، ومش بيتقبل من الواجهة.
// العيب المقاس: المعالج كان بياخد `machineId` من الرندرر ويمرّره للتحقق مباشرة،
// يعني أي حاجة في الواجهة تقدر تمرّر معرّف جهاز تاني (أو بصمة مسروقة) والتحقق
// كان بيأكّد اللي الواجهة قالته بدل ما يسأل الجهاز نفسه. كمان معرّف الجهاز
// (getOrCreateDeviceId/ensureDeviceIdentity) ما كانش بيتسأل خالص في المسار ده.
// دلوقتي: المعالج مابيقراش أي وسيط تاني، والهوية بتيجي من resolveDeviceIdentity
// على مجلد بيانات البرنامج — نفس المصدر اللي الترخيص بيتكتب ويُقرأ منه.
ipcMain.handle('license-validate', (_, code) => {
  // إذا فشل فحص سلامة الملفات، نرفض أي تفعيل بشكل حازم (fail-closed) — لا يمكننا
  // الوثوق بنتيجة التحقق نفسها إذا كانت ملفات التفعيل ذاتها قد تم العبث بها.
  if (!isIntegrityOk()) {
    return { valid: false, message: 'تعذّر التحقق: ملفات البرنامج غير سليمة. أعد تثبيت البرنامج من المصدر الرسمي.' };
  }
  return licenseMod.verifyLicenseForDevice(code, deviceDir());
});
// ملاحظة: لا يوجد أي معالج "license-generate" هنا عمداً — توليد الأكواد يحتاج
// المفتاح الخاص الذي لا يوجد إطلاقاً داخل برنامج العميل (فقط لدى البائع عبر
// أداة license-generator المنفصلة). هذا هو جوهر الحماية الجديدة.

ipcMain.handle('get-app-path', () => app.getPath('userData'));
ipcMain.handle('get-user-data-path', () => app.getPath('userData'));
// E41: الروابط الخارجية https فقط
ipcMain.handle('open-external', (_, url) => {
  if (!security.isAllowedExternalUrl(url)) return { success: false, error: 'رابط غير مسموح' };
  return shell.openExternal(url);
});

// المسارات اللي المستخدم اختارها بنفسه من حوار النظام — مسموحة للقراءة/الكتابة
const grantedPaths = new Set();
function allowedRoots() {
  const roots = [];
  try { roots.push(app.getPath('userData')); } catch (_) {}
  try { roots.push(app.getPath('documents')); } catch (_) {}
  try { roots.push(app.getPath('temp')); } catch (_) {}
  return roots;
}

ipcMain.handle('save-file-dialog', async (_, options) => {
  const res = await dialog.showSaveDialog(mainWindow, options);
  if (!res.canceled && res.filePath) grantedPaths.add(path.resolve(res.filePath));
  return res;
});
ipcMain.handle('open-file-dialog', async (_, options) => {
  const res = await dialog.showOpenDialog(mainWindow, options);
  for (const p of res.filePaths || []) grantedPaths.add(path.resolve(p));
  return res;
});
ipcMain.handle('write-file', async (_, filePath, data) => {
  // E41: أي مسار بره مجلدات البرنامج أو حوار المستخدم بيترفض
  if (!security.isAllowedPath(filePath, allowedRoots(), grantedPaths)) {
    return { success: false, error: 'مسار غير مسموح' };
  }
  try {
    fs.writeFileSync(filePath, data, 'utf8');
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
});
ipcMain.handle('append-file', async (_, filePath, data) => {
  if (!security.isAllowedPath(filePath, allowedRoots(), grantedPaths)) {
    return { success: false, error: 'مسار غير مسموح' };
  }
  try {
    fs.appendFileSync(filePath, data, 'utf8');
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
});
ipcMain.handle('delete-file', async (_, filePath) => {
  if (!security.isAllowedPath(filePath, allowedRoots(), grantedPaths)) {
    return { success: false, error: 'مسار غير مسموح' };
  }
  try {
    fs.unlinkSync(filePath);
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
});
ipcMain.handle('read-file', async (_, filePath) => {
  if (!security.isAllowedPath(filePath, allowedRoots(), grantedPaths)) {
    return { success: false, error: 'مسار غير مسموح' };
  }
  try {
    return { success: true, data: fs.readFileSync(filePath, 'utf8') };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

// ── IPC: Database (SQLite) ──
ipcMain.handle('db-load', () => {
  try {
    return { success: true, data: getDb().loadAllData() };
  } catch (err) {
    console.error(err);
    return { success: false, error: err.message };
  }
});

ipcMain.handle('db-save', (_, data, options) => {
  try {
    // نعيد نتيجة الحفظ نفسها حتى تعرف الواجهة أن الحفظ رُفض (حالة فارغة)
    return getDb().saveAllData(data, options);
  } catch (err) {
    console.error(err);
    return { success: false, error: err.message };
  }
});

// D-07 (r49): حفظ سطح المكتب لازم يكون «يا الاتنين يا ولا واحد». الواجهة
// بتكتب المرآة المحلية في نفس نداء الحفظ، فلو القاعدة رفضت بعدها كانت المرآة
// بتفضل مكتوبة و«تم الحفظ» بيظهر — والعميل يختفي أول ما يفتح من القاعدة.
// القناة دي متزامنة (better-sqlite3 متزامن) فالرد بيوصل قبل أي كتابة تانية.
ipcMain.on('db-save-sync', (event, data, options) => {
  try {
    event.returnValue = getDb().saveAllData(data, options);
  } catch (err) {
    console.error(err);
    event.returnValue = { success: false, error: err.message };
  }
});

ipcMain.handle('db-export-json', () => {
  try {
    return { success: true, data: getDb().exportJson() };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

ipcMain.handle('db-import-json', (_, jsonStr) => {
  try {
    return getDb().importJson(jsonStr);
  } catch (err) {
    return { success: false, message: err.message };
  }
});

// ── IPC: النسخ الاحتياطي التلقائي اليومي ──
ipcMain.handle('backup-config-get', () => backupMod.loadConfig());

ipcMain.handle('backup-config-choose-folder', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory', 'createDirectory'],
    title: 'اختر مجلد حفظ النسخ الاحتياطية اليومية'
  });
  if (result.canceled || !result.filePaths[0]) return backupMod.loadConfig();
  const cfg = backupMod.loadConfig();
  cfg.backupPath = result.filePaths[0];
  backupMod.saveConfig(cfg);
  return cfg;
});

ipcMain.handle('backup-config-set-enabled', (_, enabled) => {
  const cfg = backupMod.loadConfig();
  cfg.enabled = !!enabled;
  backupMod.saveConfig(cfg);
  return cfg;
});

ipcMain.handle('backup-run-now', () => {
  // فرض تشغيل فوري (مثلاً لاختبار الإعداد) بغض النظر عن كون نسخة اليوم أُخذت أصلاً
  try {
    const cfg = backupMod.loadConfig();
    cfg.lastBackupDate = ''; // لإجبار التشغيل الآن حتى لو أُخذت نسخة اليوم بالفعل
    backupMod.saveConfig(cfg);
    const result = backupMod.maybeRunAutoBackup(() => getDb().exportJson());
    return { success: !!result.ran, ...result, config: backupMod.loadConfig() };
  } catch (e) {
    return { success: false, error: e.message };
  }
});

ipcMain.handle('db-path', () => {
  try {
    return getDb().getDbPath();
  } catch {
    return null;
  }
});
