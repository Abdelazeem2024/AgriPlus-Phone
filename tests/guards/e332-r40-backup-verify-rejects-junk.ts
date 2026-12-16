/**
 * E332 (r40 / D-17): التحقق من النسخة الاحتياطية بيرفض الملفات البايظة —
 * مش بس اللي مش JSON.
 * العيب على r39: `verifyBackupJson` كان بيتأكد إن فيه ٣ مصفوفات وبس، فنسخة
 * فيها صف عميل null أو فاتورة إجماليها "abc" كانت بتعدّي كـ«تُقرأ».
 */
import assert from 'node:assert';
import { verifyBackupJson } from '../../src/lib/backupVerify';

// ١) مش JSON
assert.strictEqual(verifyBackupJson('{مش JSON').ok, false, 'نص مش JSON مرفوض');

// ٢) كائن بلا المصفوفات
assert.strictEqual(verifyBackupJson(JSON.stringify({ customers: [] })).ok, false, 'نسخة ناقصة مرفوضة');

// ٣) صف null جوّه العملاء
const nullRow = JSON.stringify({ customers: [null], products: [], invoices: [] });
const r3 = verifyBackupJson(nullRow);
assert.strictEqual(r3.ok, false, `صف عميل null لازم يترفض — رجّع ok=${r3.ok}: ${r3.message}`);

// ٤) فاتورة إجماليها نص
const junkTotal = JSON.stringify({
  customers: [], products: [],
  invoices: [{ id: 'i1', number: 'INV-1', customerId: 'c1', customerName: 'عميل', date: '2026-12-01',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100 }],
    subtotal: 100, discount: 0, total: 'abc', notes: '', createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z' }]
});
const r4 = verifyBackupJson(junkTotal);
assert.strictEqual(r4.ok, false, `فاتورة إجماليها نص لازم تترفض — رجّع ok=${r4.ok}: ${r4.message}`);

// ٥) نسخة سليمة بتعدّي
const good = JSON.stringify({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', notes: '', openingBalance: 0, status: 'active', createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z' }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 5, category: 'insecticide', notes: '',
    createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z' }],
  invoices: []
});
const r5 = verifyBackupJson(good);
assert.strictEqual(r5.ok, true, 'النسخة السليمة بتعدّي: ' + r5.message);
console.log('PASS E332: التحقق بيرفض صفوف null والمبالغ النصية ويقبل النسخة السليمة');
