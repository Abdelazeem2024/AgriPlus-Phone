/**
 * المبيدات الزراعيه — نظام التفعيل بالتوقيع الرقمي (Ed25519 Digital Signature)
 * ==========================================================================
 * هذا الملف يحتوي على منطق "التحقق فقط" — يُشحن داخل برنامج العميل الخاص
 * بهذا المنتج فقط. لا يحتوي هذا الملف على أي مفتاح خاص (Private Key) أو أي
 * سرّ يمكن استخدامه لتوليد أكواد تفعيل جديدة. المفتاح الخاص يبقى فقط في
 * license-generator/keys/PROD-002/ على جهاز البائع.
 *
 * هذا الملف مولَّد تلقائياً من أداة تفعيل Agri Plus (قالب موحّد لكل البرامج)
 * بتاريخ 2026-08-08. كل برنامج معزول تماماً عن غيره عبر PRODUCT_ID
 * ومفتاح عام مختلفين: كود هذا البرنامج لن يعمل إطلاقاً على أي برنامج آخر.
 *
 * صيغة كود التفعيل:
 *   AGRI2.<payload بترميز base64url>.<التوقيع بترميز base64url>
 *
 * حقول الـ payload (مفصولة بـ |):
 *   productId | machineId | type | expiry | firstActivation | reissueCount | issuedAt
 */
'use strict';
const crypto = require('crypto');
const os = require('os');
const fs = require('fs');
const path = require('path');

// هوية الجهاز لازم تفضل هي هي بعد التحديث وبعد إلغاء التثبيت وإعادة التثبيت،
// وإلا كود صالح داخل مدته بيترفض و«الجهاز اتغير» وهو ما اتغيرش (شكوى المالك).
// الحل: معرّف مثبَّت في مجلد المستندات (لا يمسحه إلغاء التثبيت)، وأول تشغيل
// بيحسب بصمة العتاد ويكتبها هناك، وبعد كده بنقرأ المثبَّت ومابنحسبش تاني.
const DEVICE_ID_FILE = 'agri-plus-device-id.txt';
const ACTIVATION_FILE = 'agri-plus-activation.json';
const INSTALL_ID_FILE = 'agri-plus-install-id.txt';

function normalizeDeviceId(raw) {
  return String(raw || '').trim().toUpperCase().slice(0, 32);
}

/**
 * هوية الجهاز = بصمة العتاد الثابتة، مع سجل بآخر 3 بصمات مقبولة في المستندات.
 * - أول تشغيل بعد تحديث: بنقرأ ملف الهوية القديم (اللي الكود القديم اتصدر له)
 *   وبنحطه في السجل مع البصمة الثابتة — فالكود القديم بيفضل مقبول.
 * - بعد كده: candidates = السجل كله (فيه القديم والجديد)، وknown = هل البصمة
 *   الحالية موجودة في السجل.
 * - بصمة مش في السجل = جهاز مختلف → مرفوض.
 * الملف مش هوية: أي قيمة مش 32-hex بتتفلتر.
 */
const HISTORY_FILE = 'agri-plus-device-history.json';

function readHistory(dir) {
  try {
    const arr = JSON.parse(fs.readFileSync(path.join(dir || os.homedir(), HISTORY_FILE), 'utf8'));
    return Array.isArray(arr) ? arr.map(normalizeDeviceId).filter(v => /^[0-9A-F]{32}$/.test(v)) : [];
  } catch (_) {
    return [];
  }
}

function writeHistory(dir, list) {
  try {
    const target = dir || os.homedir();
    fs.mkdirSync(target, { recursive: true });
    fs.writeFileSync(path.join(target, HISTORY_FILE), JSON.stringify([...new Set(list)].slice(-3), null, 2), 'utf8');
    return true;
  } catch (_) {
    return false;
  }
}

