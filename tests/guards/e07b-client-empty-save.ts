/**
 * E07 (جهة الواجهة): حفظ حالة فارغة فوق بيانات موجودة يُرفض في المتجر أيضاً.
 */
import assert from 'node:assert';
import { setupDom, savedData, makeData } from './lib/harness';

const seeded = makeData({
  customers: [{
    id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active',
    openingBalance: 0, createdAt: '2026-01-01', updatedAt: '2026-01-01'
  }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const { saveData, loadData } = await import('../../src/db/storage');
loadData();
saveData(makeData());
assert.strictEqual(savedData().customers.length, 1, 'الحالة الفارغة يجب ألا تمسح البيانات');
console.log('PASS E07: الواجهة ترفض الحفظ الفارغ');
