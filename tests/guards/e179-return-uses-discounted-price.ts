/**
 * E179: المرتجع بيتقيّم بالسعر اللي العميل دفعه فعلاً — الخصم بيتوزّع على البنود.
 *
 * العيب اللي اتقاس (مراجعة مستقلة، ١٣ ديسمبر): تسعير المرتجع كان بياخد
 * `unitPrice` الأصلي من الفاتورة ويتجاهل `discount`. فاتورة 2×100 بخصم 30
 * العميل دفع فيها 170، ومرتجع وحدة كان بيتقيّم 100 ⇒ إشعار دائن أكبر من
 * اللي دفعه، والرصيد والربح بيتحركوا بالغلط.
 *
 * بعد الإصلاح: الخصم بيتوزّع بنسبة قيمة كل بند، والمرتجع بياخد نصيب الصنف
 * بعد الخصم (85)، وأثر الربح 25 مش 40.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { computeProfit } from '../../src/lib/profit';
import { buildCustomerStatement } from '../../src/lib/statement';
import { priceReturnItems } from '../../src/lib/returnPricing';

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
    items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitCost: 60 }] });
});
await app.act(async () => {
  store.addInvoice({ customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100, total: 200 }],
    subtotal: 200, discount: 30, total: 170, notes: '', date: '2026-12-02' });
});
let d = savedData();
const invoice = d.invoices[0];
assert.strictEqual(invoice.total, 170, 'الفاتورة: 2×100 بخصم 30 = 170');

const priced = priceReturnItems([{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100 } as any], invoice);
assert.strictEqual(priced.pricedItems[0].unitPrice, 85, `سعر وحدة المرتجع بعد توزيع الخصم = 85، طلع ${priced.pricedItems[0].unitPrice}`);
assert.strictEqual(priced.total, 85, `إجمالي المرتجع = 85، طلع ${priced.total}`);

await app.act(async () => {
  store.addReturn({ invoiceId: invoice.id, customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100 }],
    total: 100, refundAmount: 0, date: '2026-12-03', notes: '' });
});
d = savedData();
const ret = d.returns[0];
assert.strictEqual(ret.total, 85, `المرتجع المحفوظ = 85، طلع ${ret.total}`);

const st = buildCustomerStatement(d.customers[0], d, 'summary');
assert.strictEqual(st.balance, 85, `رصيد العميل بعد المرتجع = 85، طلع ${st.balance}`);

const pr = computeProfit(d.invoices, d.returns, d.products);
assert.strictEqual(pr.returnsTotal, 85, `إجمالي المرتجعات في الربح = 85، طلع ${pr.returnsTotal}`);
assert.strictEqual(pr.netProfit, 25, `صافي الربح بعد المرتجع = 25 (مش 40)، طلع ${pr.netProfit}`);

console.log(`PASS E179: فاتورة 2×100 بخصم 30 ⇒ وحدة المرتجع 85 (مش 100)، الرصيد 85، وأثر الربح 25 مش 40`);
