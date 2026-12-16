/**
 * E116: الفخ اللي لقاه عبدالعظيم — حقن المفتاح المعتمد نفسه كان بيقلب المنتج.
 *
 * الحالة اللي كانت بتوقعنا: حد بيظبَّط AGRI_PUBLIC_KEY_HEX على **نفس** المفتاح
 * المعتمد المضمَّن في الشجرة، ومعرّف المنتج مش متظبَّط. الحقن كان بيشيل زوج
 * (PROD-002 + المفتاح المعتمد) ويحط مكانه (PROD-006 + نفس المفتاح). المفتاح هو
 * هو، فكل فحص مفتاح في البناء كان بيعدّي، والبناء يبان سليم — ويقبل صفر كود
 * حقيقي، لأن أداة البائع بتوقّع PROD-002.
 *
 * الحارس ده بيحقن المتغيّر فعلاً (مش بيقرا الكود ويقول «لو»)، وبعدين بيقيس:
 *   1) الحقن اتجاهل بالكامل، والقايمة المقبولة = الشجرة بالحرف.
 *   2) الزوج المقبول لسه PROD-002 بالمفتاح المعتمد، ومفيش أي زوج PROD-006.
 *   3) مسار التفعيل الحقيقي: كود PROD-002 موقَّع بمفتاح تاني **بيترفض** —
 *      يعني الحقن ماوسّعش القايمة.
 *   4) وقاعدة القبول نفسها مقيسة على نفس المسار: نفس الكود بيتقبل لما الزوج
 *      المقبول يتحط مكانه زوجاً بنفس الشكل. يعني القرار بيتّخذ من الزوج المقبول
 *      بالظبط — والزوج ده هو (PROD-002 + المفتاح المعتمد).
 *
 * المفتاح الخاص المعتمد مش على الجهاز ده (عند البائع)، فمفيش كود حقيقي موقَّع
 * بيه بيتولّد هنا. لو الجهاز عنده كود حقيقي، مرّره في AGRI_APPROVED_CODE مع
 * معرّف الجهاز في AGRI_APPROVED_MACHINE_ID — والحارس هيتحقق منه على نفس
 * المسار ويزوّد النتيجة في السطر الأخير.
 */
import assert from 'node:assert';
import crypto from 'node:crypto';

const APPROVED_KEY = 'e53fa712bc399238772fb0166a0e40d667d13e188f54265aba4a691a097fcb3b';

process.env.NODE_ENV = 'test';
// نفس الفخ بالحرف: المفتاح المعتمد محقون، ومعرّف المنتج مش موجود
process.env.VITE_AGRI_PUBLIC_KEY_HEX = APPROVED_KEY;
delete process.env.VITE_AGRI_PRODUCT_ID;

const keys = await import('../../src/lib/licenseKeys');
const lic = await import('../../src/lib/mobileLicense');

// ── 1) الحقن اتجاهل بالكامل ──
assert.strictEqual(keys.KEY_SOURCE, 'tree',
  'المفتاح المحقون = المفتاح المضمَّن، فالمصدر لازم يفضل «الشجرة» مش «محقون»');
assert.strictEqual(keys.INJECTED_KEY, null, 'مفيش مفتاح محقون لما المفتاح هو نفسه المضمَّن');
assert.strictEqual(keys.INJECTED_PRODUCT_ID, null, 'ومفيش معرّف منتج محقون كذلك');
assert.strictEqual(keys.INJECTION.reason, 'same-as-tree', 'السبب المسجّل: نفس المفتاح المضمَّن');

// ── 2) الزوج المقبول: PROD-002 بالمفتاح المعتمد، ومفيش PROD-006 ──
assert.deepStrictEqual(lic.ACCEPTED_PRODUCTS, lic.TREE_PRODUCTS,
  'القايمة المقبولة لازم تكون الشجرة بالحرف — الحقن مايغيّرش حاجة');
