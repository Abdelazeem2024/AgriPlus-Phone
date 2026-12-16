/**
 * E195: فاتورة قديمة مدفوعة بحقل `paid` بلا تحصيلات — الكشف بيحسب المدفوع.
 * فاتورة 1000 مدفوع 200 ⇒ الكشف 800 (كان 1000)، والتحصيل فوق المتبقي مرفوض.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { buildCustomerStatement } from '../../src/lib/statement';
const now = '2026-12-13T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 5, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }],
  invoices: [
    { id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'عميل', items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitPrice: 100, total: 1000, costAtSale: 60 }], subtotal: 1000, discount: 0, total: 1000, paid: 200, notes: '', date: '2026-12-01', createdAt: now, updatedAt: now },
    { id: 'inv2', number: 'INV-2', customerId: 'c1', customerName: 'عميل', items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100, total: 200, costAtSale: 60 }], subtotal: 200, discount: 0, total: 200, paid: 50, notes: '', date: '2026-12-02', createdAt: now, updatedAt: now }
  ]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();
const store = app.ctx() as any;
let d = savedData();
const st = buildCustomerStatement(d.customers[0], d, 'summary');
assert.strictEqual(st.balance, 950, `الكشف = 1200 − 250 مدفوع = 950، طلع ${st.balance}`);
// تحصيل فوق المتبقي على الفاتورة الأولى (800) مرفوض
await app.act(async () => {
  store.addCollection({ invoiceId: 'inv1', customerId: 'c1', customerName: 'عميل', amount: 900, date: '2026-12-03', notes: '' });
});
d = savedData();
// E200: الترحيل عند التحميل حوّل الـpaid القديم لصفوف تحصيل ⇒ بنعدّ التحصيلات
// الجديدة بس (المُرحّلة معرّفها legacy-paid-)
const fresh = (x: any) => (x.collections || []).filter((c: any) => !String(c.id).startsWith('legacy-paid-'));
assert.strictEqual(fresh(d).length, 0, 'تحصيل 900 على متبقي 800 لازم يترفض');
await app.act(async () => {
  store.addCollection({ invoiceId: 'inv1', customerId: 'c1', customerName: 'عميل', amount: 800, date: '2026-12-03', notes: '' });
});
d = savedData();
assert.strictEqual(fresh(d).length, 1, 'تحصيل 800 (المتبقي بالظبط) عدّى');
assert.strictEqual((d.collections || []).length - fresh(d).length, 2, 'الترحيل عمل صف تحصيل لكل فاتورة قديمة مدفوعة');
const st2 = buildCustomerStatement(d.customers[0], d, 'summary');
assert.strictEqual(st2.balance, 150, `بعد تحصيل 800 الكشف = 150، طلع ${st2.balance}`);
console.log(`PASS E195: الكشف 950 (مش 1200) والتحصيل 900 اترفض و800 عدّى والرصيد بقى ${st2.balance}`);
