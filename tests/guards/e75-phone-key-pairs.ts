/**
 * E75: المفتاح العام المضمَّن في الهاتف والمفتاح الخاص في مجلد الأداة لازم
 * يكونوا زوجاً واحداً. لو اتباعدوا، كل كود هاتف بيطلع من الأداة بيترفض في
 * البرنامج — والحارس ده بيفشل بصوت عالي بدل ما نكتشفها عند العميل.
 */
import assert from 'node:assert';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { localYmd } from './lib/localDay';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../..');
const keyDir = path.join(root, 'license-generator/keys/phone');
const privPath = path.join(keyDir, 'private-key.pem');
const pubPath = path.join(keyDir, 'public-key.txt');

// المفتاح الخاص مابيشحنش مع الكود: الحارس بيشتغل لو موجود، وبيتخطى بوضوح لو مش موجود.
// (أي حارس محتاج السر بيجبر السر يسافر مع التسليم — وده اللي اتسبب في حرق المفتاح.)
if (!fs.existsSync(privPath)) {
  // 77 = تخطي، مش نجاح: الحارس ماقاسش حاجة، فمينفعش يتحسب PASS
  console.log('SKIP E75: مفتاح الهاتف الخاص مش في الشجرة (مقصود) — التحقق من الزوج بيتعمل على جهاز البائع');
  process.exit(77);
}
const privatePem = fs.readFileSync(privPath, 'utf8');
const folderPubHex = crypto.createPublicKey(fs.readFileSync(pubPath, 'utf8'))
  .export({ type: 'spki', format: 'der' }).subarray(-32).toString('hex');

const { ACCEPTED_PRODUCTS } = await import('../../src/lib/mobileLicense');
const phone = ACCEPTED_PRODUCTS.find(p => p.productId === 'PROD-002');
assert.ok(phone, 'منتج الهاتف موجود في القايمة المقبولة');
assert.strictEqual(phone!.publicKeyHex.toLowerCase(), folderPubHex.toLowerCase(),
  'المفتاح المضمَّن = المفتاح في المجلد (وإلا أكواد الهاتف هتترفض)');

// توقيع فعلي بالمفتاح الخاص + تحقق بالمفتاح المضمَّن
const payload = ['PROD-002', 'DEADBEEFDEADBEEFDEADBEEFDEADBEEF', 'YEAR', localYmd(365), '20261212', '0', '20261212'].join('|');
const sig = crypto.sign(null, Buffer.from(payload, 'utf8'), privatePem);
const embedded = crypto.createPublicKey({
  key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), Buffer.from(phone!.publicKeyHex, 'hex')]),
  format: 'der', type: 'spki'
});
assert.strictEqual(crypto.verify(null, Buffer.from(payload, 'utf8'), embedded, sig), true,
  'كود موقَّع بالمفتاح الخاص بيتحقق بالمفتاح المضمَّن');

// ومسار التطبيق نفسه: verifyMobileLicenseCode بيقبل الكود ده
process.env.NODE_ENV = 'test';
const { verifyMobileLicenseCode } = await import('../../src/lib/mobileLicense');
const code = `AGRI2.${Buffer.from(payload, 'utf8').toString('base64url')}.${sig.toString('base64url')}`;
const res = await verifyMobileLicenseCode(code, 'DEADBEEFDEADBEEFDEADBEEFDEADBEEF');
assert.strictEqual(res.valid, true, 'البرنامج بيقبل كود الهاتف الموقَّع بالمفتاح الجديد: ' + res.message);
console.log('PASS E75: مفتاح الهاتف المضمَّن والمفتاح الخاص زوج واحد، وكود الهاتف بيتحقق');
