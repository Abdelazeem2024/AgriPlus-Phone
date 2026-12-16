/**
 * فحص سلامة الملفات (Integrity Check)
 * =====================================
 * يحمي من سيناريو لا يمنعه أي نظام توقيع رقمي بمفرده: أن يقوم شخص بتعديل
 * ملف `license.cjs` نفسه ليجعل دالة التحقق تُعيد "صحيح" دائماً بغض النظر عن
 * الكود المُدخَل، متجاوزاً كل آلية التوقيع تماماً بدون الحاجة لمعرفة أي مفتاح.
 *
 * الطريقة: عند بناء النسخة النهائية للبيع (قبل التغليف)، نحسب بصمة SHA-256
 * للملفات الحساسة ونحفظها في integrity-manifest.json. عند تشغيل البرنامج،
 * نعيد حساب نفس البصمات ونقارنها. أي اختلاف يعني أن أحد الملفات تغيّر منذ
 * البناء الرسمي.
 *
 * حدود هذا الفحص (بصراحة): شخص متمرّس جداً يمكنه نظرياً تعديل هذا الملف نفسه
 * ليتجاوز فحصه، أو إعادة توليد ملف manifest ليطابق نسخته المعدَّلة. لا يوجد
 * حل برمجي بحت من طرف العميل يمنع هذا 100% بدون خادم/عتاد خاص (TPM). الهدف
 * هنا هو رفع كلفة وصعوبة التلاعب، وليس ضماناً مطلقاً — طبقة حماية إضافية
 * فوق التوقيع الرقمي، وليست بديلاً عنه.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MANIFEST_PATH = path.join(__dirname, 'integrity-manifest.json');

// الملفات الحساسة التي نراقب سلامتها (منطق التفعيل ونقاط الدخول الرئيسية)
const WATCHED_FILES = ['license.cjs', 'main.cjs', 'db.cjs', 'preload.cjs'];

/**
 * R18: توقيع الحزمة — مش ملفات التفعيل بس.
 * قرار المالك (١٤ ديسمبر ٢٠٢٦): «النسخة اللي هتتصدر غير قابلة للتعديل من الأساس».
 * بنوسّع البصمة تغطي **حزمة التطبيق** نفسها: كل ملفات `electron/` التنفيذية
 * و`dist/` (حزمة الواجهة) لو موجودة وقت البناء. أي تعديل في الكود أو الأصول
 * بعد البناء بيبان كاختلاف بصمة، والبرنامج بيقف بحذر واضح.
 *
 * حد مقاس: ده فحص على مستوى **الملفات**؛ التأكيد النهائي (APK/EXE موقَّع
 * بمفتاح البناء) محتاج بناء موقَّع و keystore — مش متحقق هنا.
 */
function bundleFiles() {
  const out = [];
  const walk = (dir, prefix) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      const rel = prefix + '/' + entry.name;
      if (entry.isDirectory()) walk(full, rel);
      else if (/\.(js|cjs|mjs|css|html|json|png|svg|woff2?|ttf)$/i.test(entry.name)) out.push({ rel, full });
    }
  };
  const root = path.join(__dirname, '..');
  walk(path.join(root, 'electron'), 'electron');
  walk(path.join(root, 'dist'), 'dist');
  return out;
}

function hashFile(filePath) {
  const buf = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(buf).digest('hex');
}

/** يُستدعى مرة واحدة أثناء البناء (قبل التغليف النهائي) لإنشاء/تحديث الـ manifest */
function generateManifest(options) {
  const manifest = {};
  for (const file of WATCHED_FILES) {
    const p = path.join(__dirname, file);
    if (fs.existsSync(p)) manifest[file] = hashFile(p);
  }
  // R18: حزمة التطبيق كمان (electron/ + dist/ وقت البناء)
  // EXP-01/e236: بيان **المصدر** المسلَّم في الشجرة/ZIP لازم يكون
  // sourceOnly (electron/ بس) — dist أثر بناء محلي قديم كان بيتحتم في
  // البيان المسلَّم فيبان اختلاف/قِدم بلا معنى، وZIP المصدر بلا dist
  // أصلًا. بيان التغليف (electron:build بعد vite build) بيضم dist زي ما هو.
  const sourceOnly = !!(options && options.sourceOnly);
  for (const { rel, full } of bundleFiles()) {
    if (rel.endsWith('/integrity-manifest.json')) continue;
    if (sourceOnly && rel.startsWith('dist/')) continue;
    manifest[rel] = hashFile(full);
  }
  fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2), 'utf8');
  return manifest;
}

/**
 * يُستدعى عند إقلاع البرنامج للتحقق من عدم تعديل الملفات منذ البناء الرسمي.
 * @returns {{ ok: boolean, mismatches: string[], checked: boolean }}
 *          checked=false يعني عدم وجود manifest أصلاً (بيئة تطوير غالباً) — لا نُفشل الفحص حينها
 */
function isDevRuntime() {
  try {
    const { app } = require('electron');
    if (app && app.isPackaged === false) return true;
  } catch (_) { /* مش داخل إلكترون: نعتبره نسخة مشحونة */ }
  return process.env.AGRI_DEV === '1';
}

function checkIntegrity() {
  if (!fs.existsSync(MANIFEST_PATH)) {
    // E-08 (المراجع): كان بيرجّع ok:true لما البيان يغيب ⇒ فحص السلامة fail-open.
    // القاعدة: بيان غايب = رفض صريح، إلا في تشغيل تطوير معلَن.
    if (isDevRuntime()) {
      return { ok: true, mismatches: [], checked: false };
    }
    return { ok: false, mismatches: ['integrity-manifest.json مفقود — فحص سلامة الحزمة ماقدرش يتم'], checked: true, missingManifest: true };
  }
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  } catch {
    return { ok: false, mismatches: ['integrity-manifest.json تالف'], checked: true };
  }

  const mismatches = [];
  for (const file of WATCHED_FILES) {
    const expected = manifest[file];
    if (!expected) continue; // ملف لم يكن موجوداً وقت البناء، تجاهله
    const p = path.join(__dirname, file);
    if (!fs.existsSync(p)) { mismatches.push(file + ' (مفقود)'); continue; }
    const actual = hashFile(p);
    if (actual !== expected) mismatches.push(file);
  }
  // R18: وملفات الحزمة اللي اتختمت وقت البناء
  const root = path.join(__dirname, '..');
  for (const [rel, expected] of Object.entries(manifest)) {
    if (WATCHED_FILES.includes(rel)) continue;
    const full = path.join(root, rel);
    // ملفات dist/ أثر بناء: بتتولد من جديد وقت البناء، فغيابها مش تعديل
    if (!fs.existsSync(full)) { if (!rel.startsWith('dist/')) mismatches.push(rel + ' (مفقود)'); continue; }
    if (hashFile(full) !== expected) mismatches.push(rel);
  }

  return { ok: mismatches.length === 0, mismatches, checked: true };
}

module.exports = { generateManifest, checkIntegrity, WATCHED_FILES, bundleFiles };
