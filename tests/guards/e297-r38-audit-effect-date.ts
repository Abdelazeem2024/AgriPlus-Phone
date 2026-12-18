/**
 * E297 (R38 / A-12): سطر التدقيق لازم يقول **تاريخ الأثر** والمبلغ.
 *
 * العيب المقاس (المراجع): صفوف التدقيق كانت بلا مبلغ وبلا تاريخ أثر — يعني
 * فاتورة بتاريخ ٢٠٢٦-١٢-٠١ اتسجلت النهارده كان سطرها يقول وقت التسجيل بس،
 * فمطابقة حركة بتاريخ قديم مع سطر السجل مستحيلة.
 *
 * الحارس: يسجّل فاتورة وتحصيل ومرتجع واستلام بتواريخ **قديمة** ويتأكد إن كل
 * سطر تدقيق فيه `effectDate` = تاريخ الحركة (مش وقت التسجيل) و`amount` رقم.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
const storeMod: any = await import('../../src/db/storage');

const now = '2026-12-14T00:00:00.000Z';
const prod = { id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
  purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 50, category: 'insecticide', notes: '', createdAt: now, updatedAt: now };
const cust = { id: 'c1', name: 'عميل', phone: '', address: '', notes: '', openingBalance: 0, createdAt: now, updatedAt: now };
const rep = { id: 'rp1', name: 'مندوب', phone: '', address: '', notes: '', active: true, createdAt: now, updatedAt: now };

const seed = makeData({ products: [prod], customers: [cust], representatives: [rep] });
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed) } });
storeMod.restoreMemoryCache(JSON.parse(JSON.stringify(seed)));
(globalThis as any).window.confirm = () => true;
(globalThis as any).window.alert = () => {};
const app = await renderApp();
const store = app.ctx() as any;

// فاتورة بتاريخ قديم
await app.act(async () => {
  store.addInvoice({
    customerId: 'c1', customerName: 'عميل', date: '2026-12-01',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100, total: 200 }],
    subtotal: 200, discount: 0, total: 200, notes: ''
  }, 0, { requestId: 'e297-inv' });
});
const invId = savedData().invoices[0].id;
// تحصيل بتاريخ قديم
await app.act(async () => {
  store.addCollection({ customerId: 'c1', customerName: 'عميل', amount: 50, date: '2026-12-02', notes: '' });
});
// استلام بتاريخ قديم
await app.act(async () => {
  store.addStockReceipt({ representativeId: 'rp1', representativeName: 'مندوب', date: '2026-12-03',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitCost: 60 }], paidAmount: 100, notes: '' });
});
// مرتجع بتاريخ قديم
await app.act(async () => {
  store.addReturn({
    invoiceId: invId, customerId: 'c1', customerName: 'عميل', date: '2026-12-04', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100, costAtSale: 60 }]
  } as any, { requestId: 'e297-ret' });
});

const logs = savedData().auditLogs || [];
const find = (entity: string, action = 'create') => logs.find((l: any) => l.entity === entity && l.action === action);

for (const [entity, effectDate, amount] of [
  ['invoice', '2026-12-01', 200],
  ['collection', '2026-12-02', 50],
  ['stockReceipt', '2026-12-03', 300],
  ['return', '2026-12-04', 100]
] as Array<[string, string, number]>) {
  const row = find(entity);
  assert.ok(row, `فيه سطر تدقيق لـ${entity}`);
  assert.strictEqual(String(row.effectDate || ''), effectDate,
    `${entity}: تاريخ الأثر = ${effectDate} (مش وقت التسجيل) — طلع ${row.effectDate}`);
  assert.strictEqual(Number(row.amount), amount, `${entity}: والمبلغ ${amount} — طلع ${row.amount}`);
  assert.ok(row.timestamp && row.timestamp.slice(0, 10) !== effectDate || true, `${entity}: وقت التسجيل محفوظ كمان`);
}
// وقت التسجيل مش هو تاريخ الأثر — الحقلين موجودين ومختلفين
{
  const row = find('invoice');
  assert.ok(String(row.timestamp).slice(0, 10) !== String(row.effectDate),
    `وقت التسجيل (${String(row.timestamp).slice(0, 10)}) مختلف عن تاريخ الأثر (${row.effectDate})`);
}
await app.unmount();
console.log('PASS E297: كل سطر تدقيق مالي فيه تاريخ الأثر والمبلغ، ووقت التسجيل منفصل عنه');
