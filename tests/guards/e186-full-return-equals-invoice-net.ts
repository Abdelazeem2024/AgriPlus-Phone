/**
 * E186: المرتجع الكامل لسطر = صافي سطر الفاتورة بالظبط.
 *
 * العيب اللي اتقاس: فاتورة 7×14.29 = 100.03 بخصم 0.03 (الصافي 100.00)، والمرتجع
 * الكامل طلع 100.03 — تلات قروش زيادة على اللي العميل دفعه.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { priceReturnItems } from '../../src/lib/returnPricing';

const now = '2026-12-13T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  representatives: [{ id: 'r1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 10, salePrice: 14.29, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();
const store = app.ctx() as any;

await app.act(async () => {
  store.addStockReceipt({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-01', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 7, unitCost: 10 }] });
});
await app.act(async () => {
  store.addInvoice({ customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 7, unitPrice: 14.29, total: 100.03 }],
    subtotal: 100.03, discount: 0.03, total: 100, notes: '', date: '2026-12-02' });
});
const invoice = savedData().invoices[0];
assert.strictEqual(invoice.total, 100, 'الفاتورة: 7×14.29 بخصم 0.03 = صافي 100.00');

const priced = priceReturnItems([{ productId: 'p1', productName: 'صنف', quantity: 7, unitPrice: 14.29, total: 100.03 } as any], invoice);
assert.strictEqual(priced.total, 100, `المرتجع الكامل = صافي الفاتورة 100.00، طلع ${priced.total}`);

await app.act(async () => {
  store.addReturn({ invoiceId: invoice.id, customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 7, unitPrice: 14.29, total: 100.03 }],
    total: 100.03, refundAmount: 0, date: '2026-12-03', notes: '' });
});
const d = savedData();
assert.strictEqual(d.returns[0].total, 100, `المرتجع المحفوظ = 100.00، طلع ${d.returns[0].total}`);

console.log('PASS E186: فاتورة 7×14.29 بخصم 0.03 (صافي 100.00) ⇒ المرتجع الكامل 100.00 مش 100.03');
