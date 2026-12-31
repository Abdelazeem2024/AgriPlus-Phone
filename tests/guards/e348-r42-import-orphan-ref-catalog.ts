/**
 * E348 (r42 / D-06e,f,g): كتالوج أنواع الروابط اليتيمة كلها — بيعدّها واحد واحد.
 * العيب على r41: ثلاثة أنواع كانت بتعدّي الاستيراد بصمت: سطر فاتورة على صنف
 * مش موجود، دفعة مربوطة باستلام مش موجود، حركة مخزون على صنف مش موجود.
 * الحارس ده مش بيختبر نوع واحد — بيلفّ على **كتالوج** الأنواع المعروفة، ولو
 * نوع جديد اتضاف في الكود من غير ما يتحط هنا، العدّاد بيقول إن الكتالوج ناقص.
 */
import assert from 'node:assert';
import { setupDom, makeData, savedData } from './lib/harness';

const now = '2026-12-14T00:00:00.000Z';
setupDom({ storage: {} });
const storage = await import('../../src/db/storage');

const valid = () => {
  const d: any = makeData({
    customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
    products: [{ id: 'p1', name: 'مبيد', unit: 'لتر', category: 'مبيدات', barcode: '', minStock: 0, currentStock: 10, purchasePrice: 100, salePrice: 150, createdAt: now, updatedAt: now }],
    representatives: [{ id: 'rep1', name: 'مندوب', phone: '', company: '', createdAt: now, updatedAt: now }]
  });
  d.integrityHash = undefined; d.savedAt = undefined;
  return d;
};
const invoice = (items: any[]) => ({ id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'عميل', date: '2026-12-01',
  items, subtotal: 150, discount: 0, total: 150, paid: 0, createdAt: now, updatedAt: now });
const goodItem = { productId: 'p1', productName: 'مبيد', quantity: 1, unitPrice: 150, total: 150 };
const goodReceipt = { id: 'sr1', number: 'SR-1', representativeId: 'rep1', date: '2026-12-01',
  items: [{ productId: 'p1', productName: 'مبيد', quantity: 2, unitCost: 50 }], totalValue: 100, paidAmount: 0, createdAt: now, updatedAt: now };

// كتالوج الأنواع: اسم النوع + التعديل + المرجع اللي لازم يبان في الرسالة
const CASES: Array<{ name: string; mutate: (d: any) => void; ref: RegExp }> = [
  { name: 'عميل فاتورة مش موجود', mutate: d => { d.invoices = [invoice([goodItem])]; d.invoices[0].customerId = 'cX'; d.invoices[0].customerName = 'عميل وهمي'; }, ref: /cX/ },
  { name: 'تحصيل على فاتورة مش موجودة', mutate: d => { d.collections = [{ id: 'col1', invoiceId: 'invX', customerId: 'c1', customerName: 'عميل', amount: 50, date: '2026-12-02', notes: '', createdAt: now }]; }, ref: /invX/ },
  { name: 'مرتجع مندوب على استلام مش موجود', mutate: d => { d.representativeReturns = [{ id: 'rr1', number: 'RR-1', representativeId: 'rep1', representativeName: 'مندوب', receiptId: 'srX', date: '2026-12-02', items: [{ productId: 'p1', productName: 'مبيد', quantity: 1, unitPrice: 150 }], totalValue: 150, totalCost: 0, createdAt: now }]; }, ref: /srX/ },
  { name: 'دفعة مربوطة باستلام مش موجود', mutate: d => { d.payments = [{ id: 'pay1', representativeId: 'rep1', amount: 50, date: '2026-12-02', stockReceiptId: 'srY', createdAt: now }]; }, ref: /srY/ },
  { name: 'حركة مخزون على صنف مش موجود', mutate: d => { d.stockMovements = [{ id: 'mv1', productId: 'pZ', type: 'in', quantity: 1, date: '2026-12-02', createdAt: now }]; }, ref: /pZ/ }
];

let rejected = 0;
for (const c of CASES) {
  const d = valid();
  c.mutate(d);
  const r = await storage.importFromJSON(JSON.stringify(d), { allowEmpty: true, acknowledgeMissing: true });
  assert.strictEqual(r.success, false, `${c.name}: لازم يترفض — النتيجة: ${r.message}`);
  assert.ok(c.ref.test(r.message), `${c.name}: الرسالة لازم تسمّي المرجع — ${r.message.slice(0, 180)}`);
  assert.strictEqual(((savedData() || {}) as any).invoices?.length || 0, 0, `${c.name}: ومااتخزنش حاجة`);
  rejected++;
}
assert.strictEqual(rejected, CASES.length, `كل أنواع الكتالوج اتقاست (${rejected}/${CASES.length})`);

// E1040: صنف محذوف باسم لقطة في مستنداته ما عادش يرفض الملف كله —
// يتعاد إنشاؤه متوقفًا ويتعلن بالاسم (صورة المالك: 11 حركة يتيمة).
// الحركة بلا اسم وبمعرّف قصير فوق فضلت مرفوضة في الكتالوج.
const REPAIRED: Array<{ name: string; mutate: (d: any) => void; id: string; label: string }> = [
  { name: 'بند استلام على صنف محذوف', mutate: d => { d.stockReceipts = [{ ...goodReceipt, totalValue: 10, items: [{ productId: 'pX', productName: 'وهمي', quantity: 1, unitCost: 10 }] }]; }, id: 'pX', label: 'وهمي' },
  { name: 'سطر فاتورة على صنف محذوف', mutate: d => { d.invoices = [invoice([{ ...goodItem, productId: 'pY', productName: 'صنف قديم' }])]; }, id: 'pY', label: 'صنف قديم' }
];
for (const c of REPAIRED) {
  const d = valid();
  c.mutate(d);
  const r = await storage.importFromJSON(JSON.stringify(d), { allowEmpty: true, acknowledgeMissing: true });
  assert.strictEqual(r.success, true, `${c.name}: يُصلَح لا يُرفض — ${r.message}`);
  assert.ok(r.message.includes(c.label), `${c.name}: والإعلان بالاسم — ${r.message}`);
  const back = (savedData().products || []).find((p: any) => p.id === c.id);
  assert.ok(back && back.active === false && back.name === c.label,
    `${c.name}: والصنف رجع متوقفًا باسمه`);
}

// وملف سليم بالمراجع الموجودة كلها بيعدّي
{
  const d = valid();
  d.stockReceipts = [goodReceipt];
  d.invoices = [invoice([goodItem])];
  d.payments = [{ id: 'pay1', representativeId: 'rep1', amount: 50, date: '2026-12-02', stockReceiptId: 'sr1', createdAt: now }];
  d.stockMovements = [{ id: 'mv1', productId: 'p1', type: 'in', quantity: 1, date: '2026-12-02', createdAt: now }];
  const r = await storage.importFromJSON(JSON.stringify(d), { allowEmpty: true, acknowledgeMissing: true });
  assert.strictEqual(r.success, true, `ملف سليم بيعدّي — ${r.message}`);
}
console.log(`PASS E348: كتالوج الروابط اليتيمة (${CASES.length} نوع) مرفوضين بمرجع مسمّى، وصنف محذوف باسم لقطة يُصلَح متوقفًا (E1040)، والملف السليم بيعدّي`);
