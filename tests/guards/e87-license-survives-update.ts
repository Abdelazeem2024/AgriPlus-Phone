/**
 * E87: الترخيص يعيش بعد التحديث وبعد إعادة التثبيت، ويبان لأي حساب ويندوز
 * على نفس الجهاز.
 *
 * المحاكاة: بنعمل مجلدات مؤقتة بتقوم مقام %PROGRAMDATA%\AgriPlus و«مستندات
 * الحساب» و%APPDATA%، وبنشغّل دوال license.cjs الحقيقية عليها. التوقيع نفسه
 * بيتغطى في e02b/e81، فبنستبدل التحقق من التوقيع هنا عشان نقيس قرارات
 * المكان والترحيل والهوية لوحدها.
 *
 * اللي المحاكاة مابتغطيهوش: ويندوز الحقيقي (صلاحيات ACL، تثبيت فعلي بـNSIS،
 * حسابات ويندوز متعددة). اللي بتغطيه: كل قرار في الكود بخصوص المسار والترحيل
 * والتحقق — بنفس الدوال اللي البرنامج بيناديها.
 */
import assert from 'node:assert';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const lic = require(path.join(here, '../../electron/license.cjs'));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'agri-lic-'));
const machineDir = path.join(tmp, 'ProgramData', 'AgriPlus'); // مكان على مستوى الجهاز
const docsDir = path.join(tmp, 'Documents');                 // مكان الحساب القديم
const appData = path.join(tmp, 'AppData', 'agri-plus');      // بيانات الحساب
for (const d of [machineDir, docsDir, appData]) fs.mkdirSync(d, { recursive: true });

function codeFor(machineId: string, type = 'PERM', expiry = '20991231') {
  const payload = lic.encodePayload({
    productId: lic.PRODUCT_ID, machineId, type, expiry,
    firstActivation: '20261212', reissueCount: 0, issuedAt: '20261212',
  });
  return `${lic.CODE_PREFIX}.${Buffer.from(payload, 'utf8').toString('base64url')}.${Buffer.from('sig').toString('base64url')}`;
}