/** معرّف النسخة القديمة: من الملف اللي الكود اتصدر له فعلاً، وإلا البصمة القديمة المحسوبة */
function legacyIdsFromDisk(dir) {
  const ids = [];
  try {
    const stored = normalizeDeviceId(fs.readFileSync(path.join(dir || os.homedir(), DEVICE_ID_FILE), 'utf8'));
    if (/^[0-9A-F]{32}$/.test(stored)) ids.push(stored);
  } catch (_) { /* مفيش ملف قديم */ }
  const legacy = legacyFingerprint();
  if (!ids.includes(legacy)) ids.push(legacy);
  return ids;
}

/** الهوية: { id, candidates, known, migrated } */
function resolveDeviceIdentity(dir) {
  // E-01: معرّف التثبيت بيتولّد هنا أول مرة وبيفضل ثابت بعد كده
  getOrCreateInstallId(dir);
  const current = stableFingerprint(dir);
  const history = readHistory(dir);
  // البصمة الحالية بتتضاف للسجل **دايماً**، مش بس أول مرة.
  // لو سجل قديم اتعمل ببصمة بحساب مختلف (أو اتقصّر لآخر ٣)، البصمة الحالية
  // كانت بتغيب عنه، والحارس كان يقول «جهاز آخر» لكود سليم على نفس الجهاز —
  // وده بالظبط اللي المالك والمراجع شافوه بعد التحديث.
  // بنضيف البصمة الحالية للسجل بس لو السجل ده يثبت إنه بتاع الجهاز ده:
  // فيه بصمة قديمة بنفس حساب البصمة القديم (يعني نسخة أقدم من البرنامج)،
  // أو معرّف الملف اللي على نفس الجهاز. سجل منسوخ من جهاز تاني مايتوسّعش،
  // فالكود مايتنقلش مع مجلد منسوخ.
  const ownIds = new Set([current, legacyFingerprint(), ...legacyIdsFromDisk(dir)]);
  const belongsHere = history.length === 0 || history.some(id => ownIds.has(id));
  const merged = belongsHere
    ? [...new Set([...history, current, ...(history.length ? [] : legacyIdsFromDisk(dir))])].slice(-3)
    : history;
  const changed = merged.length !== history.length || merged.some((v, i) => v !== history[i]);
  if (changed) writeHistory(dir, merged);
  return { id: current, candidates: merged, known: history.length === 0 || merged.includes(current), migrated: history.length === 0 };
}

/** للتوافق: معرّف الجهاز الحالي (بصمة العتاد الثابتة) — من غير أي إعادة كتابة للسجل */
function getOrCreateDeviceId(dir) {
  return resolveDeviceIdentity(dir).id;
}

/** سجل التفعيل: عشان إعادة التثبيت ماتطلبش كوداً جديداً */
/**
 * مجلد على مستوى الجهاز (مش حساب ويندوز واحد): التفعيل لازم يبان لنفس
 * الجهاز أيّ حساب فتح البرنامج — المالك بيثبّت، الكاشير بيشتغل.
 * البرنامج قبل كده كان بيحط السجل في «مستندات» الحساب الحالي، فحساب تاني
 * ماكانش يشوف الترخيص ويطلب كود جديد.
 */
function machineWideDir() {
  if (process.platform !== 'win32') return null;
  const base = process.env.ProgramData || process.env.ALLUSERSPROFILE;
  return base ? path.join(base, 'AgriPlus') : null;
}

/**
 * ترحيل حالة الترخيص من مكان قديم (مستندات الحساب / userData) للمكان الحالي:
 * بينسخ الملفات الناقصة بس، وبعد النسخ بيعيد التحقق من الكود فعلياً.
 */
