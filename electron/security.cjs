/**
 * قواعد أمان الجسر (E41) وسياسة المحتوى (E42)
 * ==========================================
 * قبل كده: write-file/read-file كانوا بيقبلوا أي مسار، وopen-external أي
 * بروتوكول، وأي نافذة منبثقة مسموحة — فأي ثغرة في الواجهة تبقى قراءة وكتابة
 * ملفات على جهاز المحل. هنا القواعد في مكان واحد، ومستخدمة من main.cjs
 * ومقيسة بحراس.
 */
'use strict';
const path = require('path');
const fs = require('fs');

/** المسارات المسموحة: مجلدات البرنامج + أي مسار اختاره المستخدم بنفسه من حوار الحفظ/الفتح */
function allowedRoots(dirs) {
  return (dirs || []).filter(Boolean).map(d => path.resolve(d));
}

/**
 * هل المسار مسموح؟ (بعد resolve، وبمقارنة حدود المسار مش النص)
 * granted: مجموعة المسارات اللي المستخدم اختارها من حوار النظام.
 */
/**
 * E-06 (المراجع): `path.resolve` لوحده مش كفاية — symlink جوّه مجلد مسموح بيشاور
 * على ملف برّه كان بيعدّي، لأن المقارنة نصية على المسار قبل حل الرابط.
 * بنحل الرابط الحقيقي للطرفين (المطلوب والجذر)، ونقارن على الحقيقي.
 * ملف لسه ما اتولدش (realpath بيفشل) ⇒ بنحل أقرب أب موجود.
 */
function realPathOf(p) {
  try {
    return fs.realpathSync(p);
  } catch {
    try {
      const parent = path.dirname(p);
      if (parent && parent !== p) return path.join(fs.realpathSync(parent), path.basename(p));
    } catch { /* الأب كمان مش موجود */ }
    return path.resolve(p);
  }
}

function isAllowedPath(filePath, roots, granted) {
  if (typeof filePath !== 'string' || !filePath) return false;
  const resolved = path.resolve(filePath);
  const real = realPathOf(resolved);
  if (granted && (granted.has(resolved) || granted.has(real))) return true;
  return allowedRoots(roots).some(root => {
    const realRoot = realPathOf(root);
    if (real === realRoot || real.startsWith(realRoot + path.sep)) return true;
    // المقارنة النصية بس لما الرابط مااتحلّش (مسار لسه ما اتولدش)
    if (real === resolved) return resolved === root || resolved.startsWith(root + path.sep);
    return false;
  });
}

/** الروابط الخارجية: https فقط */
function isAllowedExternalUrl(url) {
  try {
    const u = new URL(String(url));
    return u.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * نوافذ التقارير: مسموحة للصفحات الداخلية فقط (ملفات البرنامج أو dev server)،
 * وأي رابط خارجي بيترفض — بيتفتح في المتصفح لو المستخدم طلبه بنفسه.
 */
function isAllowedWindowUrl(url, internalOrigins) {
  if (!url) return false;
  if (String(url).startsWith('file://')) return true;
  try {
    const u = new URL(String(url));
    return (internalOrigins || []).includes(u.origin);
  } catch {
    return false;
  }
}

/**
 * المصادر اللي img-src بيسمح بها. فيه تصريحان منفصلان: القائمة دي (السياسة)
 * وLOGO_ACCEPTED_SCHEMES في src/lib/imageSources.ts (فلتر الصور). الاتنين
 * مش مصدر واحد — الحارس e42 هو اللي بيمنعهم من التباعد.
 */
const LOGO_ACCEPTED_SCHEMES = ['data', 'https'];

/** سياسة المحتوى: سكربتات وأنماط وخطوط من البرنامج نفسه فقط (الخط محلي بعد E52)، وصور data/https حسب الفلتر */
/** img-src مبني من قائمة السياسة (LOGO_ACCEPTED_SCHEMES) — والحارس e42 بيقارنها بفلتر الصور */
function imgSrcDirective() {
  const schemeSource = { data: 'data:', https: 'https:' };
  const parts = ["'self'", 'blob:'];
  for (const scheme of LOGO_ACCEPTED_SCHEMES) {
    if (schemeSource[scheme] && !parts.includes(schemeSource[scheme])) parts.push(schemeSource[scheme]);
  }
  return 'img-src ' + parts.join(' ');
}

function cspHeader() {
  return [
    "default-src 'self'",
    "script-src 'self'",
    // E52: الخط محلي، فمافيش أي مصدر خارجي للأنماط ولا للخطوط
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
    imgSrcDirective(),
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'"
  ].join('; ');
}

module.exports = { isAllowedPath, isAllowedExternalUrl, isAllowedWindowUrl, cspHeader, allowedRoots, LOGO_ACCEPTED_SCHEMES };