const realVerify = crypto.verify;
(crypto as any).verify = () => true;
try {
  // ── 1) تثبيت أول + تفعيل بكود مدى الحياة ──
  const id = lic.getOrCreateDeviceId(machineDir);
  assert.match(id, /^[0-9A-F]{32}$/, 'معرّف الجهاز 32 hex: ' + id);
  const code = codeFor(id);
  assert.strictEqual(lic.verifyLicenseForDevice(code, machineDir).valid, true, 'التفعيل الأول');
  assert.ok(lic.writeActivationRecord(machineDir, { code, type: 'permanent', machineId: id }), 'سجل التفعيل اتكتب');

  // ── 2) تحديث في نفس المكان (نسخة جديدة من البرنامج) ──
  const afterUpdate = lic.verifyLicenseForDevice(lic.readActivationRecord(machineDir)!.code, machineDir);
  assert.strictEqual(afterUpdate.valid, true, 'بعد التحديث: الترخيص لسه شغّال من غير كود جديد');
  assert.strictEqual(lic.getOrCreateDeviceId(machineDir), id, 'معرّف الجهاز ما اتغيّرش بعد التحديث');

  // ── 3) سجل هوية قديم مالوش البصمة الحالية (سبب «جهاز آخر» بعد تحديث) ──
  const oldDir = path.join(tmp, 'old-identity');
  fs.mkdirSync(oldDir, { recursive: true });
  // سجل من نسخة أقدم من البرنامج: نفس الجهاز لكن بحساب البصمة القديم
  const legacyId = lic.legacyFingerprint();
  fs.writeFileSync(path.join(oldDir, lic.HISTORY_FILE), JSON.stringify([legacyId]), 'utf8');
  const oldCode = codeFor(legacyId);
  const res = lic.verifyLicenseForDevice(oldCode, oldDir);
  assert.strictEqual(res.valid, true, 'كود سليم على نفس الجهاز لازم يتقبل حتى لو السجل القديم مالوش البصمة الحالية: ' + res.message);
  const hist = lic.readHistory(oldDir);
  assert.ok(hist.includes(lic.stableFingerprint(oldDir)), 'البصمة الحالية اتضافت للسجل تلقائياً');

  // ── 4) ترحيل من مكان الحساب القديم (مستندات) للمكان الجديد على مستوى الجهاز ──
  const freshMachine = path.join(tmp, 'ProgramData2', 'AgriPlus');
  fs.mkdirSync(freshMachine, { recursive: true });
  fs.writeFileSync(path.join(docsDir, lic.ACTIVATION_FILE), JSON.stringify({ code, type: 'permanent', machineId: id }), 'utf8');
  fs.writeFileSync(path.join(docsDir, lic.DEVICE_ID_FILE), id, 'utf8');
  // E-01: التثبيت القديم بقى عنده معرّف تثبيت — الترحيل لازم ينقله معاه
  fs.writeFileSync(path.join(docsDir, lic.INSTALL_ID_FILE), lic.readInstallId(machineDir), 'utf8');
  const mig = lic.migrateLegacyState(freshMachine, [docsDir, appData]);
  assert.strictEqual(mig.migrated, true, 'الترحيل اتنفّذ');
  assert.ok(mig.copied.includes(lic.ACTIVATION_FILE), 'سجل التفعيل اتنقل: ' + mig.copied.join(','));
  assert.strictEqual(mig.verified && mig.verified.valid, true, 'والتحقق بعد الترحيل: صالح (مش افتراض)');
  assert.strictEqual(lic.getOrCreateDeviceId(freshMachine), id, 'ومعرّف الجهاز اتنقل معاه');

  // ── 5) حساب ويندوز تاني على نفس الجهاز: بيقرا من مكان الجهاز ──
  // (المحاكاة: مجلد حساب مختلف تماماً، ونفس مجلد الجهاز)
  const otherAccountDocs = path.join(tmp, 'OtherUser', 'Documents');
  fs.mkdirSync(otherAccountDocs, { recursive: true });
  const otherAccountRec = lic.readActivationRecord(freshMachine); // نفس المكان على مستوى الجهاز
  assert.ok(otherAccountRec && otherAccountRec.code === code, 'الحساب التاني بيشوف نفس الترخيص');
  assert.strictEqual(lic.verifyLicenseForDevice(otherAccountRec!.code, freshMachine).valid, true, 'والترخيص صالح له');

  // ── 6) إلغاء تثبيت وإعادة تثبيت: بيانات البرنامج بتتمسح، مكان الجهاز بيفضل ──
  fs.rmSync(appData, { recursive: true, force: true });      // %APPDATA%\agri-plus راح
  fs.rmSync(otherAccountDocs, { recursive: true, force: true });
  const afterReinstall = lic.verifyLicenseForDevice(lic.readActivationRecord(freshMachine)!.code, freshMachine);
  assert.strictEqual(afterReinstall.valid, true, 'بعد إعادة التثبيت: مفيش طلب كود جديد');

  // ── 7) لو مكان الجهاز نفسه اتمسح: الترحيل من مستندات الحساب بيرجّعه ──
  fs.rmSync(freshMachine, { recursive: true, force: true });
  fs.mkdirSync(freshMachine, { recursive: true });
  const recover = lic.migrateLegacyState(freshMachine, [docsDir]);
  assert.strictEqual(recover.migrated, true, 'الاسترجاع من المستندات اشتغل');
  assert.strictEqual(lic.verifyLicenseForDevice(lic.readActivationRecord(freshMachine)!.code, freshMachine).valid, true, 'والترخيص رجع صالح');

  // ── 8) الكود الفاضي مايتمسحش فوق كود محفوظ (مسار الحفظ في db.cjs) ──
  const dbSrc = fs.readFileSync(path.join(here, '../../electron/db.cjs'), 'utf8');
  assert.ok(/const effectiveCode = \(lic\.licenseCode && String\(lic\.licenseCode\)\.trim\(\)\) \|\| \(storedRow && storedRow\.license_code\) \|\| '';/.test(dbSrc),
    'الحفظ لازم يستخدم الكود المحفوظ لما الواجهة تبعت كود فاضي');
  assert.ok(/licenseCode: effectiveCode/.test(dbSrc), 'والكود المتكتب في القاعدة هو الفعّال مش الفاضي');
  assert.strictEqual(lic.isStoredLicenseValid('', id).valid, false, 'كود فاضي مش ترخيص');
} finally {
  (crypto as any).verify = realVerify;
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log('PASS E87: الترخيص بيعيش بعد التحديث وإعادة التثبيت، ومكانه على مستوى الجهاز مع ترحيل متحقَّق');
