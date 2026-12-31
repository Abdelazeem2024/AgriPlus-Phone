/**
 * E71: كود التفعيل بيفضل صالح لنفس الجهاز عبر التحديث وإعادة التثبيت وترقية
 * الذاكرة — وبيرفض جهازاً تانياً حتى لو الملفات اتنسخت عليه.
 * الهوية = بصمة عتاد ثابتة (نظام + معمارية + معالج)، والسجل في المستندات
 * بيثبت إن البصمة دي اتعرفت قبل كده.
 */
import assert from 'node:assert';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Module, { createRequire } from 'node:module';
import { loadDb, emptyData } from './lib/dbload';
import { localDateString } from './lib/localDay';

process.env.NODE_ENV = 'test';
const require = createRequire(import.meta.url);
const licenseMod = require('../../electron/license.cjs');
const { verifyMobileLicenseCode } = await import('../../src/lib/mobileLicense');

const docs = fs.mkdtempSync(path.join(os.tmpdir(), 'agri-docs-'));
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'agri-user-'));

// 1) أول تشغيل: بصمة ثابتة + ترحيل البصمة القديمة
const first = licenseMod.resolveDeviceIdentity(docs);
assert.ok(first.known, 'أول تشغيل: الجهاز معروف');
assert.strictEqual(first.id, licenseMod.stableFingerprint(docs), 'الهوية = البصمة الثابتة (مع معرّف التثبيت)');
assert.ok(first.candidates.includes(licenseMod.legacyFingerprint()), 'بصمة الترحيل موجودة لقبول أكواد العملاء الحاليين');
assert.ok(fs.existsSync(path.join(docs, licenseMod.HISTORY_FILE)), 'السجل مكتوب في المستندات');

// 2) تحديث البرنامج: نفس الهوية
const second = licenseMod.resolveDeviceIdentity(docs);
assert.strictEqual(second.id, first.id, 'نفس الهوية بعد التحديث');
assert.strictEqual(second.known, true);

// 3) البصمة مابتتأثرش بالذاكرة ولا باسم الجهاز — بس بالمعالج
const sameCpu = licenseMod.fingerprintFrom('win32', 'x64', 'Intel Core i5');
assert.strictEqual(licenseMod.fingerprintFrom('win32', 'x64', 'Intel Core i5'), sameCpu, 'نفس المعالج = نفس البصمة (ترقية ذاكرة أو اسم جهاز ماتغيّرش)');
assert.notStrictEqual(licenseMod.fingerprintFrom('win32', 'x64', 'AMD Ryzen 7'), sameCpu, 'معالج مختلف = بصمة مختلفة');

// 4) كود موقَّع لنفس الجهاز: مقبول؛ ولمعالج تاني: مرفوض
const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const der = publicKey.export({ type: 'spki', format: 'der' }) as Buffer;
const pubHex = der.subarray(der.length - 32).toString('hex');
const override = { publicKeyHex: pubHex };
const today = new Date();
const ymd = (d: Date) => localDateString(d).replace(/-/g, '');
const sign = (machine: string, type = 'PERM', expiry = 'PERM') => {
  const payload = ['PROD-002', machine, type, expiry, ymd(today), '0', ymd(today)].join('|');
  const sig = crypto.sign(null, Buffer.from(payload, 'utf8'), privateKey);
  return `AGRI2.${Buffer.from(payload, 'utf8').toString('base64url')}.${sig.toString('base64url')}`;
};
const code = sign(first.id);
assert.strictEqual((await verifyMobileLicenseCode(code, first.id, override)).valid, true, 'كود الجهاز نفسه مقبول');

// 5) نسخ الملفات لجهاز تاني (معالج مختلف): البصمة مش في السجل → مرفوض
const otherDocs = fs.mkdtempSync(path.join(os.tmpdir(), 'agri-docs-other-'));
// (تشديد) الملفات اللي فعلاً بتسافر مع نسخة من المستندات بتتنسخ هنا زي ما هي —
// قبل كده الحارس كان بيكتب سجل بصمة مصطنع بدل ما ينسخ الملفات، فالخطوة كانت
// بتختبر الكتابة مش النسخ. دلوقتي: نسخ حقيقي للملفات الثلاثة، ثم تشغيل الكود
// على «جهاز» معالجه مختلف (بصمة عتاد مختلفة فعلاً، مش قيمة مكتوبة بالإيد).
for (const f of [licenseMod.HISTORY_FILE, licenseMod.DEVICE_ID_FILE, licenseMod.ACTIVATION_FILE]) {
  const src = path.join(docs, f);
  if (f && fs.existsSync(src)) fs.copyFileSync(src, path.join(otherDocs, f));
}
assert.ok(fs.existsSync(path.join(otherDocs, licenseMod.HISTORY_FILE)), 'سجل هوية الجهاز الأول اتنسخ فعلاً لجهاز تاني');
// «الجهاز التاني»: نفس الملفات المنسوخة، وبصمة عتاد مختلفة (AMD بدل معالج الجهاز ده)
const otherLicenseMod = (() => {
  const osStub = {
    ...os,
    cpus: () => [{ model: 'AMD Ryzen 7 5800X' }],
    hostname: () => 'OTHER-PC',
    totalmem: () => os.totalmem() + 8 * 1024 * 1024 * 1024
  };
  const origLoad = (Module as any)._load;
  (Module as any)._load = function (req: string) {
    if (req === 'os') return osStub;
    if (req === 'electron') return { app: { getPath: () => otherDocs } };
    return origLoad.apply(this, arguments as any);
  };
  try {
    const p = require.resolve('../../electron/license.cjs');
    delete require.cache[p];
    return require('../../electron/license.cjs');
  } finally {
    (Module as any)._load = origLoad;
  }
})();
assert.notStrictEqual(otherLicenseMod.stableFingerprint(otherDocs), licenseMod.stableFingerprint(docs), 'الجهاز التاني بصمته مختلفة فعلاً');
const copied = otherLicenseMod.resolveDeviceIdentity(otherDocs);
assert.strictEqual(copied.known, false, 'نسخ المستندات لجهاز تاني: البصمة مش في السجل');
const onOther = otherLicenseMod.verifyLicenseForDevice(code, otherDocs);
assert.strictEqual(onOther.valid, false, 'الكود مرفوض على الجهاز التاني');
assert.ok(onOther.message.includes('جهاز آخر'), 'برسالة جهاز آخر: ' + onOther.message);

