/**
 * E81: اتجاه المفتاح كامل — كود موقَّع بالمفتاح الخاص الحقيقي (النسخة الدائمة)
 * بيتقبل على مسار الإنتاج، وأي كود موقَّع بمفتاح تاني بيترفض كتوقيع غير صالح.
 * الحارس ده بيقفل البند اللي كان «معلَّق على المالك»: الاتجاه نفسه مقيس.
 */
import assert from 'node:assert';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const keyDir = process.env.AGRI_KEY_DIR || (process.env.HOME || '/home/sandbox') + '/agri-keys/PROD-006';
const privPath = path.join(keyDir, 'private-key.pem');
if (!fs.existsSync(privPath)) {
  // 77 = تخطي، مش نجاح (زي e75)
  console.log('SKIP E81: النسخة الدائمة من المفتاح مش على الجهاز ده — الاتجاه يتقاس على جهاز البائع');
  process.exit(77);
}

const { verifyMobileLicenseCode, ACCEPTED_PRODUCTS } = await import('../../src/lib/mobileLicense');
// معرّف اختباري بحت (DEADBEEF...) — مش معرّف جهاز عميل، ومفيش عميل حقيقي عليه
const machine = 'DEADBEEFDEADBEEFDEADBEEFDEADBEEF';
const privatePem = fs.readFileSync(privPath, 'utf8');

// الكود بيتولّد في الذاكرة جوّه الحارس ومابيتكتبش على القرص ولا في الشجرة —
// عشان ما يبقاش في الأرشيف كود تفعيل صالح دائم يتنقل مع النسخ
const sign = (pem: string, product: string, machineId: string, type: string, expiry: string) => {
  const payload = [product, machineId, type, expiry, '20261212', '0', '20261212'].join('|');
  const sig = crypto.sign(null, Buffer.from(payload, 'utf8'), pem);
  return `AGRI2.${Buffer.from(payload, 'utf8').toString('base64url')}.${sig.toString('base64url')}`;
};

// 1) المفتاح الدائم = المفتاح المضمَّن (نفس الزوج)
const embedded = ACCEPTED_PRODUCTS.find(p => p.productId === 'PROD-006');
assert.ok(embedded, 'منتج الهاتف مضمَّن في القايمة المقبولة');
const derivedHex = crypto.createPublicKey(privatePem).export({ type: 'spki', format: 'der' }).subarray(-32).toString('hex');
assert.strictEqual(derivedHex.toLowerCase(), embedded!.publicKeyHex.toLowerCase(), 'المفتاح الدائم هو المضمَّن');

// 2) كود PERM للمعرّف المطلوب: مقبول على مسار الإنتاج (بدون أي مفتاح بديل)
const permCode = sign(privatePem, 'PROD-006', machine, 'PERM', 'PERM');
const accepted = await verifyMobileLicenseCode(permCode, machine);
assert.strictEqual(accepted.valid, true, 'كود PERM موقَّع بالمفتاح الحقيقي مقبول: ' + accepted.message);
assert.strictEqual(accepted.type, 'permanent', 'ونوعه دائم');

// 3) كود موقَّع بمفتاح غريب (غير المضمَّن): مرفوض كتوقيع غير صالح
const foreign = crypto.generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }) as string;
const foreignCode = sign(foreign, 'PROD-006', machine, 'PERM', 'PERM');
const refused = await verifyMobileLicenseCode(foreignCode, machine);
assert.strictEqual(refused.valid, false, 'كود بمفتاح غريب مرفوض');
assert.ok(refused.message.includes('التوقيع غير صالح'), 'وبرسالة توقيع غير صالح: ' + refused.message);

// 4) ونفس الكود الحقيقي على جهاز تاني: مرفوض (حماية البائع)
const otherDevice = await verifyMobileLicenseCode(permCode, 'FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF');
assert.strictEqual(otherDevice.valid, false, 'نفس الكود على جهاز تاني مرفوض');
assert.ok(otherDevice.message.includes('جهاز آخر'), 'وبرسالة جهاز آخر');
console.log('PASS E81: كود الهاتف الموقَّع بالمفتاح الحقيقي مقبول على مسار الإنتاج، والغريب والجهاز التاني مرفوضين');
