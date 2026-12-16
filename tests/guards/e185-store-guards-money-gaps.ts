/**
 * E185: فجوات المتجر — كل واحدة كانت بتتقبل وبتسجّل فلوس غلط، ودلوقتي مرفوضة برسالة.
 *
 *  ١) مرتجع بسطرين لنفس الصنف (2+2) على فاتورة 2 وحدة ⇒ إشعار 400 على فاتورة 200.
 *  ٢) مرتجع على فاتورة عميل تاني ⇒ بيتحفظ على العميل التاني.
 *  ٣) تحصيل 5000 مربوط بفاتورة 100 ⇒ مسدد 5000 ومتبقي 0.
 *  ٤) خصم «٥٠» كنص ⇒ بيتسجّل صفر بصمت.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-13T00:00:00.000Z';
const seeded = makeData({
  customers: [
    { id: 'c1', name: 'عميل أ', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now },
    { id: 'c2', name: 'عميل ب', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }
  ],
  representatives: [{ id: 'r1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();
const store = app.ctx() as any;

await app.act(async () => {
  store.addStockReceipt({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-01', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 20, unitCost: 60 }] });
});
await app.act(async () => {
  store.addInvoice({ customerId: 'c1', customerName: 'عميل أ',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100, total: 200 }],
    subtotal: 200, discount: 0, total: 200, notes: '', date: '2026-12-02' });
});
const invoice = savedData().invoices[0];

await app.act(async () => {
  store.addReturn({ invoiceId: invoice.id, customerId: 'c1', customerName: 'عميل أ',
    items: [
      { productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100, total: 200 },
      { productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100, total: 200 }
    ], total: 400, refundAmount: 0, date: '2026-12-03', notes: '' });
});
let d = savedData();
assert.strictEqual((d.returns || []).length, 0, `مرتجع 2+2 على فاتورة 2 لازم يترفض، اتسجل ${(d.returns || []).length} مرتجع`);

await app.act(async () => {
  store.addReturn({ invoiceId: invoice.id, customerId: 'c2', customerName: 'عميل ب',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100 }],
    total: 100, refundAmount: 0, date: '2026-12-03', notes: '' });
});
d = savedData();
assert.strictEqual((d.returns || []).length, 0, 'مرتجع على عميل تاني لازم يترفض');

await app.act(async () => {
  store.addCollection({ invoiceId: invoice.id, customerId: 'c1', customerName: 'عميل أ',
    amount: 5000, date: '2026-12-04', notes: '' });
});
d = savedData();
assert.strictEqual((d.collections || []).length, 0, 'تحصيل 5000 على فاتورة 200 لازم يترفض');
assert.strictEqual(Number(d.invoices[0].paid || 0), 0, 'الفاتورة ما اتغيّرتش');

await app.act(async () => { store.updateInvoice(invoice.id, { discount: '٥٠' }); });
d = savedData();
assert.strictEqual(Number(d.invoices[0].discount), 50, `خصم «٥٠» عربي لازم يتسجّل 50، طلع ${d.invoices[0].discount}`);
assert.strictEqual(Number(d.invoices[0].total), 150, `صافي الفاتورة بعد الخصم = 150، طلع ${d.invoices[0].total}`);
await app.act(async () => { store.updateInvoice(invoice.id, { discount: 'abc' }); });
d = savedData();
assert.strictEqual(Number(d.invoices[0].discount), 50, `خصم «abc» لازم يترفض والخصم يفضل 50، طلع ${d.invoices[0].discount}`);

console.log('PASS E185: مرتجع 2+2 مرفوض · مرتجع عميل تاني مرفوض · تحصيل 5000 على فاتورة 200 مرفوض · خصم «٥٠» = 50 (مش صفر) و«abc» مرفوض');
