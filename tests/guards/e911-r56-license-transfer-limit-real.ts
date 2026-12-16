/**
 * E911 (AGP-186): نقل الترخيص — حد فعلي، مش حد على الورق.
 *
 * الحد المقاس هنا: **ضد النسخ العادي وبعد مسح بيانات التطبيق/الاستعادة**.
 * اللي بيكسره تماماً حذف ملف المستندات أو الكود اللي بيتصدر من المولّد بلا ربط
 * بجهاز — وده قرار مالك (بيلمس المولّد)، مش كود التطبيق.
 *
 * العيب المقاس على r56/r57: `MAX_LICENSE_TRANSFERS = 3` موجودة، لكن العدد اللي
 * بيتحاكم عليه بييجي من برّه (`data.auditLogs` في AppContext:3705) — يعني مسح
 * بيانات التطبيق أو استعادة نسخة أقدم بيرجّع العداد لصفر، والكود يفضل شغّال على
 * أي عدد أجهزة. الحارس ده بيمشي على المسار الحقيقي اللي الشاشة بتستدعيه
 * (`verifyMobileLicenseCode` مع `adoptMachineId`) ويعدّ النقلات بنفسه.
 *
 * التوقيع بكود حقيقي: مفتاح Ed25519 بيتولّد في الحارس، والكود بيتوقّع فعلاً،
 * فكل قبول/رفض سببه منطق النقل مش التوقيع.
 */
import assert from 'node:assert';
import crypto from 'node:crypto';
import * as ed from '@noble/ed25519';
import { setupDom } from './lib/harness';

// مفتاح اختبار مسموح فقط في NODE_ENV=test (نفس بوابة e75/e81) — لازم قبل الاستيراد
process.env.NODE_ENV = 'test';

setupDom({});
const ml: any = await import('../../src/lib/mobileLicense');
const devMod: any = await import('../../src/lib/mobileDeviceId');

// جهاز عنده هوية محفوظة: سجل الهوية في **المستندات** (بيعيش بعد مسح بيانات
// التطبيق) — نفس المكان اللي العداد بيتخزن فيه. بنحاكيه في الذاكرة.
const docFiles = new Map<string, string>();
docFiles.set('agri-plus-device-history.json', JSON.stringify(['A'.repeat(32)]));
devMod.mobileDeviceIo.getId = async () => ({ identifier: 'device-b-identifier' });
devMod.mobileDeviceIo.readFile = async (o: any) => {
  const v = docFiles.get(String(o.path));
  if (v == null) throw new Error('missing file');
  return { data: v };
};
devMod.mobileDeviceIo.writeFile = async (o: any) => { docFiles.set(String(o.path), String(o.data)); };

// مرآة العداد على «القرص» (ملف المستندات) — من أول محاولة، مش بعدها
if (ml.transferLedgerIo) {
  ml.transferLedgerIo.readFile = async () => docFiles.get('agri-plus-license-transfers.json') ?? null;
  ml.transferLedgerIo.writeFile = async (data: string) => { docFiles.set('agri-plus-license-transfers.json', data); };
}

const PRODUCT = ml.PRODUCT_ID;
const PREFIX = ml.CODE_PREFIX;
const MAX = ml.MAX_LICENSE_TRANSFERS;

const priv = crypto.randomBytes(32);
const pub = await ed.getPublicKeyAsync(priv);
const pubkeyHex = Buffer.from(pub).toString('hex');

const b64url = (buf: Uint8Array) => Buffer.from(buf).toString('base64')
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** كود AGRI2 حقيقي موقّع لمفتاح الاختبار */
async function mintCode(machineId: string, type = 'PERM') {
  const payload = [PRODUCT, machineId, type, '', '20261201', '0', '20261201'].join('|');
  const sig = await ed.signAsync(new TextEncoder().encode(payload), priv);
  return `${PREFIX}.${b64url(new TextEncoder().encode(payload))}.${b64url(sig)}`;
}

const CODE_DEVICE = 'DEVICE-A-1111';
const THIS_DEVICE = 'DEVICE-B-2222';
const code = await mintCode(CODE_DEVICE);

const opts = { adoptMachineId: true, publicKeyHex: pubkeyHex, productId: PRODUCT };

// ── ٠) الأساس: الكود الموقّع بيتقبل مرة على جهاز تاني (تبنّي هوية) ────────
const first = await ml.verifyMobileLicenseCode(code, THIS_DEVICE, opts);
assert.strictEqual(first.valid, true, 'أول نقل لازم يعدّي — رُفض بـ: ' + first.message);
assert.strictEqual(first.adoptedMachineId, CODE_DEVICE, 'وبيتبنّى هوية الكود');

// ── ١) أربع نقلات مع «مسح بيانات» بين كل واحدة ─────────────────────────
// ده اللي بيحصل فعلاً: المستخدم بيمسح البيانات (أو بيرجّع نسخة قديمة) فعداد
// auditLogs بيرجع صفر، والكود بيفضل ينقل بلا حد.
const results: any[] = [];
// نصفّر العداد بعد محاولة الأساس عشان العدّ يبدأ من صفر
(globalThis as any).localStorage.removeItem('agri-plus-license-transfers');
docFiles.delete('agri-plus-license-transfers.json');
for (let i = 0; i < MAX + 1; i++) {
  // مسح بيانات التطبيق بين كل محاولة (العداد القديم كان عايش هنا)
  (globalThis as any).localStorage.removeItem('agri-plus-data');
  (globalThis as any).localStorage.removeItem('agri-plus-safety-latest');
  results.push(await ml.verifyMobileLicenseCode(code, THIS_DEVICE, opts));
}

const allowed = results.filter(r => r.valid).length;
assert.strictEqual(allowed, MAX,
  `عدد النقلات المسموح = ${MAX} — اتسمح بـ${allowed} (الحد على الورق مش فعلي)`);
const refused = results[results.length - 1];
assert.strictEqual(refused.valid, false, 'النقلة الزيادة لازم تترفض');
assert.ok(/الحد الأقصى|نقل/.test(String(refused.message)), 'والرسالة بتقول حد النقلات: ' + refused.message);

// ── ٢) العداد بيفضل بعد مسح التخزين المحلي (مرآة على القرص) ────────────
assert.ok(ml.transferLedgerIo, 'فيه مخزن مستقل لعداد النقلات (مش بيانات التطبيق)');
(globalThis as any).localStorage.clear();
const afterWipe = await ml.verifyMobileLicenseCode(code, THIS_DEVICE, opts);
assert.strictEqual(afterWipe.valid, false,
  'مسح كل التخزين المحلي مايرجّعش العداد لصفر — المرآة على القرص هي المرجع');
assert.ok(/الحد الأقصى|نقل/.test(String(afterWipe.message)), 'ونفس رسالة الحد: ' + afterWipe.message);

// ── ٣) وفتح ترخيص سليم على نفس الجهاز مايتحسبش نقلة ────────────────────
(globalThis as any).localStorage.clear();
docFiles.delete('agri-plus-license-transfers.json');
const sameDeviceCode = await mintCode(THIS_DEVICE);
const same = await ml.verifyMobileLicenseCode(sameDeviceCode, THIS_DEVICE, opts);
assert.strictEqual(same.valid, true, 'كود الجهاز نفسه بيفتح عادي');

console.log(`PASS E911: حد النقلات فعلي — ${MAX} نقلات بس، والعداد بيفضل بعد مسح بيانات التطبيق وبعد مسح التخزين المحلي (ملف المستندات هو المرجع)`);
