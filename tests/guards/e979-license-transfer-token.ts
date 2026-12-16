/** E979 (U-014): رمز نقل ترخيص موقّع بمفتاح Keystore الأصلي — تعطيل عند
 *  الإصدار، عدّاد داخل الحمولة الموقعة، استهلاك مرة واحدة، رجوع للأصلي.
 *  حد بلا خادم موثق في الوحدة: لا إبطال لجهاز لم يصدر رمزًا. */
import assert from 'node:assert';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { setupDom } from './lib/harness';

setupDom({});
const read = (p: string) => fs.readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const ks: any = await import('../../src/lib/keystoreBridge');

// جهاز أصلي بمفتاح EC حقيقي (محاكاة Keystore: الخاص ما بيطلعش، العام بيتصدّر)
let device = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
ks.keystoreIo.isAvailable = async () => ({ available: true, level: 'tee' });
ks.keystoreIo.sign = async (payload: string) =>
  crypto.sign('sha256', Buffer.from(payload), device.privateKey).toString('base64');
ks.keystoreIo.verify = async (payload: string, sig: string) => {
  try { return crypto.verify('sha256', Buffer.from(payload), device.publicKey, Buffer.from(sig, 'base64')); }
  catch { return false; }
};
ks.keystoreIo.publicKey = async () =>
  device.publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
ks.keystoreIo.appSignature = async () => 'cert-A';

const lic: any = await import('../../src/lib/mobileLicense');
const tr: any = await import('../../src/lib/licenseTransfer');
const docFiles = new Map<string, string>();
lic.transferLedgerIo.readFile = async () => docFiles.get('agri-plus-license-transfers.json') ?? null;
lic.transferLedgerIo.writeFile = async (d: string) => { docFiles.set('agri-plus-license-transfers.json', d); };
tr.licenseTransferIo.readFile = async (name: string) => docFiles.get(name) ?? null;
tr.licenseTransferIo.writeFile = async (name: string, d: string) => { docFiles.set(name, d); };
const ls: any = (globalThis as any).localStorage;
const CODE = 'AGRI2.fake-payload.fake-signature';

assert.strictEqual((await tr.issueLicenseTransferToken({ code: '', fromMachineId: 'HW-A' })).ok, false,
  'بلا كود مفعَّل مفيش رمز');
const issued = await tr.issueLicenseTransferToken({ code: CODE, fromMachineId: 'HW-A' });
assert.strictEqual(issued.ok, true, issued.message);
assert.ok(issued.token.startsWith('AGRIT1.'), 'صيغة الرمز');
assert.strictEqual(issued.payload.transferCount, 1, 'عدّاد النقلات داخل الحمولة الموقعة');
assert.ok(!issued.token.includes(CODE), 'الرمز ما بيحملش كود التفعيل نفسه');
assert.strictEqual(await lic.licenseTransfersUsed(CODE), 1, 'النقلة اتسجلت في عدّاد الأصلي عند الإصدار');
assert.ok(await tr.isTransferredOut(CODE), 'شاهد تعطيل قائم على الأصلي من لحظة الإصدار');
assert.ok((docFiles.get(tr.TRANSFERRED_OUT_FILE) || '').includes('"sig"'), 'شاهد التعطيل مختوم في Documents');

// مسح بيانات التطبيق ما بيلغيش التعطيل (Documents مختوم بيعيش)
ls.clear();
assert.ok(await tr.isTransferredOut(CODE), 'التعطيل بيعيش بعد مسح بيانات التطبيق');
// تعديل شاهد التعطيل بمدير ملفات بيكسر الختم فما بيتحسبش ملغيًا من المرآة؟
// المرآة اتمسحت، والملف المعدَّل مرفوض — الحد الموثق: حذف الملف نفسه بلا خادم
const tampered = JSON.parse(docFiles.get(tr.TRANSFERRED_OUT_FILE)!);
tampered.state.cleared = true;
docFiles.set(tr.TRANSFERRED_OUT_FILE, JSON.stringify(tampered));
assert.strictEqual(await tr.readTransferredOut(), null, 'شاهد معدَّل ختمه بايظ ما بيتحسبش حقيقة');
// استرجاع الشاهد السليم من نسخة (محاكاة إعادة كتابة سليمة عبر إصدار تاني ممنوع بالعدّاد؟ لا — نرجّع الملف الأصلي)
const issued2 = await tr.issueLicenseTransferToken({ code: CODE, fromMachineId: 'HW-A' });
assert.strictEqual(issued2.ok, true, 'إصدار تاني بيحسب نقلة تانية');
assert.strictEqual(issued2.payload.transferCount, 2, 'العدّاد بيتصاعد في كل رمز');