function migrateLegacyState(dir, legacyDirs) {
  // E-01: معرّف التثبيت جزء من هوية الجهاز — لازم ينتقل مع الترحيل، وإلا
  // البصمة بتتغيّر بعد نقل مجلد البيانات والكود السليم يبان «جهاز آخر».
  const files = [ACTIVATION_FILE, DEVICE_ID_FILE, HISTORY_FILE, INSTALL_ID_FILE];
  const copied = [];
  try { fs.mkdirSync(dir, { recursive: true }); } catch (_) { return { migrated: false, copied, verified: null }; }
  for (const legacy of legacyDirs || []) {
    if (!legacy || path.resolve(legacy) === path.resolve(dir)) continue;
    for (const f of files) {
      const from = path.join(legacy, f);
      const to = path.join(dir, f);
      try {
        if (fs.existsSync(to) || !fs.existsSync(from)) continue;
        fs.copyFileSync(from, to);
        copied.push(f);
      } catch (_) { /* ملف مقفول أو صلاحيات — منكمل بالباقي */ }
    }
  }
  const rec = readRecordAt(dir);
  const verified = rec ? verifyLicenseForDevice(rec.code, dir) : null;
  return { migrated: copied.length > 0, copied, verified };
}

/**
 * إلغاء التفعيل على هذا الجهاز (نقل الترخيص لجهاز آخر).
 * بيمسح سجل التفعيل بس — معرّف الجهاز وسجل الهوية بيفضلوا، عشان نفس الجهاز
 * يقدر يتفعّل تاني بنفس الكود. مفيش أي مسار تاني بيمسح الترخيص ضمنياً.
 */
function clearActivation(dir) {
  try {
    fs.rmSync(path.join(dir || os.homedir(), ACTIVATION_FILE), { force: true });
    return true;
  } catch (_) { return false; }
}

function readRecordAt(target) {
  try {
    const raw = fs.readFileSync(path.join(target || os.homedir(), ACTIVATION_FILE), 'utf8');
    const rec = JSON.parse(raw);
    if (rec && typeof rec.code === 'string' && rec.code.trim()) return rec;
  } catch (_) { /* لا يوجد سجل */ }
  return null;
}

function readActivationRecord(dir) {
  return readRecordAt(dir);
}

/**
 * ترحيل سجل التفعيل من مكان قديم لمكانه الحالي، مع تحقق فعلي بعد النقل
 * (مش افتراض إن النسخ نجح): بنقرا الملف اللي اتكتب، وبنعيد التحقق من الكود
 * اللي جواه على هوية الجهاز. لو التحقق فشل، بنرجّع الحالة والسبب.
 */
function migrateActivationRecord(dir, legacyDirs) {
  const current = readRecordAt(dir);
  if (current) return { migrated: false, record: current, verified: null };
  for (const legacy of legacyDirs || []) {
    if (!legacy || legacy === dir) continue;
    const rec = readRecordAt(legacy);
    if (!rec) continue;
    const wrote = writeActivationRecord(dir, rec);
    const back = wrote ? readRecordAt(dir) : null;
    const verified = back ? verifyLicenseForDevice(back.code, dir) : { valid: false, message: 'النسخ فشل' };
    return { migrated: true, from: legacy, record: back, verified };
  }
  return { migrated: false, record: null, verified: null };
}

function writeActivationRecord(dir, rec) {
  try {
    const target = dir || os.homedir();
    fs.mkdirSync(target, { recursive: true });
    fs.writeFileSync(path.join(target, ACTIVATION_FILE), JSON.stringify(rec), 'utf8');
    return true;
  } catch (_) {
    return false;
  }
}

// ─────────────────────────────────────────────────────────────────────────
const PRODUCT_ID = 'PROD-002';

