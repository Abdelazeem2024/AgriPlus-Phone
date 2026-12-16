/** E196: «مسدد الآن» في تعديل الفاتورة ما يعديش المتبقي بعد المرتجع (فاتورة 1000 · مرتجع 200 ⇒ أقصى تحصيل 800). */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { buildCustomerStatement } from '../../src/lib/statement';
const now = '2026-12-13T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  representatives: [{ id: 'r1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();
const store = app.ctx() as any;
await app.act(async () => {
  store.addStockReceipt({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-01', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 60 }] });
});
await app.act(async () => {
  store.addInvoice({ customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitPrice: 100, total: 1000 }],
    subtotal: 1000, discount: 0, total: 1000, notes: '', date: '2026-12-02' });
});
const invoiceId = savedData().invoices[0].id;
await app.act(async () => {
  store.addReturn({ invoiceId, customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100, total: 200 }],
    total: 200, refundAmount: 0, date: '2026-12-03', notes: '' });
});
const before = buildCustomerStatement(savedData().customers[0], savedData(), 'summary').balance;
// تحصيل 1000 من شاشة التعديل ⇒ لازم يترفض (المتبقي 800)
await app.act(async () => { store.updateInvoice(invoiceId, {}, { paidNow: 1000 }); });
let d = savedData();
assert.strictEqual((d.collections || []).length, 0, 'تحصيل 1000 من شاشة التعديل لازم يترفض');
assert.strictEqual(buildCustomerStatement(d.customers[0], d, 'summary').balance, before, 'الرصيد ما اتغيّرش');
await app.act(async () => { store.updateInvoice(invoiceId, {}, { paidNow: 800 }); });
d = savedData();
assert.strictEqual((d.collections || []).length, 1, 'تحصيل 800 عدّى');
console.log('PASS E196: «مسدد الآن» 1000 بعد مرتجع 200 اترفض، و800 عدّى');
