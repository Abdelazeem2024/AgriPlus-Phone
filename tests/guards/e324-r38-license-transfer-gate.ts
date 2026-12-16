/**
 * E324 (R38b / E-02): نقل ترخيص الهاتف بين الأجهزة — موافقة صريحة، تسجيل، وحد
 * أقصى للنقلات. الباب: `checkLicenseTransfer` (نفس اللي مسار التفعيل بينادي).
 * العيب على r38: التبنّي كان بيتقبل على أي جهاز فيه هوية مختلفة من غير حد،
 * ومن غير بوّابة قابلة للقياس.
 */
import assert from 'node:assert';
import { checkLicenseTransfer, MAX_LICENSE_TRANSFERS } from '../../src/lib/mobileLicense';

// 1) تثبيت جديد (مفيش هوية محفوظة) ⇒ تبنّي مباشر بلا سؤال
const fresh = checkLicenseTransfer({ hasStoredIdentity: false, previousTransfers: 0 });
assert.strictEqual(fresh.ok, true, 'جهاز جديد بياخد الترخيص من غير سؤال');
assert.strictEqual(fresh.needsConfirm, false, 'جهاز جديد مش محتاج تأكيد');

// 2) جهاز فيه هوية مختلفة ⇒ سؤال صريح، مش تبنّي صامت
const ask = checkLicenseTransfer({ hasStoredIdentity: true, previousTransfers: 0 });
assert.strictEqual(ask.ok, false, 'مفيش تبنّي قبل الموافقة');
assert.strictEqual(ask.needsConfirm, true, 'لازم سؤال صريح للمستخدم');
assert.ok(/سجل التدقيق/.test(ask.message || ''), 'السؤال بيقول إن النقل بيتسجّل: ' + ask.message);

// 3) بعد الموافقة ⇒ يعدّي
const yes = checkLicenseTransfer({ hasStoredIdentity: true, previousTransfers: 0, confirmed: true });
assert.strictEqual(yes.ok, true, 'الموافقة بتفتح النقل');
assert.strictEqual(yes.transfersLeft, MAX_LICENSE_TRANSFERS, 'النقلات المتبقية بتتحسب صح');

// 4) عند الحد ⇒ رفض بالرسالة، وحتى لو المستخدم وافق
const cap = checkLicenseTransfer({ hasStoredIdentity: true, previousTransfers: MAX_LICENSE_TRANSFERS });
assert.strictEqual(cap.ok, false, 'بعد الحد مفيش نقل');
assert.strictEqual(cap.needsConfirm, false, 'مفيش سؤال — الرفض نهائي');
assert.ok(new RegExp(String(MAX_LICENSE_TRANSFERS)).test(cap.message || ''), 'الرسالة بتسمّي الحد: ' + cap.message);
const capYes = checkLicenseTransfer({ hasStoredIdentity: true, previousTransfers: MAX_LICENSE_TRANSFERS, confirmed: true });
assert.strictEqual(capYes.ok, false, 'موافقة المستخدم ما بتتخطاش الحد');
console.log('PASS E324: نقل الترخيص محتاج موافقة، بيتسجل، ومحدود بـ' + MAX_LICENSE_TRANSFERS + ' نقلات');
