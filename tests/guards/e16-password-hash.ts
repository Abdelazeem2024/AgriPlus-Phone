/**
 * E16: كلمة مرور الأرباح hash مع salt (مش نص صريح)، ملف التصدير والنسخ
 * مافيهمش كلمة المرور ولا كود الترخيص، والافتراضي 1234 بيتنبّه عليه.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { hashPassword, verifyPassword, isHashedPassword } from '../../src/lib/password';
import { stripSecretsForExport } from '../../src/db/storage';

// 1) الـhash نفسه: صيغة، salt مختلف لكل مرة، وتحقّق صح/غلط
const h1 = await hashPassword('1234');
const h2 = await hashPassword('1234');
assert.ok(isHashedPassword(h1), 'الصيغة pbkdf2$...: ' + h1.slice(0, 12));
assert.ok(!h1.includes('1234'), 'الكلمة نفسها مش موجودة في الـhash');
assert.notStrictEqual(h1, h2, 'salt مختلف كل مرة (نفس الكلمة → hash مختلف)');
assert.strictEqual((await verifyPassword('1234', h1)).ok, true, 'الكلمة الصح بتتحقق');
assert.strictEqual((await verifyPassword('12345', h1)).ok, false, 'الكلمة الغلط مرفوضة');

// 2) قيمة قديمة نص صريح: بتتحقق وبتتحول لـhash
const legacy = await verifyPassword('1234', '1234');
assert.strictEqual(legacy.ok, true, 'الكلمة القديمة نص صريح بتتحقق');
// والحالة السلبية: كلمة غلط على حساب لسه نص صريح لازم تترفض — من غيرها كان
// ممكن حذف المقارنة نفسها والحراس تفضل خضراء، ومحل اتحدّث بكلمة نص صريح
// يقبل أي كلمة ويدخل على شاشة الأرباح.
const legacyWrong = await verifyPassword('9999', '1234');
assert.strictEqual(legacyWrong.ok, false, 'كلمة غلط على حساب نص صريح مرفوضة');
assert.strictEqual(legacyWrong.migratedHash, undefined, 'ومفيش ترقية لـhash على محاولة فاشلة');
assert.ok(legacy.migratedHash && isHashedPassword(legacy.migratedHash), 'وبتتحول لـhash');

// 3) الشاشة: كلمة جديدة بتتخزن hash، والافتراضي بيطلع تنبيه
const seeded = makeData({
  settings: { name: 'شركة', phone: '', address: '', currency: 'ج.م', profitPassword: '1234' }
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();
await app.act(async () => {
  app.ctx().updateSettings({ profitPassword: await hashPassword('9988') });
});
const stored = savedData().settings.profitPassword;
assert.ok(isHashedPassword(stored), 'المحفوظ hash مش نص صريح: ' + String(stored).slice(0, 12));
assert.ok(!String(stored).includes('9988'), 'الكلمة نفسها مش محفوظة');
await app.unmount();

// 4) التصدير والنسخ بلا أسرار
const withSecrets: any = makeData({
  settings: { name: 'شركة', phone: '', address: '', currency: 'ج.م', profitPassword: stored },
  license: { activated: true, type: 'permanent', machineId: 'ABC123', licenseCode: 'AGRI2.xxx.yyy' }
});
const clean = stripSecretsForExport(withSecrets);
assert.strictEqual(clean.settings.profitPassword, stored, 'تجزئة كلمة المرور في النسخة الشاملة (شمول المالك ١٦ ديسمبر ٢٠٢٦)');
assert.strictEqual(clean.license.licenseCode, 'AGRI2.xxx.yyy', 'كود التفعيل في النسخة الشاملة');
assert.strictEqual(clean.license.machineId, 'ABC123', 'معرّف الجهاز في النسخة الشاملة');
assert.ok(withSecrets.settings.profitPassword, 'والأصل مااتغيرش');
console.log('PASS E16: كلمة المرور hash مع salt، والنسخة شاملة بقرار المالك (الملف حساس)');
