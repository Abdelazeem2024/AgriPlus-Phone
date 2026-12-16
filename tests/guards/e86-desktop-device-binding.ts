/**
 * E86: كود سطح المكتب مربوط ببصمة الجهاز.
 *
 * الحارس e02b بيغطي تحقق الهاتف، لكن مفيش حارس كان بيغطي ربط كود سطح المكتب
 * بالجهاز. المراجعة حذفت مقارنة البصمة في electron/license.cjs وكل الحراس
 * فضلوا خضراء — يعني كود جهاز كان هيتقبل على جهاز تاني وما حدش يلاحظ.
 *
 * التوقيع نفسه بيتغطى في e02b/e81 بمفاتيح حقيقية، فبنستبدل التحقق من التوقيع
 * هنا بس، عشان نقيس قرار المقارنة بالبصمة لوحده.
 */
import assert from 'node:assert';
import crypto from 'node:crypto';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const lic = require(path.join(here, '../../electron/license.cjs'));

const A = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const B = 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';

function codeFor(machineId: string, productId = lic.PRODUCT_ID, type = 'PERM', expiry = '20991231') {
  const payload = lic.encodePayload({
    productId, machineId, type, expiry, firstActivation: '20261212', reissueCount: 0, issuedAt: '20261212',
  });
  const sig = Buffer.from('توقيع تجريبي — التحقق منه متعطّل في الحارس ده', 'utf8').toString('base64url');
  return `${lic.CODE_PREFIX}.${Buffer.from(payload, 'utf8').toString('base64url')}.${sig}`;
}

// تعطيل التحقق من التوقيع مؤقتاً (بيتقاس في حراس تانية)
const realVerify = crypto.verify;
(crypto as any).verify = () => true;
try {
  // 1) كود اتصدر للجهاز A: مقبول على A
  const forA = codeFor(A);
  const onA = lic.verifyLicenseCode(forA, A);
  assert.strictEqual(onA.valid, true, 'كود الجهاز A لازم يشتغل على A: ' + onA.message);

  // 2) نفس الكود على الجهاز B: مرفوض — ده اللي كان مكشوف
  const onB = lic.verifyLicenseCode(forA, B);
  assert.strictEqual(onB.valid, false, 'كود اتصدر لجهاز A اشتغل على جهاز B — الربط بالبصمة مش شغّال');
  assert.ok(/جهاز تاني|جهاز آخر/.test(onB.message), 'رسالة مفهومة للمستخدم: ' + onB.message);

  // 3) وكود منتج تاني يترفض كمان (عشان الحارس مايبقاش بيمرر أي حاجة)
  const otherProduct = lic.verifyLicenseCode(codeFor(A, 'PROD-999'), A);
  assert.strictEqual(otherProduct.valid, false, 'كود منتج تاني لازم يترفض');

  // 4) دالة التحقق المخزَّن بتمرر نفس القرار
  assert.strictEqual(lic.isStoredLicenseValid(codeFor(A), A).valid, true, 'الترخيص المخزَّن على نفس الجهاز صالح');
  assert.strictEqual(lic.isStoredLicenseValid(codeFor(A), B).valid, false, 'الترخيص المخزَّن على جهاز تاني مرفوض');
} finally {
  (crypto as any).verify = realVerify;
}

console.log('PASS E86: كود سطح المكتب مربوط ببصمة الجهاز (A على B مرفوض)');
