/** E191: سقف التحصيل = الإجمالي − المرتجعات − المسدد (فاتورة 1000 · مرتجع 800 ⇒ أقصى تحصيل 200). */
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
    items: [{ productId: 'p1', productName: 'صنف', quantity: 20, unitCost: 60 }] });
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
await app.act(async () => {
  store.addCollection({ invoiceId, customerId: 'c1', customerName: 'عميل', amount: 1000, date: '2026-12-04', notes: '' });
});
let d = savedData();
assert.strictEqual((d.collections || []).length, 0, 'تحصيل 1000 على فاتورة صافيها 200 لازم يترفض');
await app.act(async () => {
  store.addCollection({ invoiceId, customerId: 'c1', customerName: 'عميل', amount: 200, date: '2026-12-04', notes: '' });
});
d = savedData();
assert.strictEqual((d.collections || []).length, 1, 'تحصيل 200 (الباقي بالظبط) لازم يعدّي');
console.log('PASS E191: تحصيل 1000 على فاتورة فيها مرتجع 800 اترفض، وتحصيل 200 عدّى');
