/**
 * النسخ الاحتياطي التلقائي اليومي
 * ==================================
 * منفصل تماماً عن التصدير اليدوي (الذي يبقى كما هو من داخل شاشة الإعدادات).
 * يعمل بالكامل داخل العملية الرئيسية لـ Electron حتى يستمر بغض النظر عن
 * الصفحة المفتوحة في الواجهة، ويستخدم exportJson() الشاملة: كل البيانات
 * + deviceState (آخر حالة جهاز بعتتها الواجهة مع حفظة سطح مكتب، مخزنة في
 * meta) + بصمة سلامة على المحتوى كله بنفس صيغة التصدير اليدوي (EXP-01).
 * الفرق الوحيد عن اليدوي: deviceState اليدوي لحظية من الواجهة، واليومية
 * آخر حالة محفوظة مع آخر حفظة.
 *
 * آلية العمل: تطبيقات سطح المكتب لا تعمل في الخلفية 24 ساعة بشكل موثوق، لذلك
 * الأسلوب العملي الصحيح هو: عند كل إقلاع للبرنامج، وكل ساعة أثناء بقائه مفتوحاً،
 * نتحقق: "هل أُخذت نسخة اليوم بالفعل؟" — إن لم تكن، نأخذها فوراً تلقائياً.
 * هذا يضمن نسخة واحدة يومياً بالضبط بمجرد أن يُفتح البرنامج في ذلك اليوم،
 * بدون الحاجة لأي جدولة نظام تشغيل معقدة.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { app } = require('electron');
const { verifyBackupJson } = require('./backupVerify.cjs');

const CONFIG_FILE = path.join(app.getPath('userData'), 'backup-config.json');
const BACKUP_PREFIX = 'agriplus-auto-backup-';
/** D-09: أقصى عدد نسخ يومية محفوظة (الأقدم بيتمسح) */
const MAX_BACKUPS = 10;
const RETENTION_DAYS = 14; // أسبوعان

function todayStr() {
  return new Date().toISOString().slice(0, 10); // YYYY-MM-DD
}

function loadConfig() {
  try {
    const raw = fs.readFileSync(CONFIG_FILE, 'utf8');
    const cfg = JSON.parse(raw);
    return {
      backupPath: cfg.backupPath || '',
      enabled: !!cfg.enabled,
      lastBackupDate: cfg.lastBackupDate || '',
      lastBackupStatus: cfg.lastBackupStatus || '',
      retentionDays: Number.isFinite(cfg.retentionDays) ? cfg.retentionDays : RETENTION_DAYS
    };
  } catch {
    return { backupPath: '', enabled: false, lastBackupDate: '', lastBackupStatus: '', retentionDays: RETENTION_DAYS };
  }
}

function saveConfig(cfg) {
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2), 'utf8');
}

/** يحذف نسخ التصدير التلقائي الأقدم من مدة الاحتفاظ المحددة، دون المساس بأي ملف آخر */
function cleanupOldBackups(dir, retentionDays) {
  let removed = 0;
  try {
    const files = fs.readdirSync(dir);
    const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
    for (const file of files) {
      // نتحقق من الاسم (بادئة مخصصة لملفاتنا فقط) حتى لا نلمس أي ملف آخر
      // للمستخدم قد يكون محفوظاً في نفس المجلد بالخطأ
      if (!file.startsWith(BACKUP_PREFIX) || !file.endsWith('.json')) continue;
      const filePath = path.join(dir, file);
      try {
        const stat = fs.statSync(filePath);
        if (stat.mtimeMs < cutoff) {
          fs.unlinkSync(filePath);
          removed++;
        }
      } catch { /* تجاهل ملف تعذّر الوصول إليه ولا نوقف بقية التنظيف */ }
    }
  } catch { /* المجلد نفسه غير متاح — سيُبلَّغ عنه في نتيجة النسخ نفسها */ }
  // D-09 (المراجع): التقليم بالعمر لوحده ما بيمسحش نسخ كتير من نفس اليوم،
  // فبقى فيه سقف عددي كمان: أحدث MAX_BACKUPS نسخة، والأقدم بيتمسح.
  try {
    const ours = fs.readdirSync(dir)
      .filter(f => f.startsWith(BACKUP_PREFIX) && f.endsWith('.json'))
      .map(f => { const full = path.join(dir, f); return { full, mtime: fs.statSync(full).mtimeMs }; })
      .sort((a, b) => b.mtime - a.mtime);
    for (const extra of ours.slice(MAX_BACKUPS)) {
      try { fs.unlinkSync(extra.full); removed++; } catch { /* ملف مقفول */ }
    }
  } catch { /* المجلد غير متاح */ }
  return removed;
}

