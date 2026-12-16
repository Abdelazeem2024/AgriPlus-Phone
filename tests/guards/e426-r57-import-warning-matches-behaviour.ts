/**
 * E426 (AGP-087): رسالة الاستيراد بتقول «هيتمسح» على قسم **بيتساب** زي ما هو.
 *
 * المقاس على r56: ملف ناقص «سجل التعديلات» وعند المستخدم بيانات فيه ⇒ التحذير:
 * «الملف مش بيحتوي على: سجل التعديلات — واللي عندك فيهم هيتمسح». والاستيراد بعد
 * الإقرار **بيحتفظ** بالقسم (D-05). يعني النص بيخوّف على حاجة مش في خطر.
 *
 * الحارس بيقيس النص **والسلوك** مع بعض: ممنوع كلمة مسح على قسم محفوظ، ولازم
 * السجل يفضل موجود بعد الاستيراد.
 */
import assert from 'node:assert';
import { setupDom, makeData, savedData, STORAGE_KEY } from './lib/harness';

const now = '2026-12-15T00:00:00.000Z';
const cust = { id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now };
const seed: any = makeData({ customers: [cust], auditLogs: [{ id: 'a1', action: 'create', entity: 'invoice', entityId: 'inv1', details: 'قديم', timestamp: now }] });
setupDom({ storage: { [STORAGE_KEY]: JSON.stringify(seed) } });
const storage: any = await import('../../src/db/storage');

// ملف ناقص قسم «سجل التعديلات» وعند المستخدم صف فيه
const file = JSON.stringify({
  customers: [cust], products: [], invoices: [], collections: [], returns: [], stockReceipts: [],
  representatives: [], payments: [], stockMovements: [], inventoryLayers: [], representativeReturns: []
});
const first = await storage.importFromJSON(file, {});
assert.strictEqual(first.success, false, 'بدون إقرار: مش بيتنفذ');
assert.strictEqual(first.needsAcknowledgement, true, 'وبيطلب إقرار صريح');
const msg = String(first.message || '');
assert.ok(!/هيتمسح|هيتمسحوا|هيضيع/.test(msg),
  'الرسالة ممنوع تقول «هيتمسح» على قسم الاستيراد بيحتفظ بيه: ' + msg);
assert.ok(/هتفضل|مش هتتمسح|مش هيتشال/.test(msg), 'ولازم تقول الحقيقة: القسم هيفضل زي ما هو — ' + msg);
assert.ok(msg.includes('سجل التعديلات'), 'وبتسمّي القسم بالعربي: ' + msg);

// والسلوك: بعد الإقرار، القسم فعلاً بيفضل
const second = await storage.importFromJSON(file, { acknowledgeMissing: true });
assert.strictEqual(second.success, true, 'بعد الإقرار: الاستيراد بيتم: ' + second.message);
const after: any = savedData() || {};
assert.strictEqual((after.auditLogs || []).length, 1, 'وسجل التعديلات فضل زي ما هو (مش بيتمسح)');
assert.strictEqual((after.auditLogs || [])[0].id, 'a1', 'ونفس الصف القديم');

console.log('PASS e426: تحذير الاستيراد بيوصف السلوك الحقيقي — الأقسام الغايبة بتفضل، والسجل فضل فعلاً');
