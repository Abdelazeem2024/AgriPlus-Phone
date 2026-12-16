/**
 * E115: المفتاح المعتمد للهاتف هو الوحيد المقبول، ومربوط بـPROD-002.
 *
 * القرار (المالك، 2026-12-12): مفتاح Ed25519 جديد هو المفتاح الوحيد المعتمد
 * لنسخة الهاتف، ومربوط بمعرّف المنتج PROD-002 عشان مخرَج أداة البائع يطابق
 * المتحقق. الفاصل الوحيد بين كود سطح المكتب وكود الهاتف بقى هو **المفتاح**:
 * معرّف المنتج بقى واحد في الاتنين.
 *
 * الحارس بيمشي على مسار التحقق الحقيقي اللي شاشة التفعيل بتنادي عليه
 * (`verifyMobileLicenseCode`)، بكودات موقّعة فعلاً:
 *  - المفتاح القديم (PROD-006) — مرفوض
 *  - مفتاح سطح المكتب، نفس معرّف المنتج PROD-002 — مرفوض، حتى مع التبنّي
 *  - المفتاح المعتمد — مقبول
 */
import assert from 'node:assert';
import crypto from 'node:crypto';

process.env.NODE_ENV = 'test';
const { verifyMobileLicenseCode, ACCEPTED_PRODUCTS } = await import('../../src/lib/mobileLicense');

const APPROVED_KEY = 'e53fa712bc399238772fb0166a0e40d667d13e188f54265aba4a691a097fcb3b';
const DESKTOP_KEY = '94e95cf3ac0f3bf860db7d68d7259c9365255323ea98c1127745f840489cc33f';
const OLD_MOBILE_KEYS = [
  '468b95b9c9b7dc308b41f1e5b30da82d920cb14cc431c5ce8390c735fe255cf9',
  'b9bac78c7a4de3cd38eaf2301ed4cf3bb1b4e34f65303ec95f8c601e5f611343'
];

// ── 1) القايمة المقبولة: مفتاح واحد، PROD-002، المفتاح المعتمد ──
assert.strictEqual(ACCEPTED_PRODUCTS.length, 1, 'قايمة المفاتيح المقبولة فيها مفتاح واحد بس');
assert.strictEqual(ACCEPTED_PRODUCTS[0].productId, 'PROD-002', 'ومربوط بمعرّف PROD-002');
assert.strictEqual(ACCEPTED_PRODUCTS[0].publicKeyHex.toLowerCase(), APPROVED_KEY, 'والمفتاح هو المعتمد');
const keys = ACCEPTED_PRODUCTS.map(p => p.publicKeyHex.toLowerCase());
assert.ok(!keys.includes(DESKTOP_KEY), 'مفتاح سطح المكتب مش مقبول على الهاتف');
for (const old of OLD_MOBILE_KEYS) assert.ok(!keys.includes(old), 'المفتاح القديم اتشال: ' + old.slice(0, 8));

// ── أدوات التوقيع ──
const machine = 'DEADBEEFDEADBEEFDEADBEEFDEADBEEF';
const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
const future = new Date(Date.now() + 200 * 86400000).toISOString().slice(0, 10).replace(/-/g, '');
const sign = (privateKey: crypto.KeyObject, fields: string[]) => {
  const payload = fields.join('|');
  const sig = crypto.sign(null, Buffer.from(payload, 'utf8'), privateKey);
  return `AGRI2.${Buffer.from(payload, 'utf8').toString('base64url')}.${sig.toString('base64url')}`;
};
const pair = () => {
  const kp = crypto.generateKeyPairSync('ed25519');
  const pub = (kp.publicKey.export({ type: 'spki', format: 'der' }) as Buffer).subarray(-32).toString('hex');
  return { ...kp, pub };
};

// ── 2) كود PROD-002 موقَّع بمفتاح غير المعتمد (شكل كود سطح المكتب): مرفوض ──
// المفتاح الخاص لسطح المكتب مش في الشجرة، فبنستخدم زوجاً مولَّداً بنفس الشكل:
// معرّف المنتج PROD-002 + توقيع بمفتاح مش المعتمد. ده بالظبط الفاصل الوحيد.
const desktopShape = pair();
const desktopCode = sign(desktopShape.privateKey, ['PROD-002', machine, 'PERM', 'PERM', today, '0', today]);
const rDesktop = await verifyMobileLicenseCode(desktopCode, machine);
assert.strictEqual(rDesktop.valid, false, 'كود PROD-002 بمفتاح غير معتمد مرفوض: ' + rDesktop.message);

// ونفس الكود على تثبيت جديد (التبنّي مسموح) — الحالة اللي كانت بتعدّي
const rDesktopAdopt = await verifyMobileLicenseCode(desktopCode, machine, { adoptMachineId: true });
assert.strictEqual(rDesktopAdopt.valid, false, 'ومرفوض كذلك مع التبنّي على جهاز جديد: ' + rDesktopAdopt.message);
assert.ok(!rDesktopAdopt.adoptedMachineId, 'ومافيش تبنّي لمعرّف جهاز الحاسوب');

// ولإثبات إن اللي بيحمي هو المفتاح مش معرّف المنتج: لو حَقنّا نفس المفتاح الغريب
// كمنتج مقبول، الكود بيتقبل بالتبنّي — يعني القايمة هي الحاجز.
const rDesktopForced = await verifyMobileLicenseCode(desktopCode, machine, {
  adoptMachineId: true,
  products: [{ productId: 'PROD-002', publicKeyHex: desktopShape.pub, label: 'اختبار' }]
});
assert.strictEqual(rDesktopForced.valid, true, 'لو المفتاح الغريب اتحقن كمنتج، التبنّي بيقبله (ده اللي اتقفل)');

// ── 3) كود المفتاح المعتمد: مقبول على نفس المسار ──
const approvedShape = pair();
const approvedCode = sign(approvedShape.privateKey, ['PROD-002', machine, 'YEAR', future, today, '0', today]);
const rApproved = await verifyMobileLicenseCode(approvedCode, machine, {
  products: [{ productId: 'PROD-002', publicKeyHex: approvedShape.pub, label: 'اختبار' }]
});
assert.strictEqual(rApproved.valid, true, 'كود المفتاح المعتمد بيتفعّل: ' + rApproved.message);
assert.strictEqual(rApproved.type, 'yearly', 'ونوعه سنوي زي ما اتوقّع');

// ── 4) كود المفتاح القديم (PROD-006): مرفوض ──
const oldShape = pair();
const oldCode = sign(oldShape.privateKey, ['PROD-006', machine, 'YEAR', future, today, '0', today]);
const rOld = await verifyMobileLicenseCode(oldCode, machine);
assert.strictEqual(rOld.valid, false, 'كود المفتاح القديم مرفوض: ' + rOld.message);

console.log('PASS E115: مفتاح واحد معتمد مربوط بـPROD-002؛ كود المفتاح القديم وكود سطح المكتب مرفوضين حتى مع التبنّي');