const PUBLIC_KEY_PEM = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAlOlc86wPO/hg231o1yWck2UlUyPqmMESd0X4QEicwz8=
-----END PUBLIC KEY-----`;

const CODE_PREFIX = 'AGRI2';
// ─────────────────────────────────────────────────────────────────────────

/**
 * بصمة العتاد الثابتة: النظام + المعمارية + موديل المعالج فقط.
 * اسم الجهاز وحجم الذاكرة اتشالوا لأنهم اللي بيتغيروا مع تحديث أو ترقية
 * ذاكرة — وكانوا بيخلّوا كوداً صالحاً يبان «جهاز آخر» (شكوى المالك).
 */
function fingerprintFrom(platform, arch, cpuModel, installId) {
  // E-01: من غير installId كانت كل الأجهزة بنفس (نظام + معمارية + معالج) بتطلع
  // نفس البصمة بالحرف — يعني كود جهاز بيشتغل على أي جهاز بنفس المعالج.
  const raw = `${String(installId || '')}|${platform}|${arch}|${cpuModel || 'unknown'}`;
  return crypto.createHash('sha256').update(raw).digest('hex').substring(0, 32).toUpperCase();
}

/** معرّف التثبيت: عشوائي أول مرة، ثابت عبر التحديثات، بيتغيّر بتثبيت جديد */
function readInstallId(dir) {
  try {
    const v = String(fs.readFileSync(path.join(dir || os.homedir(), INSTALL_ID_FILE), 'utf8')).trim().toUpperCase();
    return /^[0-9A-F]{32}$/.test(v) ? v : null;
  } catch (_) { return null; }
}

function getOrCreateInstallId(dir) {
  const existing = readInstallId(dir);
  if (existing) return existing;
  const id = crypto.randomBytes(16).toString('hex').toUpperCase();
  try {
    const target = dir || os.homedir();
    fs.mkdirSync(target, { recursive: true });
    fs.writeFileSync(path.join(target, INSTALL_ID_FILE), id, 'utf8');
  } catch (_) { /* الذاكرة كافية لهذه الجلسة */ }
  return id;
}

function stableFingerprint(dir) {
  return fingerprintFrom(os.platform(), os.arch(), os.cpus()[0]?.model, readInstallId(dir) || '');
}

/** بصمة النسخة القديمة — للترحيل فقط: أكواد العملاء الحاليين موقَّعة عليها */
function legacyFingerprint() {
  const raw = `${os.hostname()}|${os.platform()}|${os.arch()}|${os.cpus()[0]?.model || 'unknown'}|${String(os.totalmem())}`;
  return crypto.createHash('sha256').update(raw).digest('hex').substring(0, 32).toUpperCase();
}

/** البصمة الحالية (الثابتة) — ده اللي بيتبعت للبائع */
function getMachineId(dir) {
  return stableFingerprint(dir);
}

function encodePayload(fields) {
  const { productId, machineId, type, expiry, firstActivation, reissueCount, issuedAt } = fields;
  return [productId, machineId, type, expiry, firstActivation, String(reissueCount), issuedAt].join('|');
}

function decodePayload(payloadStr) {
  const parts = payloadStr.split('|');
  if (parts.length !== 7) return null;
  const [productId, machineId, type, expiry, firstActivation, reissueCount, issuedAt] = parts;
  return { productId, machineId, type, expiry, firstActivation, reissueCount: Number(reissueCount), issuedAt };
}

function verifyLicenseCode(code, currentMachineId) {
  if (!code || typeof code !== 'string') {
    return { valid: false, message: 'كود التفعيل فارغ' };
  }

  const trimmed = code.trim();
  const parts = trimmed.split('.');
  if (parts.length !== 3 || parts[0] !== CODE_PREFIX) {
    return { valid: false, message: 'صيغة كود التفعيل غير صحيحة' };
  }

  let payloadStr, signature;
  try {
    payloadStr = Buffer.from(parts[1], 'base64url').toString('utf8');
    signature = Buffer.from(parts[2], 'base64url');
  } catch {
    return { valid: false, message: 'تعذّر قراءة كود التفعيل' };
  }

  let sigOk = false;
  try {
    sigOk = crypto.verify(null, Buffer.from(payloadStr, 'utf8'), PUBLIC_KEY_PEM, signature);
  } catch {
    sigOk = false;
  }
  if (!sigOk) {
    return { valid: false, reason: 'bad-signature', message: 'توقيع الكود غير صالح (الكود تالف أو متغيّر أثناء النسخ). راجع إن الكود اتنسخ كامل، ولو المشكلة فضلت ابعت الرسالة دي للدعم.' };
  }

  const payload = decodePayload(payloadStr);
  if (!payload) {
    return { valid: false, message: 'بيانات الكود غير مكتملة' };
  }

  if (payload.productId !== PRODUCT_ID) {
    return { valid: false, reason: 'wrong-product', message: 'الكود ده لمنتج تاني (مش كود أجري بلس للحاسوب). راجع الكود اللي وصلك من البائع.' };
  }

  if (payload.machineId !== currentMachineId) {
    return { valid: false, reason: 'machine-mismatch', message: 'الكود ده اتصدر لجهاز تاني (بصمة الجهاز مختلفة). لو ده نفس الجهاز بعد تحديث أو إعادة تثبيت، ده خلل عندنا مش عندك — ابعت الرسالة دي للدعم، ومش محتاج تشتري كود جديد.' };
  }

  if (payload.type === 'PERM') {
    return { valid: true, type: 'permanent', message: 'ترخيص دائم صالح', payload };
  }

  if (payload.type === 'YEAR') {
    if (!/^\d{8}$/.test(payload.expiry)) {
      return { valid: false, message: 'تاريخ انتهاء غير صالح' };
    }
    const expStr = `${payload.expiry.slice(0, 4)}-${payload.expiry.slice(4, 6)}-${payload.expiry.slice(6, 8)}`;
    const expDate = new Date(expStr + 'T23:59:59');
    if (isNaN(expDate.getTime())) {
      return { valid: false, message: 'تاريخ انتهاء غير صالح' };
    }
    if (expDate.getTime() < Date.now()) {
      return { valid: false, reason: 'expired', message: 'الترخيص ده انتهت صلاحيته بتاريخ ' + expStr + '. ده مش عيب في التثبيت.' };
    }
    return {
      valid: true,
      type: 'yearly',
      expiresAt: expDate.toISOString(),
      message: 'ترخيص سنوي صالح حتى ' + expStr,
      payload
    };
  }

  return { valid: false, message: 'نوع ترخيص غير معروف' };
}

/**
 * يتحقق من الكود على هوية الجهاز المحلولة (بصمة ثابتة + سجل البصمات).
 * الترحيل: أكواد العملاء الحاليين موقَّعة على البصمة القديمة، فبنقبل أي
 * بصمة من قائمة candidates — لكن بس لو البصمة الحالية معروفة في السجل.
 */
function verifyLicenseForDevice(code, dir, verifyFn) {
  const verify = verifyFn || verifyLicenseCode;
  const identity = resolveDeviceIdentity(dir);
  if (!identity.known) {
    return { valid: false, message: 'هذا الكود مخصص لجهاز آخر — لو رقم الجهاز اتغيّر (تحديث أو تثبيت جديد) اطلب كوداً جديداً من البائع ببصمة الجهاز الحالية.', identity, machineChanged: true };
  }
  let last = { valid: false, message: 'لا يوجد ترخيص مخزَّن' };
  for (const candidate of identity.candidates) {
    const res = verify(code, candidate);
    if (res.valid) return { ...res, identity };
    last = res;
  }
  return { ...last, identity };
}

function isStoredLicenseValid(storedCode, currentMachineId) {
  if (!storedCode) return { valid: false, message: 'لا يوجد ترخيص مخزَّن' };
  return verifyLicenseCode(storedCode, currentMachineId);
}

module.exports = {
  PRODUCT_ID,
  CODE_PREFIX,
  PUBLIC_KEY_PEM,
  DEVICE_ID_FILE,
  ACTIVATION_FILE,
  getMachineId,
  getOrCreateDeviceId,
  resolveDeviceIdentity,
  stableFingerprint,
  fingerprintFrom,
  getOrCreateInstallId,
  readInstallId,
  INSTALL_ID_FILE,
  legacyFingerprint,
  readHistory,
  writeHistory,
  HISTORY_FILE,
  readActivationRecord,
  writeActivationRecord,
  migrateActivationRecord,
  migrateLegacyState,
  clearActivation,
  machineWideDir,
  encodePayload,
  decodePayload,
  verifyLicenseCode,
  verifyLicenseForDevice,
  isStoredLicenseValid
};
