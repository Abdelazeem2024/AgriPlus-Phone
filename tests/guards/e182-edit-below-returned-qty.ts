/**
 * E182: تعديل الفاتورة ما ينزلش بكمية سطر تحت اللي اترجع.
 *
 * العيب اللي اتقاس: 10 وحدات · مرتجع 8 · تعديل الفاتورة لـ5 ⇒ رصيد -300
 * ومخزون 13 وربح -120 بلا أي فحص.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { buildCustomerStatement } from '../../src/lib/statement';

const now = '2026-12-13T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  representatives: [{ id: 'r1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }]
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
    items: [{ productId: 'p1', productName: 'صنف', quantity: 8, unitPrice: 100, total: 800 }],
    total: 800, refundAmount: 0, date: '2026-12-03', notes: '' });
});
const before = savedData();
const beforeBalance = buildCustomerStatement(before.customers[0], before, 'summary').balance;
const beforeStock = before.products[0].currentStock;

// تعديل لـ5 (أقل من 8 مرتجعة) ⇒ مرفوض
store.updateInvoice(invoiceId, { items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitPrice: 100, total: 500 }] });
let d = savedData();
assert.strictEqual(d.invoices[0].items[0].quantity, 10, `التعديل لازم يترفض: الكمية فضلت ${d.invoices[0].items[0].quantity} بدل 10`);
assert.strictEqual(d.products[0].currentStock, beforeStock, `المخزون ما اتغيّرش (${beforeStock})، طلع ${d.products[0].currentStock}`);
assert.strictEqual(buildCustomerStatement(d.customers[0], d, 'summary').balance, beforeBalance, 'الرصيد ما اتغيّرش');

// تعديل لـ8 (يساوي المرتجع) ⇒ مسموح
await app.act(async () => {
  store.updateInvoice(invoiceId, { items: [{ productId: 'p1', productName: 'صنف', quantity: 8, unitPrice: 100, total: 800 }] });
});
d = savedData();
assert.strictEqual(d.invoices[0].items[0].quantity, 8, `التعديل لـ8 (يساوي المرتجع) لازم يعدّي، طلع ${d.invoices[0].items[0].quantity}`);

console.log(`PASS E182: تعديل الفاتورة لـ5 مع 8 مرتجعة اترفض (الكمية فضلت 10 والمخزون ${beforeStock})، والتعديل لـ8 عدّى`);
