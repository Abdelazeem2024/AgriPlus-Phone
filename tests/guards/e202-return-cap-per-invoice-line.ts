/** E202: سقف المرتجع على سطر الفاتورة مش الصنف — سطرين لنفس الصنف مايتدمجوش. */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
const now = '2026-12-14T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  representatives: [{ id: 'r1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 10, salePrice: 25, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();
const store = app.ctx() as any;
await app.act(async () => {
  store.addStockReceipt({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-01', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 12, unitCost: 10 }] });
});
// فاتورة بسطرين لنفس الصنف: 6@20 + 6@25 = 270
await app.act(async () => {
  store.addInvoice({ customerId: 'c1', customerName: 'عميل',
    items: [
      { productId: 'p1', productName: 'صنف', quantity: 6, unitPrice: 20, total: 120 },
      { productId: 'p1', productName: 'صنف', quantity: 6, unitPrice: 25, total: 150 }
    ],
    subtotal: 270, discount: 0, total: 270, notes: '', date: '2026-12-02' });
});
const invoiceId = savedData().invoices[0].id;
// مرتجع السطر التاني (6@25) ⇒ 150 مش 30
await app.act(async () => {
  store.addReturn({ invoiceId, customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 6, unitPrice: 25, total: 150 }],
    total: 150, refundAmount: 0, date: '2026-12-03', notes: '' });
});
let d = savedData();
assert.strictEqual(d.returns[0].total, 150, `مرتجع السطر التاني لازم 150 — طلع ${d.returns[0].total}`);
// مرتجع السطر الأول (6@20) ⇒ 120
await app.act(async () => {
  store.addReturn({ invoiceId, customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 6, unitPrice: 20, total: 120 }],
    total: 120, refundAmount: 0, date: '2026-12-04', notes: '' });
});
d = savedData();
assert.strictEqual(d.returns[1].total, 120, `مرتجع السطر الأول لازم 120 — طلع ${d.returns[1].total}`);
const sum = d.returns.reduce((s: number, r: any) => s + r.total, 0);
assert.strictEqual(sum, 270, `مجموع المرتجعين = 270 — طلع ${sum}`);
console.log('PASS E202: مرتجع سطرين لنفس الصنف 150 + 120 = 270 (مش 30)');
