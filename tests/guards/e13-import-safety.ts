/**
 * E13: الاستيراد لا يستبدل كل البيانات بملف فارغ أو مقطوع، ويأخذ نسخة قبل
 * الاستبدال ويعرض الأرقام قبل التأكيد.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const customer = (id: string) => ({
  id, name: 'عميل ' + id, phone: '', address: '', region: '', notes: '', status: 'active',
  openingBalance: 0, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z'
});
const seeded = makeData({ customers: [customer('c1')] });
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();
const { importFromJSON, previewImportFromJSON } = await import('../../src/db/storage');

// ملف فارغ يُرفض ولا يمسح شيئاً
const emptyRes = await importFromJSON('{"customers":[]}');
assert.strictEqual(emptyRes.success, false, 'الملف الفارغ يجب أن يُرفض');
assert.strictEqual(savedData().customers.length, 1, 'البيانات الحالية يجب أن تبقى كما هي');

// ملف مشوّه الشكل يُرفض
const bad = await importFromJSON('{"customers":{},"invoices":[]}');
assert.strictEqual(bad.success, false, 'ملف غير صالح الشكل يجب أن يُرفض');

// معاينة تعرض أرقام الملف وأرقام البيانات الحالية
const preview = previewImportFromJSON(JSON.stringify({ customers: [customer('c2'), customer('c3')] }));
assert.strictEqual(preview.success, true);
assert.strictEqual(preview.incoming?.customers, 2);
assert.strictEqual(preview.current?.customers, 1);

// نسخة تفشل → الاستيراد يترفض
const { safetyBackupIo } = await import('../../src/db/storage');
const realSet = safetyBackupIo.setItem;
safetyBackupIo.setItem = (k: string, v: string) => {
  if (String(k).includes('pre-import')) throw new Error('QuotaExceededError');
  return realSet(k, v);
};
const blocked = await importFromJSON(JSON.stringify({ customers: [customer('c7')] }));
safetyBackupIo.setItem = realSet;
assert.strictEqual(blocked.success, false, 'فشل النسخة لازم يرفض الاستيراد');
assert.strictEqual(savedData().customers.length, 1, 'البيانات ما اتغيّرتش');

// استيراد صالح: ينجح، ويأخذ نسخة من البيانات القديمة قبل الاستبدال
const ok = await importFromJSON(JSON.stringify({ customers: [customer('c2'), customer('c3')] }));
assert.strictEqual(ok.success, true);
assert.strictEqual(savedData().customers.length, 2);
assert.ok(localStorage.getItem('agri-plus-pre-import-latest'), 'يجب حفظ نسخة قبل الاستيراد');
const backup = JSON.parse(localStorage.getItem(localStorage.getItem('agri-plus-pre-import-latest')!)!);
assert.strictEqual(backup.customers.length, 1, 'النسخة المحفوظة يجب أن تحتوي البيانات القديمة');
console.log('PASS E13: رفض الفارغ، معاينة بالأرقام، نسخة قبل الاستبدال');
await app.unmount();
