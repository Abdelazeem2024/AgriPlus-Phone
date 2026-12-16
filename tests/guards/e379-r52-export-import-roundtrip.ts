/**
 * E379 (r52 / P-001): تصدير البرنامج نفسه لازم يتستورد.
 *
 * المقاس على r51: `stripSecretsForExport` بيغيّر المحتوى (كلمة سر الأرباح ·
 * PIN · licenseCode · machineId) وبيسيب `integrityHash` القديمة عليه ⇒ الاستيراد
 * بيرفض الملف («بصمة مش مطابقة») — يعني كل طرق النسخ الشرعية مسدودة على أي جهاز
 * فيه سر فعلي، والنسخة اليومية بتتقال «سليمة» وهي مش قابلة للاسترجاع.
 *
 * الحارس: صدّر ⇒ استورد على جهاز نضيف ⇒ لازم يعدّي · وتعديل رقم في الملف ⇒ يترفض.
 */
import assert from 'node:assert';
import { setupDom, makeData } from './lib/harness';

const now = '2026-12-15T00:00:00.000Z';
const seeded: any = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 5, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }],
  settings: { name: 'محل', phone: '', address: '', currency: 'ج.م', profitPassword: '9977', appLockPinHash: 'hash-1234' } as any,
  license: { activated: true, type: 'full', machineId: 'MACHINE-1', licenseCode: 'AGRI2.xxx.yyy' } as any
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const storage: any = await import('../../src/db/storage');
storage.restoreMemoryCache?.(null);

// ١) تصدير من جهاز فيه سر فعلي — بعد حفظ واحد عشان الملف يكون مختوم فعلاً
const live = storage.loadData();
assert.strictEqual(storage.saveData(live, { allowEmpty: true }), true, 'حفظ تأسيسي (بيختم البيانات)');
const exported = storage.exportToJSON();
const parsed = JSON.parse(exported);
assert.ok(parsed.integrityHash, 'الملف المصدَّر شايل بصمة');
assert.strictEqual(parsed.settings?.profitPassword, '9977', 'وكلمة سر الأرباح في النسخة الشاملة (شمول المالك)');
assert.strictEqual(parsed.license?.licenseCode, 'AGRI2.xxx.yyy', 'وكود التفعيل في النسخة الشاملة');
const verify = await import('../../src/lib/backupVerify');
// البصمة بتتحسب هنا وبتتأكد **بعد** جولة التصدير/الاستيراد: الحارس لازم يفشل
// على r51 بالعيب نفسه (الاستيراد بيرفض ملف البرنامج)، مش بتغيّر شكل الكائن.
const check = verify.verifyBackupJson(exported);

// ٢) استيراد على جهاز نضيف
(globalThis as any).window.localStorage.clear();
storage.restoreMemoryCache?.(null);
const imported = await storage.importFromJSON(exported);
assert.strictEqual(imported.success, true,
  `تصدير ⇒ استيراد لازم ينجح — طلع ${JSON.stringify({ success: imported.success, message: imported.message })}` +
  (check.hashOk === undefined ? ' (والملف المصدَّر شايل بصمة قديمة على محتوى مجرَّد)' : ''));
assert.strictEqual(check.hashOk, true,
  `وبصمة الملف المصدَّر لازم تطابق محتواه المجرَّد — طلع ${JSON.stringify(check)}`);
const after = storage.loadData();
assert.strictEqual((after.customers || []).length, 1, 'والعميل وصل');
assert.strictEqual(after.settings?.profitPassword, '9977', 'وكلمة سر الأرباح رجعت مع الاستيراد (شمول المالك)');

// ٣) تعديل رقم في الملف ⇒ يترفض
const tampered = JSON.parse(exported);
tampered.customers[0].name = 'اسم متلاعب فيه';
const rejected = await storage.importFromJSON(JSON.stringify(tampered));
assert.strictEqual(rejected.success, false,
  `ملف متلاعب فيه لازم يترفض — طلع ${JSON.stringify({ success: rejected.success })}`);

console.log('PASS E379: تصدير شامل ⇒ استيراد ينجح · وملف متلاعب فيه يترفض');
