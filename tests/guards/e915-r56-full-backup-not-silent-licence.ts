/**
 * E915 (AGP-187، تدقيق v4): النسخة الاحتياطية الكاملة على جهاز تاني مش ترخيص.
 *
 * الثغرة المقاسة على v2/v3: نسخ مجلد Documents كله (هوية موقّعة + سجل موقّع +
 * مفتاح الجهاز) مع بيانات التطبيق على تليفون تاني ⇒ الهوية المحفوظة بتتبنّى،
 * والترخيص الدائم بيفتح **بصمت، بلا كود، وبلا نقلة (0 نقلات)** على أي عدد أجهزة.
 *
 * القاعدة (v4): الفتح الصامت للكود الموقّع لازم يكون لهوية **العتاد** نفسه.
 * أي هوية تانية (حتى لو موقّعة ومتبنّية من ملفات سليمة) ⇒ مسار التبنّي الصريح:
 * الكود يتدخل، وتتحسب نقلة، والحد 3.
 *
 * على r59/r57/r56: الكود بيفتح بصمت على الجهاز الجديد ⇒ الحارس أحمر.
 */
import assert from 'node:assert';
import { setupDom } from './lib/harness';
import { mintLicenseCode } from './lib/license-fixtures';

process.env.NODE_ENV = 'test';
setupDom({});
const W = () => (globalThis as any);
const dev: any = await import('../../src/lib/mobileDeviceId');
const ml: any = await import('../../src/lib/mobileLicense');

const docFiles = new Map<string, string>();
dev.mobileDeviceIo.readFile = async (o: any) => {
  const v = docFiles.get(String(o.path));
  if (v == null) throw new Error('مش موجود');
  return { data: v };
};
dev.mobileDeviceIo.writeFile = async (o: any) => { docFiles.set(String(o.path), String(o.data)); return {}; };
// عدّاد النقلات (AGP-186) مش موجود على r57/r59 — الحارس بيفشل سلوكيًا هناك،
// مش بيتحطم على دالة ناقصة.
if (ml.transferLedgerIo) {
  ml.transferLedgerIo.readFile = async () => docFiles.get('agri-plus-license-transfers.json') ?? null;
  ml.transferLedgerIo.writeFile = async (d: string) => { docFiles.set('agri-plus-license-transfers.json', d); };
}

// ── الجهاز الأصلي: هوية + سجل موقّعين، وكود دائم لهويته ────────────────────
docFiles.clear();
W().localStorage.clear();
dev.mobileDeviceIo.getId = async () => ({ identifier: 'original-phone' });
const originalId = await dev.getMobileDeviceId();
const code = await mintLicenseCode(originalId);
const silentOnOriginal = await ml.verifyMobileLicenseCode(code.code, originalId, {
  publicKeyHex: code.pubkeyHex, productId: code.productId
});
assert.strictEqual(silentOnOriginal.valid, true, 'الكود بيفتح على جهازه: ' + silentOnOriginal.message);

// «نسخة احتياطية كاملة»: مجلد Documents كله + بيانات التطبيق، على تليفون تاني
const backup = new Map(docFiles);
const appData = {
  license: { activated: true, machineId: originalId, licenseCode: code.code, type: 'permanent' }
};

docFiles.clear();
for (const [k, v] of backup) docFiles.set(k, v);   // نفس ملفات المستندات
W().localStorage.clear();
W().localStorage.setItem('agri-plus-data', JSON.stringify(appData));
dev.mobileDeviceIo.getId = async () => ({ identifier: 'stolen-phone-999' });

// ١) الهوية: ممكن تتبنّى من ملف موقّع (مسار الإنقاذ) — ده مش المشكلة
const copiedId = await dev.getMobileDeviceId();
// ٢) المشكلة: الترخيص لازم **ما يفتحش بصمت**
const silentOnCopy = await ml.verifyMobileLicenseCode(code.code, copiedId, {
  publicKeyHex: code.pubkeyHex, productId: code.productId
});
assert.strictEqual(silentOnCopy.valid, false,
  'نسخة احتياطية كاملة على جهاز تاني ما بتفتحش الترخيص بصمت — طلع: ' + silentOnCopy.message);
assert.strictEqual(await ml.licenseTransfersUsed(code.code), 0,
  'ومفيش نقلة اتحرقت من غير ما المستخدم يدخل الكود');

// ٣) ومسار التبنّي الصريح شغال: الكود يتدخل ⇒ يفتح، وتتحسب نقلة واحدة
const adopted = await ml.verifyMobileLicenseCode(code.code, copiedId, {
  adoptMachineId: true, publicKeyHex: code.pubkeyHex, productId: code.productId
});
assert.strictEqual(adopted.valid, true, 'التبنّي بكود حقيقي بيفتح: ' + adopted.message);
assert.strictEqual(await ml.licenseTransfersUsed(code.code), 1, 'واتحسبت نقلة واحدة');

