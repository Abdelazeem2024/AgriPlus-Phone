/**
 * E189: الكاش اللي اتدفع فعلاً ما بيتغيّرش لما الخصم يتغيّر — القيمة المحاسبية بس.
 * مرتجع 2 بـ200 كاش ثم خصم 300 ⇒ المرتجع 140 والكاش 200 والرصيد 760 (كان 700 ⇒ ٦٠ جنيه ضاعت).
 */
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
// r53 (AGP-101ج): المسترد مايتعدّاش المحصَّل فعلاً — الفاتورة بقت محصَّلة ٢٠٠
await app.act(async () => {
  store.addCollection({ customerId: 'c1', customerName: 'عميل', invoiceId, amount: 200, date: '2026-12-02' });
});
await app.act(async () => {
  store.addReturn({ invoiceId, customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100, total: 200 }],
    total: 200, refundAmount: 200, date: '2026-12-03', notes: '' });
});
await app.act(async () => { store.updateInvoice(invoiceId, { discount: 300 }); });
const d = savedData();
assert.strictEqual(d.returns[0].total, 140, `قيمة المرتجع المحاسبية = 140، طلعت ${d.returns[0].total}`);
assert.strictEqual(Number(d.returns[0].refundAmount), 200, `الكاش المسترد ما يتغيّرش = 200، طلع ${d.returns[0].refundAmount}`);
const bal = buildCustomerStatement(d.customers[0], d, 'summary').balance;
assert.strictEqual(bal, 560, `الرصيد = 700 − 140 + 200 − 200 محصَّل = 560، طلع ${bal}`);
console.log('PASS E189: الخصم غيّر قيمة المرتجع لـ140 بس — الكاش 200 زي ما هو والرصيد 560 (بعد تحصيل 200)');
