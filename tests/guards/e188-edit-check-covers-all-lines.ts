/**
 * E188: فحص تعديل الفاتورة بيلف على **كل بند في الفاتورة**، مش بنود التعديل الجديد بس.
 * فاتورة 10×100 · مرتجع 8 · تعديل السطر لصنف تاني 1×90 كان بيتقبل ⇒ رصيد -710.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { buildCustomerStatement } from '../../src/lib/statement';
const now = '2026-12-13T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  representatives: [{ id: 'r1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  products: [
    { id: 'p1', name: 'صنف أ', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now },
    { id: 'p2', name: 'صنف ب', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 60, salePrice: 90, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }
  ]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();
const store = app.ctx() as any;
await app.act(async () => {
  store.addStockReceipt({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-01', notes: '',
    items: [{ productId: 'p1', productName: 'صنف أ', quantity: 10, unitCost: 60 }, { productId: 'p2', productName: 'صنف ب', quantity: 10, unitCost: 60 }] });
});
await app.act(async () => {
  store.addInvoice({ customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف أ', quantity: 10, unitPrice: 100, total: 1000 }],
    subtotal: 1000, discount: 0, total: 1000, notes: '', date: '2026-12-02' });
});
const invoiceId = savedData().invoices[0].id;
await app.act(async () => {
  store.addReturn({ invoiceId, customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف أ', quantity: 8, unitPrice: 100, total: 800 }],
    total: 800, refundAmount: 0, date: '2026-12-03', notes: '' });
});
const before = savedData();
const beforeBalance = buildCustomerStatement(before.customers[0], before, 'summary').balance;
// تبديل السطر بصنف تاني (البند الأصلي اختفى من التعديل)
store.updateInvoice(invoiceId, { items: [{ productId: 'p2', productName: 'صنف ب', quantity: 1, unitPrice: 90, total: 90 }] });
const d = savedData();
assert.strictEqual(d.invoices[0].items[0].productId, 'p1', 'التعديل لازم يترفض: البند الأصلي لسه في الفاتورة');
assert.strictEqual(buildCustomerStatement(d.customers[0], d, 'summary').balance, beforeBalance, 'الرصيد ما اتغيّرش');
console.log('PASS E188: تبديل بند فيه 8 مرتجعات بصنف تاني اترفض — الفاتورة والرصيد زي ما هما');