assert.strictEqual(lic.ACCEPTED_PRODUCTS.length, 1, 'زوج واحد بس مقبول على الهاتف');
const pair = lic.ACCEPTED_PRODUCTS[0];
assert.strictEqual(pair.productId, 'PROD-002', 'الزوج المقبول لسه PROD-002 (مش بيرجع لـPROD-006)');
assert.strictEqual(pair.publicKeyHex.toLowerCase(), APPROVED_KEY, 'وبنفس المفتاح المعتمد');
assert.ok(!lic.ACCEPTED_PRODUCTS.some(p => p.productId === 'PROD-006'),
  'مفيش أي زوج PROD-006 في القايمة المقبولة — ده كان الفخ بالظبط');

// ── مسار التفعيل الحقيقي ──
const machine = 'DEADBEEFDEADBEEFDEADBEEFDEADBEEF';
const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
const future = new Date(Date.now() + 200 * 86400000).toISOString().slice(0, 10).replace(/-/g, '');
const sign = (privateKey: crypto.KeyObject, fields: string[]) => {
  const payload = fields.join('|');
  const sig = crypto.sign(null, Buffer.from(payload, 'utf8'), privateKey);
  return `AGRI2.${Buffer.from(payload, 'utf8').toString('base64url')}.${sig.toString('base64url')}`;
};
const kp = crypto.generateKeyPairSync('ed25519');
const standInPub = (kp.publicKey.export({ type: 'spki', format: 'der' }) as Buffer).subarray(-32).toString('hex');
const standInCode = sign(kp.privateKey, ['PROD-002', machine, 'PERM', 'PERM', today, '0', today]);

// ── 3) الحقن ماوسّعش القايمة: كود PROD-002 بمفتاح تاني مرفوض على المسار الحقيقي ──
const rejected = await lic.verifyMobileLicenseCode(standInCode, machine);
assert.strictEqual(rejected.valid, false,
  'كود PROD-002 موقَّع بمفتاح غير المعتمد مرفوض: ' + rejected.message);
const rejectedAdopt = await lic.verifyMobileLicenseCode(standInCode, machine, { adoptMachineId: true });
assert.strictEqual(rejectedAdopt.valid, false,
  'ومرفوض كذلك مع التبنّي على جهاز جديد: ' + rejectedAdopt.message);

// ── 4) قاعدة القبول مقيسة: نفس الكود بيتقبل لما الزوج المقبول يبقى هو مفتاحه ──
// (ده مش استثناء في الحارس: بيقيس إن القرار بيتّخذ من الزوج المقبول بالظبط،
//  فالزوج اللي في القايمة هو اللي بيحدد أي كود يشتغل — وهو PROD-002 + المعتمد.)
const acceptedWithSameShape = await lic.verifyMobileLicenseCode(standInCode, machine, {
  products: [{ productId: pair.productId, publicKeyHex: standInPub, label: 'اختبار' }]
});
assert.strictEqual(acceptedWithSameShape.valid, true,
  'نفس الكود بيتقبل لما الزوج المقبول يبقى هو مفتاحه — يعني القرار من الزوج، مش من أي حاجة تانية: '
  + acceptedWithSameShape.message);

// ── 5) لو فيه كود حقيقي موقَّع بالمفتاح المعتمد على الجهاز، يتقاس هنا ──
let realCode = 'مش مقاس (المفتاح الخاص المعتمد مش على الجهاز)';
const real = process.env.AGRI_APPROVED_CODE;
const realMachine = process.env.AGRI_APPROVED_MACHINE_ID;
if (real && realMachine) {
  const r = await lic.verifyMobileLicenseCode(real, realMachine);
  assert.strictEqual(r.valid, true, 'كود حقيقي موقَّع بالمفتاح المعتمد بيتفعّل: ' + r.message);
  realCode = 'مقاس: كود حقيقي موقَّع بالمفتاح المعتمد اشتغل على المسار الحقيقي';
}

console.log('PASS E116: حقن المفتاح المعتمد نفسه اتجاهل — الزوج المقبول فضل PROD-002 بالمفتاح المعتمد، '
  + 'وكود PROD-002 بمفتاح تاني مرفوض؛ كود المفتاح المعتمد الحقيقي: ' + realCode);
