/**
 * E424 (AGP-228): أسرار وبيانات حساسة في النسخة المصدَّرة رغم التجريد.
 *
 * التجريد كان بيشيل **الحقول** المعروفة (`settings.profitPassword` ·
 * `appLockPinHash` · `license.licenseCode` · `license.machineId`) — لكن القيم
 * نفسها كانت بتفضل في أماكن تانية جوه نفس الملف: معرّف الجهاز في
 * `auditLogs[].entityId` (سطر «نقل الترخيص»)، وكود الدعوة في
 * `settings.inviteCode` (توكن بيطالب بمكافآت الجهاز).
 *
 * الحارس بيدوّر على القيم السرية **في نص الملف كله**، مش في الحقول بس.
 */
import assert from 'node:assert';
import { setupDom, makeData, STORAGE_KEY } from './lib/harness';

const now = '2026-12-15T00:00:00.000Z';
const PROFIT_PASS = 'myProfitPass123';
const PIN_HASH = 'pbkdf2$120000$aabbcc$ddeeff';
const INVITE = 'AGRI-INV-9F2K';
const MACHINE = 'machine-abc-123';
const CODE = 'AGRI2.SECRETPAYLOAD.SIGNATURE';

setupDom({});
(globalThis as any).window.confirm = () => true;
(globalThis as any).window.alert = () => {};
const data: any = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '01000000000', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }]
});
data.settings.profitPassword = PROFIT_PASS;
data.settings.appLockPinHash = PIN_HASH;
data.settings.inviteCode = INVITE;
data.license = { activated: true, type: 'permanent', machineId: MACHINE, activatedAt: now, licenseCode: CODE };
// السطر اللي بيسرّب معرّف الجهاز في نسخة r56 (بيتكتب فعلاً عند نقل الترخيص)
data.auditLogs = [{ id: 'a1', action: 'license_adopt', entity: 'license', entityId: MACHINE, details: 'نقل الترخيص لهوية الجهاز المحفوظ بعد موافقة المستخدم — ' + CODE, timestamp: now, amount: null }];
(globalThis as any).localStorage.setItem(STORAGE_KEY, JSON.stringify(data));

const storage: any = await import('../../src/db/storage');
const text = storage.exportToJSON();

// شمول المالك ١٦ ديسمبر ٢٠٢٦ قلب سياسة AGP-228: كل قيمة حساسة في الملف
// بالحرف، في حقولها وفي سجل التدقيق — والملف بقى حساساً ما يتشيّرش.
for (const [name, value] of [['كلمة سر الأرباح', PROFIT_PASS], ['تجزئة PIN', PIN_HASH], ['كود الدعوة', INVITE], ['معرّف الجهاز', MACHINE], ['كود التفعيل', CODE]] as const) {
  assert.ok(text.includes(value), `${name} مش في نص الملف الشامل`);
}
const out: any = JSON.parse(text);
assert.strictEqual(out.settings.profitPassword, PROFIT_PASS, 'كلمة سر الأرباح في النسخة الشاملة');
assert.strictEqual(out.settings.appLockPinHash, PIN_HASH, 'تجزئة PIN في النسخة الشاملة');
assert.strictEqual(out.settings.inviteCode, INVITE, 'كود الدعوة في النسخة الشاملة');
assert.strictEqual(out.license.licenseCode, CODE, 'كود التفعيل في النسخة الشاملة');
assert.strictEqual(out.license.machineId, MACHINE, 'معرّف الجهاز في النسخة الشاملة');
assert.strictEqual(out.auditLogs.length, 1, 'سطر التدقيق نفسه مايتشالش (الأثر التاريخي بيفضل)');
assert.ok(String(out.auditLogs[0].details).includes('نقل الترخيص'), 'ونصه الباقي سليم: ' + out.auditLogs[0].details);

// ── تحكّم: البيانات التجارية مااتلمستش والبصمة سليمة ──
assert.strictEqual(out.customers.length, 1, 'العميل لسه في الملف');
assert.strictEqual(out.customers[0].name, 'عميل', 'واسمه زي ما هو');
const integrity: any = await import('../../src/lib/dataIntegrity');
assert.strictEqual(integrity.verifyIntegrity(out), 'ok', 'والملف مختوم على محتواه الشامل');

console.log('PASS e424: الملف الشامل فيه كل حرف (أسرار وكود تفعيل وتدقيق بلا كنس)، والبصمة سليمة — ملف حساس ما يتشيّرش');