// جهاز جديد: مفتاح Keystore مختلف، بيانات نظيفة، نفس Documents؟ لا — جهاز جديد بلا ملفات
device = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
ls.clear();
docFiles.clear();
const wrongCode = await tr.redeemLicenseTransferToken({ token: issued2.token, code: 'AGRI2.other.x' });
assert.strictEqual(wrongCode.ok, false, 'رمز لكود تاني مرفوض');
const tamperedToken = issued2.token.replace(/\.([^.]+)\./, (_m: string, p1: string) => {
  const payload = JSON.parse(Buffer.from(p1, 'base64url').toString());
  payload.transferCount = 1; // تنزيل العدّاد في الحمولة
  return '.' + Buffer.from(JSON.stringify(payload)).toString('base64url') + '.';
});
assert.strictEqual((await tr.redeemLicenseTransferToken({ token: tamperedToken, code: CODE })).ok, false,
  'حمولة معدَّلة (عدّاد منزّل) توقيعها بايظ ومرفوضة');
const redeemed = await tr.redeemLicenseTransferToken({ token: issued2.token, code: CODE });
assert.strictEqual(redeemed.ok, true, redeemed.message);
assert.strictEqual(redeemed.returnedToOriginal, false);
// تبنّي التفعيل بيسجل النقلة: العدّاد الكلي = عدّاد الرمز بلا مضاعفة
await lic.recordLicenseTransfer(CODE);
assert.strictEqual(await lic.licenseTransfersUsed(CODE), 2, 'سلسلة العدّاد كملت على الجديد بلا عدّ مزدوج');
assert.strictEqual((await tr.redeemLicenseTransferToken({ token: issued2.token, code: CODE })).ok, false,
  'إعادة استعمال نفس الرمز على نفس الجهاز مرفوضة');
assert.ok((docFiles.get(tr.USED_TOKENS_FILE) || '').includes('"sig"'), 'سجل المستعمل مختوم في Documents');
ls.clear();
assert.strictEqual((await tr.redeemLicenseTransferToken({ token: issued2.token, code: CODE })).ok, false,
  'الاستهلاك بيعيش بعد مسح بيانات التطبيق');

// انتهاء وحد عدّاد
const expired = await tr.redeemLicenseTransferToken({ token: issued.token, code: CODE, now: Date.now() + 31 * 24 * 3600 * 1000 });
assert.strictEqual(expired.ok, false, 'رمز منتهي (٣٠ يوم) مرفوض');

// رجوع للأصلي بنفس الرمز يلغي الشاهد ويستهلك الرمز
device = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
ls.clear(); docFiles.clear();
const back = await tr.issueLicenseTransferToken({ code: CODE, fromMachineId: 'HW-A' });
assert.strictEqual(back.ok, true);
assert.ok(await tr.isTransferredOut(CODE), 'معطّل قبل الرجوع');
const returned = await tr.redeemLicenseTransferToken({ token: back.token, code: CODE });
assert.strictEqual(returned.ok, true, returned.message);
assert.strictEqual(returned.returnedToOriginal, true, 'رجوع للأصلي اتعرف');
assert.strictEqual(await tr.isTransferredOut(CODE), null, 'الشاهد اتلغى بالرجوع');
assert.strictEqual((await tr.redeemLicenseTransferToken({ token: back.token, code: CODE })).ok, false,
  'رمز الرجوع مستهلك برضه — مرة واحدة');

// حد النقلات: عدّاد ممتلئ ما بيصدرش
ls.clear(); docFiles.clear();
for (let i = 0; i < lic.MAX_LICENSE_TRANSFERS; i++) await lic.recordLicenseTransfer(CODE);
assert.strictEqual((await tr.issueLicenseTransferToken({ code: CODE, fromMachineId: 'HW-A' })).ok, false,
  'بلوغ الحد بيمنع إصدار رمز جديد');

// وصلات الواجهة/المتجر والأصلي
const ctx = read('src/store/AppContext.tsx');
assert.ok(ctx.includes('isTransferredOut(code)'), 'إعادة إدخال الكود يدويًا على الأصلي المنقول محجوبة');
assert.ok(ctx.includes('issueLicenseTransferToken') && ctx.includes('redeemLicenseTransferToken'), 'المتجر موصول بالإصدار والاستعمال');
const settings = read('src/pages/Settings.tsx');
assert.ok(settings.includes('license-transfer-issue') && settings.includes('license-transfer-redeem'), 'واجهة النقل في الإعدادات');
const java = read('android/app/src/main/java/com/agriplus/app/DeviceKeystorePlugin.java');
assert.ok(java.includes('public void publicKey'), 'البلجن الأصلي بيصدّر العام بس');
assert.ok(!/getEncoded\(\).*Private|PrivateKey.*getEncoded/.test(java), 'المفتاح الخاص ما بيتصدّرش');

console.log('PASS E979: رمز نقل موقّع Keystore يعطّل الأصلي عند الإصدار + عدّاد موقع + استهلاك مرة واحدة يعيش بعد المسح + رجوع للأصلي + حد صادق بلا خادم موثق');
