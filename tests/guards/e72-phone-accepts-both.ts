/**
 * E72: الهاتف يقبل كود الهاتف وكود الحاسوب — التوقيع هو إثبات الأصالة،
 * ومعرّف المنتج بس بيقول نجرب أي مفتاح. الجهاز التاني والمنتهي مرفوضين.
 */
import assert from 'node:assert';
import crypto from 'node:crypto';
import { localDateString } from './lib/localDay';

process.env.NODE_ENV = 'test';
const { verifyMobileLicenseCode } = await import('../../src/lib/mobileLicense');

const keyPair = () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const der = publicKey.export({ type: 'spki', format: 'der' }) as Buffer;
  return { publicKeyHex: der.subarray(der.length - 32).toString('hex'), privateKey };
};
const desktop = keyPair();
const phone = keyPair();
const products = [
  { productId: 'PROD-002', publicKeyHex: desktop.publicKeyHex, label: 'سطح المكتب' },
  { productId: 'PROD-006', publicKeyHex: phone.publicKeyHex, label: 'الهاتف' }
];
const machine = 'DEADBEEFDEADBEEFDEADBEEFDEADBEEF';
const today = new Date();
const ymd = (d: Date) => localDateString(d).replace(/-/g, '');
const sign = (kp: any, fields: string[]) => {
  const payload = fields.join('|');
  const sig = crypto.sign(null, Buffer.from(payload, 'utf8'), kp.privateKey);
  return `AGRI2.${Buffer.from(payload, 'utf8').toString('base64url')}.${sig.toString('base64url')}`;
};
const future = new Date(today); future.setDate(future.getDate() + 200);
const past = new Date(today); past.setDate(past.getDate() - 10);

// 1) كود هاتف (PROD-006) موقَّع بمفتاح الهاتف: مقبول
const phoneCode = sign(phone, ['PROD-006', machine, 'YEAR', ymd(future), ymd(today), '0', ymd(today)]);
const r1 = await verifyMobileLicenseCode(phoneCode, machine, { products });
assert.strictEqual(r1.valid, true, 'كود الهاتف مقبول: ' + r1.message);

// 2) كود حاسوب (PROD-002) موقَّع بمفتاح الحاسوب: مقبول على الهاتف كذلك
const desktopCode = sign(desktop, ['PROD-002', machine, 'PERM', 'PERM', ymd(today), '0', ymd(today)]);
const r2 = await verifyMobileLicenseCode(desktopCode, machine, { products });
assert.strictEqual(r2.valid, true, 'كود الحاسوب مقبول على الهاتف: ' + r2.message);

// 3) كود جهاز تاني: مرفوض
const otherDevice = sign(phone, ['PROD-006', 'FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF', 'YEAR', ymd(future), ymd(today), '0', ymd(today)]);
const r3 = await verifyMobileLicenseCode(otherDevice, machine, { products });
assert.strictEqual(r3.valid, false, 'كود جهاز تاني مرفوض');
assert.ok(r3.message.includes('جهاز آخر'), 'برسالة جهاز آخر: ' + r3.message);

// 4) كود منتهي: مرفوض برسالة الانتهاء
const expired = sign(phone, ['PROD-006', machine, 'YEAR', ymd(past), ymd(past), '0', ymd(past)]);
const r4 = await verifyMobileLicenseCode(expired, machine, { products });
assert.strictEqual(r4.valid, false, 'الكود المنتهي مرفوض');
assert.ok(r4.message.includes('انتهت صلاحية'), 'برسالة انتهاء: ' + r4.message);
assert.ok(!r4.message.includes('جهاز آخر'), 'ومش جهاز آخر');

// 5) منتج غير معروف بنفس التوقيع: مرفوض
const unknownProduct = sign(phone, ['PROD-999', machine, 'PERM', 'PERM', ymd(today), '0', ymd(today)]);
const r5 = await verifyMobileLicenseCode(unknownProduct, machine, { products });
assert.strictEqual(r5.valid, false, 'منتج غير مقبول مرفوض');

// 6) الإنتاج: قايمة المنتجات الافتراضية فيها الحاسوب ومفتاح الهاتف الجديد
const prodList = (await import('../../src/lib/mobileLicense')).ACCEPTED_PRODUCTS;
assert.strictEqual(prodList.length, 1, 'القايمة الافتراضية فيها مفتاح واحد بس (قرار المالك 2026-12-12)');
assert.strictEqual(prodList[0].productId, 'PROD-002', 'ومربوط بمعرّف PROD-002');
console.log('PASS E72: الهاتف بيقبل كود الهاتف، ويرفض جهازاً آخر أو كوداً منتهياً؛ والقايمة الافتراضية فيها مفتاح معتمد واحد مربوط بـPROD-002');
