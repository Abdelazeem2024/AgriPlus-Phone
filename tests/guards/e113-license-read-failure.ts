/**
 * E113 (PH-35): فشل قراءة الترخيص مش ترخيص غير صالح.
 *
 * اللي كان بيحصل: enforceLicenseIntegrity لو التحقق رمى استثناء (ملف تالف،
 * صلاحيات، قراءة فاشلة) كانت بتحوّل الحالة لتجربة **وتمسح كود التفعيل
 * المحفوظ** — يعني محل دافع يصحى نسخة تجريبية بسبب خطأ عابر، والحالة
 * المتدهورة دي بتتحفظ.
 *
 * القاعدة الجديدة: فشل القراءة → احتفظ بالكود وبآخر حالة موثوقة + رسالة
 * إعادة محاولة. الترخيص اللي اتتحقق منه وطلع غير صالح → نفس السلوك القديم.
 */
import assert from 'node:assert';
import { setupDom } from './lib/harness';

setupDom();
const { enforceLicenseIntegrity, getLastLicenseWarning } = await import('../../src/db/storage');

const base = () => ({
  license: { activated: true, type: 'permanent' as const, machineId: 'M'.repeat(32), licenseCode: 'AGRI2.abc.def' }
});

// ── 1) قراءة فاشلة (استثناء): ممنوع التحويل لتجربة، وممنوع مسح الكود ──
const throwing: any = async () => { throw new Error('read failed'); };
const r1 = await enforceLicenseIntegrity(base() as any, throwing);
assert.strictEqual(r1.license.licenseCode, 'AGRI2.abc.def', 'كود التفعيل اتحفظ بعد فشل القراءة');
assert.strictEqual(r1.license.activated, true, 'والحالة الموثوقة (مفعّل) اتحفظت — مش اتحوّلت لتجربة');
assert.ok(getLastLicenseWarning(), 'وفيه رسالة للمستخدم عن إعادة المحاولة: ' + getLastLicenseWarning());

// ── 2) كود اتتحقق منه وطلع غير صالح: نفس السلوك القديم بالحرف ──
const invalid: any = async () => ({ valid: false, message: 'توقيع غير صالح' });
const r2 = await enforceLicenseIntegrity(base() as any, invalid);
assert.strictEqual(r2.license.activated, false, 'الكود غير الصالح بيسقط للتجربة زي الأول');
assert.strictEqual(r2.license.licenseCode, 'AGRI2.abc.def', 'وبيحتفظ بالكود للتشخيص زي الأول');
assert.strictEqual(getLastLicenseWarning(), 'توقيع غير صالح', 'وبيحفظ سبب الرفض زي الأول');

// ── 3) كود سليم: بيفضل مفعّل ──
const valid: any = async () => ({ valid: true, type: 'permanent', message: 'ترخيص دائم صالح' });
const r3 = await enforceLicenseIntegrity(base() as any, valid);
assert.strictEqual(r3.license.activated, true, 'الكود السليم بيفضل مفعّل');
assert.strictEqual(r3.license.licenseCode, 'AGRI2.abc.def', 'والكود محفوظ');

console.log('PASS E113: فشل قراءة الترخيص بيحافظ على الكود والحالة، والكود غير الصالح بيسقط زي الأول');
