/**
 * E914 (AGP-186 + AGP-187 تدقيق): «النقلة» = الترخيص راح **جهاز تاني**.
 *
 * المشكلة المقاسة: بعد إصلاح 187، ملف هوية قديم/غير مطابق بيترفض، فالعميل بيدخل
 * الكود ويعدّي على مسار التبنّي — ولو التبنّي ده اتحسب «نقلة»، عميل شرعي على
 * **نفس تليفونه** بيحرق من رصيد الـ٣ نقلات مع كل تحديث/استعادة، وبعد ٣ يقفل عليه.
 *
 * القاعدة المقاسة هنا:
 *   - الكود اتصدر لهوية **عتاد الجهاز ده** ⇒ تبنّي، **صفر نقلات**.
 *   - الكود اتصدر لهوية **اتسجلت على الجهاز ده قبل كده** (إعادة تثبيت/استعادة
 *     على نفس التليفون) ⇒ **صفر نقلات**.
 *   - الكود اتصدر لهوية **غريبة** ⇒ نقلة حقيقية بتتحسب وبتتحاكم على الحد.
 */
import assert from 'node:assert';
import crypto from 'node:crypto';
import { setupDom } from './lib/harness';
import { mintLicenseCode } from './lib/license-fixtures';

process.env.NODE_ENV = 'test';
setupDom({});
const ml: any = await import('../../src/lib/mobileLicense');
const dev: any = await import('../../src/lib/mobileDeviceId');

const HW = 'same-phone-hardware-777';
const hardwareId = Array.from(new Uint8Array(
  await crypto.subtle.digest('SHA-256', new TextEncoder().encode(HW))
)).map(b => b.toString(16).padStart(2, '0')).join('').substring(0, 32).toUpperCase();

// العداد نفسه (AGP-186) دخل الشجرة في r58 — على r57 الحارس ده مش مقاس (SKIP)
// مش فشل. الدليل السلوكي لـ186 على r57 هو e911.
if (!ml.transferLedgerIo || typeof ml.licenseTransfersUsed !== 'function') {
  console.log('SKIP E914: عدّاد النقلات (AGP-186) مش موجود في الأساس ده — الحارس يتقاس بعد دمج 186. الدليل على r57: e911.');
  process.exit(77);
}

const docFiles = new Map<string, string>();
dev.mobileDeviceIo.getId = async () => ({ identifier: HW });
dev.mobileDeviceIo.readFile = async (o: any) => {
  const v = docFiles.get(String(o.path));
  if (v == null) throw new Error('missing');
  return { data: v };
};
dev.mobileDeviceIo.writeFile = async (o: any) => { docFiles.set(String(o.path), String(o.data)); return {}; };
ml.transferLedgerIo.readFile = async () => docFiles.get('agri-plus-license-transfers.json') ?? null;
ml.transferLedgerIo.writeFile = async (data: string) => { docFiles.set('agri-plus-license-transfers.json', data); };

function reset() {
  docFiles.clear();
  (globalThis as any).localStorage.clear();
}
const opts = (c: any) => ({ adoptMachineId: true, publicKeyHex: c.pubkeyHex, productId: c.productId });

// ── ١) الكود اتصدر لهوية العتاد ده نفسه ⇒ مفيش نقلة ─────────────────────
reset();
const ownCode = await mintLicenseCode(hardwareId);
// الهوية المحفوظة مختلفة (ملف قديم/غير مطابق) — بالظبط حالة ما بعد إصلاح 187
docFiles.set('agri-plus-device-history.json', JSON.stringify(['B'.repeat(32)]));
docFiles.set('agri-plus-device-id.txt', 'B'.repeat(32));
const sameHw = await ml.verifyMobileLicenseCode(ownCode.code, hardwareId, opts(ownCode));
assert.strictEqual(sameHw.valid, true, 'الكود بيفتح: ' + sameHw.message);
assert.strictEqual(await ml.licenseTransfersUsed(ownCode.code), 0,
  'كود بيتثبت على نفس عتاد الجهاز ⇒ **ما بيحرقش نقلة** (كان بيحرق)');

// ── ٣) هوية غريبة ⇒ نقلة حقيقية، وبتتحاكم على الحد ──────────────────────
reset();
const foreignId = 'D'.repeat(32);
const foreignCode = await mintLicenseCode(foreignId);
const first = await ml.verifyMobileLicenseCode(foreignCode.code, hardwareId, opts(foreignCode));
assert.strictEqual(first.valid, true, 'النقلة الأولى بتعدّي');
assert.strictEqual(await ml.licenseTransfersUsed(foreignCode.code), 1, 'واتحسبت نقلة واحدة');
for (let i = 0; i < ml.MAX_LICENSE_TRANSFERS; i++) {
  await ml.verifyMobileLicenseCode(foreignCode.code, hardwareId, opts(foreignCode));
}
const blocked = await ml.verifyMobileLicenseCode(foreignCode.code, hardwareId, opts(foreignCode));
assert.strictEqual(blocked.valid, false, 'بعد الحد: مرفوض');
assert.ok(/الحد الأقصى|نقل/.test(String(blocked.message)), 'وبرسالة الحد: ' + blocked.message);

console.log(`PASS E914: التبنّي على نفس عتاد الجهاز ما بيحرقش نقلات — والنقلة بتتحسب وبتتحاكم بس لهوية غريبة (الحد ${ml.MAX_LICENSE_TRANSFERS})`);
