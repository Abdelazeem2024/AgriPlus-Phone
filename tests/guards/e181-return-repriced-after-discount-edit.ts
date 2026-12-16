/**
 * E181: تعديل خصم فاتورة عليها مرتجع ⇒ المرتجع يتسعّر تاني.
 *
 * العيب اللي اتقاس (مراجعة مستقلة، ١٣ ديسمبر): فاتورة 10×100=1000، مرتجع 2=200،
 * بعدين الخصم اتغيّر لـ300 (الصافي 700). المرتجع فضل 200 (سعر قبل الخصم)،
 * فطلع الرصيد 500 بدل 560 والربح 20 بدل 80 — فرق 60 جنيه في حساب العميل.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { buildCustomerStatement } from '../../src/lib/statement';
import { computeProfit } from '../../src/lib/profit';
import { activeReturns } from '../../src/lib/returns';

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
    items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100, total: 200 }],
    total: 200, refundAmount: 0, date: '2026-12-03', notes: '' });
});
let d = savedData();
assert.strictEqual(d.returns[0].total, 200, 'المرتجع قبل تعديل الخصم = 200');

// تعديل الخصم لـ300 ⇒ صافي الفاتورة 700 ⇒ سعر الوحدة الفعلي 70
await app.act(async () => { store.updateInvoice(invoiceId, { discount: 300 }); });
d = savedData();
assert.strictEqual(d.invoices[0].total, 700, 'صافي الفاتورة بعد الخصم = 700');
assert.strictEqual(d.returns[0].total, 140, `المرتجع لازم يتسعّر تاني: 2×70 = 140، طلع ${d.returns[0].total}`);
const balance = buildCustomerStatement(d.customers[0], d, 'summary').balance;
assert.strictEqual(balance, 560, `رصيد العميل = 700 − 140 = 560، طلع ${balance}`);
const pr = computeProfit(d.invoices, activeReturns(d.returns), d.products);
assert.strictEqual(pr.netProfit, 80, `صافي الربح = 80، طلع ${pr.netProfit}`);

console.log(`PASS E181: تعديل الخصم لـ700 أعاد تسعير المرتجع 200 ⇒ 140، والرصيد 560 والربح 80 (كان 200 / 500 / 20)`);