// ٤) والحد بيمسك: بعد 3 نقلات على أجهزة مختلفة، الرابع مرفوض
for (let i = 0; i < ml.MAX_LICENSE_TRANSFERS; i++) {
  await ml.verifyMobileLicenseCode(code.code, copiedId, {
    adoptMachineId: true, publicKeyHex: code.pubkeyHex, productId: code.productId
  });
}
const blocked = await ml.verifyMobileLicenseCode(code.code, copiedId, {
  adoptMachineId: true, publicKeyHex: code.pubkeyHex, productId: code.productId
});
assert.strictEqual(blocked.valid, false, 'بعد الحد: مرفوض');

// ٥) العميل اللي دفع: تبنّى كوده على تليفونه (بكود حقيقي) ⇒ بعدها بيفتح بصمت
//    على نفس التليفون. الحارس ده بيحمي الخط الأحمر: ما نقفلش على عميل دافع.
docFiles.clear();
W().localStorage.clear();
dev.mobileDeviceIo.getId = async () => ({ identifier: 'customer-own-phone' });
const customerOldId = 'A'.repeat(32);           // هويته القديمة اللي الكود اتصدر لها
const customerCode = await mintLicenseCode(customerOldId);
await dev.adoptMobileDeviceId(customerOldId);   // التبنّي بكود حقيقي على العتاد ده
const customerSilent = await ml.verifyMobileLicenseCode(customerCode.code, customerOldId, {
  publicKeyHex: customerCode.pubkeyHex, productId: customerCode.productId
});
assert.strictEqual(customerSilent.valid, true,
  'عميل تبنّى كوده على تليفونه لازم يفضل شغال بصمت (ما يتقفلش عليه): ' + customerSilent.message);

// ٦) علامة تبنّي **مزوّرة**: المهاجم عنده المجلد (ومفتاحه) ويعيد كتابة العلامة
//    بـhwid بتاعه. مفتاح العلامة هو هوية العتاد، مش مفتاح الملفات — فالتزوير
//    بمفتاح الملفات المنسوخ ما بيتقبلش.
docFiles.clear();
W().localStorage.clear();
dev.mobileDeviceIo.getId = async () => ({ identifier: 'victim-phone-1' });
const victimId = await dev.getMobileDeviceId();
const victimCode = await mintLicenseCode(victimId);
const stolen = new Map(docFiles);                  // مجلد Documents بالكامل

// الحرامي: نفس الملفات على عتاده هو
docFiles.clear();
for (const [k, v] of stolen) docFiles.set(k, v);
W().localStorage.clear();
dev.mobileDeviceIo.getId = async () => ({ identifier: 'thief-phone-777' });
const thiefId = await dev.getHardwareDerivedId();  // هوية عتاده المشتقة
const storedOnThief = await dev.getMobileDeviceId(); // الهوية المحفوظة (هوية الضحية)
// التزوير: العلامة بتقول إن هوية الضحية اتتبنّت على عتاده هو، والـmac بمفتاح الملفات
const fileKey = JSON.parse(docFiles.get('agri-plus-device-key.json') || '{"k":""}').k || '';
const forgedEntries = [{ id: victimId, hwid: thiefId }];
const enc = new TextEncoder();
const ck = await W().crypto.subtle.importKey('raw', enc.encode('adopt:' + fileKey), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
const sigBuf = await W().crypto.subtle.sign('HMAC', ck, enc.encode(forgedEntries.map((e: any) => e.id + ':' + e.hwid).join('|')));
const forgedMac = Array.from(new Uint8Array(sigBuf)).map((b: number) => b.toString(16).padStart(2, '0')).join('');
docFiles.set('agri-plus-device-adoption.json', JSON.stringify({ v: 1, entries: forgedEntries, mac: forgedMac }));
const forgedOpen = await ml.verifyMobileLicenseCode(victimCode.code, storedOnThief, {
  publicKeyHex: victimCode.pubkeyHex, productId: victimCode.productId
});
assert.strictEqual(forgedOpen.valid, false,
  'علامة تبنّي مزوّرة بمفتاح الملفات ما بتفتحش الترخيص: ' + forgedOpen.message);

console.log('PASS E915: نسخة احتياطية كاملة على جهاز تاني ما بتفتحش الترخيص بصمت · والتبنّي بكود بيتحسب نقلة والحد 3 بيمسك');
