/**
 * E193: مرتجع على دفعات — مجموع الإشعارات = صافي بند الفاتورة بالظبط.
 * 7×14.29 بخصم 0.03 (صافي 100.00): مرتجع 3 ثم 4 كان بيدّي 42.87 + 57.16 = 100.03.
 * و3×33.33 بخصم 0.49 (صافي 99.50): 1+1+1 لازم يساوي 99.50 مش 99.51.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
const now = '2026-12-13T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  representatives: [{ id: 'r1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف أ', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 10, salePrice: 14.29, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now },
             { id: 'p2', name: 'صنف ب', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 10, salePrice: 33.33, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();
const store = app.ctx() as any;
await app.act(async () => {
  store.addStockReceipt({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-01', notes: '',
    items: [{ productId: 'p1', productName: 'صنف أ', quantity: 7, unitCost: 10 }, { productId: 'p2', productName: 'صنف ب', quantity: 3, unitCost: 10 }] });
});
await app.act(async () => {
  store.addInvoice({ customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف أ', quantity: 7, unitPrice: 14.29, total: 100.03 }],
    subtotal: 100.03, discount: 0.03, total: 100, notes: '', date: '2026-12-02' });
});
const invA = savedData().invoices[0].id;
const ret = async (invoiceId: string, pid: string, name: string, qty: number, price: number, day: string) => {
  await app.act(async () => {
    store.addReturn({ invoiceId, customerId: 'c1', customerName: 'عميل',
      items: [{ productId: pid, productName: name, quantity: qty, unitPrice: price, total: qty * price }],
      total: qty * price, refundAmount: 0, date: day, notes: '' });
  });
  return Number(savedData().returns[savedData().returns.length - 1].total);
};
const a1 = await ret(invA, 'p1', 'صنف أ', 3, 14.29, '2026-12-03');
const a2 = await ret(invA, 'p1', 'صنف أ', 4, 14.29, '2026-12-04');
assert.strictEqual(Math.round((a1 + a2) * 100) / 100, 100, `3 ثم 4 لازم يجمعوا 100.00، جمعوا ${Math.round((a1 + a2) * 100) / 100}`);

await app.act(async () => {
  store.addInvoice({ customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p2', productName: 'صنف ب', quantity: 3, unitPrice: 33.33, total: 99.99 }],
    subtotal: 99.99, discount: 0.49, total: 99.5, notes: '', date: '2026-12-02' });
});
const invB = savedData().invoices[1].id;
const b1 = await ret(invB, 'p2', 'صنف ب', 1, 33.33, '2026-12-05');
const b2 = await ret(invB, 'p2', 'صنف ب', 1, 33.33, '2026-12-06');
const b3 = await ret(invB, 'p2', 'صنف ب', 1, 33.33, '2026-12-07');
assert.strictEqual(Math.round((b1 + b2 + b3) * 100) / 100, 99.5, `1+1+1 لازم يجمعوا 99.50، جمعوا ${Math.round((b1 + b2 + b3) * 100) / 100}`);
console.log(`PASS E193: مرتجع على دفعات بيقفل على صافي البند — ${a1}+${a2}=100.00 و${b1}+${b2}+${b3}=99.50`);