/**
 * يُنفَّذ عند كل فحص (إقلاع + كل ساعة). يأخذ نسخة فقط إذا: الميزة مفعّلة،
 * يوجد مسار محدد صالح، ولم تُؤخَذ نسخة اليوم بعد.
 */
function maybeRunAutoBackup(exportJsonFn) {
  const cfg = loadConfig();
  if (!cfg.enabled || !cfg.backupPath) return { ran: false };

  const today = todayStr();
  if (cfg.lastBackupDate === today) return { ran: false }; // أُخذت بالفعل اليوم

  try {
    if (!fs.existsSync(cfg.backupPath)) {
      cfg.lastBackupStatus = 'فشل: المسار المحدد لم يعد موجوداً — تحقق منه في الإعدادات';
      saveConfig(cfg);
      return { ran: false, error: cfg.lastBackupStatus };
    }

    const json = exportJsonFn();
    // EXP-01 (قرار المالك ١٦ ديسمبر ٢٠٢٦): النسخة اليومية **شاملة** زي
    // التصدير اليدوي بالحرف — كل حرف وصورة وكود التفعيل والأقفال. كانت
    // بتتجرّد هنا (D-10) فنسخة الكمبيوتر اليومية أضعف من نسخة الهاتف
    // واسترجاعها يفقد التفعيل والإعدادات. الملف بالتالي حساس زي كلمة
    // السر: ما يتنقلش ولا يتشارك، وحالته بتقول كده صراحة.
    const fileName = `${BACKUP_PREFIX}${today}.json`;
    const filePath = path.join(cfg.backupPath, fileName);
    // D-10: كتابة **ذرية**: ملف مؤقت ⇒ fsync ⇒ rename. انقطاع الكهربا في النص
    // كان بيسيب نسخة ناقصة على الاسم النهائي — وقت ما المحل محتاجها بالظبط.
    const tmpPath = filePath + '.tmp';
    const fd = fs.openSync(tmpPath, 'w');
    try {
      fs.writeFileSync(fd, json, 'utf8');
      try { fs.fsyncSync(fd); } catch { /* بعض الأنظمة */ }
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmpPath, filePath);

    // E57: اقرأ الملف بعد كتابته وتأكد إنه يرجع يُقرأ وبنفس عدد السجلات
    const readBack = fs.readFileSync(filePath, 'utf8');
    let source;
    try { source = JSON.parse(json); } catch { source = null; }
    // D-10/D-17: التحقق الداخلي بعد الكتابة خفيف (قراءة + وجود المصفوفات).
    // التحقق الصارم للنسخ اللي المستخدم بيستوردها، مش للقراءة الداخلية.
    let check;
    try {
      const back = JSON.parse(readBack);
      const same = ['customers', 'products', 'invoices'].every(k => Array.isArray(back[k]));
      check = same
        ? { ok: true, message: 'النسخة تُقرأ', counts: { customers: back.customers.length, products: back.products.length, invoices: back.invoices.length } }
        : { ok: false, message: 'النسخة المكتوبة ناقصة بيانات' };
    } catch (e) {
      check = { ok: false, message: 'النسخة المكتوبة مش JSON مقروء' };
    }
    const sameCounts = !!source && check.ok &&
      readBack === json &&
      (check.counts.customers === (source.customers?.length || 0)) &&
      (check.counts.invoices === (source.invoices?.length || 0));
    if (!check.ok || !sameCounts) {
      cfg.lastBackupStatus = 'فشل التحقق: النسخة المكتوبة لا ترجع تُقرأ بنفس البيانات';
      saveConfig(cfg);
      return { ran: false, error: cfg.lastBackupStatus, filePath };
    }

    const removed = cleanupOldBackups(cfg.backupPath, cfg.retentionDays);

    cfg.lastBackupDate = today;
    cfg.lastBackupStatus = `نجحت آخر نسخة شاملة بتاريخ ${today} (تم التحقق من قراءتها: ${check.counts.customers} عميل، ${check.counts.invoices} فاتورة)${removed ? ` — وحُذفت ${removed} نسخة قديمة` : ''} — ملفها حساس (فيه كود التفعيل) فما تشاركهوش.`;
    saveConfig(cfg);
    return { ran: true, filePath, removed };
  } catch (e) {
    cfg.lastBackupStatus = 'فشل: ' + e.message;
    saveConfig(cfg);
    return { ran: false, error: e.message };
  }
}

module.exports = { loadConfig, saveConfig, maybeRunAutoBackup, todayStr };