// 6) كتابة قيمة عشوائية في ملف الهوية مابتخليش البرنامج يتبناها كهوية
const tampered = fs.mkdtempSync(path.join(os.tmpdir(), 'agri-docs-tamper-'));
fs.writeFileSync(path.join(tampered, licenseMod.HISTORY_FILE), JSON.stringify(['ANYTHING-I-WANT-123']), 'utf8');
const afterTamper = licenseMod.resolveDeviceIdentity(tampered);
assert.strictEqual(afterTamper.id, licenseMod.stableFingerprint(tampered), 'الهوية بصمة العتاد، مش محتوى الملف');
// القيمة الغريبة بتتفلتر، فالملف بيبدأ من جديد ببصمة العتاد الحقيقية —
// يعني المهاجم مابيقدرش يخترع هوية، بس بيعيد التسجيل لنفس الجهاز
assert.strictEqual(afterTamper.known, true, 'الملف العابث بيتعامل كأول تشغيل على البصمة الحقيقية');
const fakeCode = sign('ANYTHINGIWANT123');
assert.strictEqual((await verifyMobileLicenseCode(fakeCode, afterTamper.id, override)).valid, false, 'كود على القيمة المزروعة مرفوض');

// 7) إعادة التثبيت: قاعدة جديدة + نفس المستندات → الكود يرجع من السجل ويُقبل
const yearFuture = new Date(today); yearFuture.setDate(yearFuture.getDate() + 100);
const yearly = sign(first.id, 'YEAR', ymd(yearFuture));
licenseMod.writeActivationRecord(docs, { code: yearly, type: 'YEAR', machineId: first.id });
const db1 = loadDb({ userData, documents: docs });
db1.db.saveAllData(emptyData());
db1.db.closeDb();
const db2 = loadDb({ userData, documents: docs });
db2.db.initDatabase();
const loaded = db2.db.loadAllData();
assert.strictEqual(loaded.license.licenseCode, yearly, 'الكود رجع من سجل المستندات بعد إعادة التثبيت');
db2.db.closeDb();
assert.strictEqual(licenseMod.resolveDeviceIdentity(docs).id, first.id, 'ونفس الهوية');

// 8) كود منتهٍ: مرفوض برسالته
const past = new Date(today); past.setDate(past.getDate() - 5);
const expired = sign(first.id, 'YEAR', ymd(past));
const expRes = await verifyMobileLicenseCode(expired, first.id, override);
assert.strictEqual(expRes.valid, false, 'المنتهي مرفوض');
assert.ok(expRes.message.includes('انتهت صلاحية'), 'برسالة انتهاء: ' + expRes.message);
assert.ok(!expRes.message.includes('جهاز آخر'), 'ومش جهاز آخر');
// 9) ترحيل عميل قديم فعلي: ملف هوية قديم + كود موقَّع عليه
//    لازم يفتح مفعَّلاً ويفضل مفعَّلاً في التشغيل التاني والتالت
const oldDocs = fs.mkdtempSync(path.join(os.tmpdir(), 'agri-docs-old-'));
const OLD_ID = 'DEADBEEFDEADBEEFDEADBEEFDEADBEEF';
fs.writeFileSync(path.join(oldDocs, licenseMod.DEVICE_ID_FILE), OLD_ID, 'utf8');
const oldCode = sign(OLD_ID);
const testVerify = (c: string, machine: string) => {
  const payload = Buffer.from(c.split('.')[1], 'base64url').toString('utf8');
  const sig = Buffer.from(c.split('.')[2], 'base64url');
  const ok = crypto.verify(null, Buffer.from(payload, 'utf8'), publicKey, sig) && payload.split('|')[1] === machine;
  return { valid: ok, message: ok ? 'ok' : 'جهاز آخر' };
};
licenseMod.writeActivationRecord(oldDocs, { code: oldCode, type: 'PERM', machineId: OLD_ID });

for (let run = 1; run <= 3; run++) {
  const identity = licenseMod.resolveDeviceIdentity(oldDocs);
  assert.ok(identity.candidates.includes(OLD_ID), `تشغيل ${run}: معرّف العميل القديم لسه في القائمة`);
  assert.strictEqual(identity.known, true, `تشغيل ${run}: الجهاز معروف`);
  const res = licenseMod.verifyLicenseForDevice(oldCode, oldDocs, testVerify);
  assert.strictEqual(res.valid, true, `تشغيل ${run}: الكود القديم مقبول بعد التحديث — مش trial`);
}

// (رجوع الكود من سجل المستندات بعد إعادة التثبيت متقاس في الحالة 7 فوق بنفس الآلية)
console.log('PASS E71: الهوية ثابتة عبر التحديث وإعادة التثبيت، والعميل القديم بيفضل مفعَّلاً، والنسخ لجهاز تاني مرفوض');
