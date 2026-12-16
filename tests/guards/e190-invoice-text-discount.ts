/** E190: خصم نصّي في **فاتورة جديدة** — «٥٠» = 50، و«abc» مرفوض (كان بيتسجّل صفر بصمت). */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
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
    items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100, total: 200 }],
    subtotal: 200, discount: '٥٠' as any, total: 150, notes: '', date: '2026-12-02' });
});
let d = savedData();
assert.strictEqual(d.invoices.length, 1, 'الفاتورة اتحفظت');
assert.strictEqual(Number(d.invoices[0].discount), 50, `خصم «٥٠» لازم يتسجّل 50، طلع ${d.invoices[0].discount}`);
assert.strictEqual(Number(d.invoices[0].total), 150, `الصافي = 150، طلع ${d.invoices[0].total}`);
await app.act(async () => {
  store.addInvoice({ customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100 }],
    subtotal: 100, discount: 'abc' as any, total: 100, notes: '', date: '2026-12-03' });
});
d = savedData();
assert.strictEqual(d.invoices.length, 1, 'فاتورة بخصم «abc» لازم تترفض');
console.log('PASS E190: خصم «٥٠» في فاتورة جديدة = 50 (مش صفر)، و«abc» مرفوض');
