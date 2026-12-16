/**
 * E23: سؤال بدون فترة محددة ما يردّش بإجمالي كل التاريخ — يسأل «أي فترة؟».
 */
import assert from 'node:assert';
import { understandAndExecute } from '../../src/lib/aiEngine';

const inv = (id: string, total: number, date: string) => ({
  id, number: 'INV-' + id, customerId: 'c1', customerName: 'عميل',
  items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: total, total, costAtSale: 10 }],
  subtotal: total, discount: 0, total, notes: '', date, createdAt: date + 'T00:00:00.000Z', updatedAt: date + 'T00:00:00.000Z'
});
const data: any = {
  customers: [{ id: 'c1', name: 'عميل', phone: '', openingBalance: 0 }],
  products: [{ id: 'p1', name: 'صنف', purchasePrice: 10, salePrice: 20, currentStock: 100, minStock: 0 }],
  invoices: [inv('a', 500, '2026-01-05'), inv('b', 900, '2026-12-05')],
  returns: [], collections: [], stockReceipts: [], inventoryLayers: [], representativeReturns: [], payments: [],
  stockMovements: [], auditLogs: [], settings: {}, license: {}, trialStart: ''
};
const money = (n: number) => n.toLocaleString('ar-EG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

for (const q of ['المبيعات', 'إجمالي المبيعات', 'الربح', 'التحصيلات']) {
  const r = understandAndExecute(q, data);
  assert.strictEqual(r.understood, false, `«${q}»: مافيش إجابة بدون فترة`);
  assert.ok(r.needsClarification && r.needsClarification.includes('الفترة'), `«${q}»: بيسأل عن الفترة`);
  assert.ok(!r.summary, `«${q}»: مافيش رقم إجمالي مفتوح`);
  assert.ok(!r.stats || r.stats.length === 0, `«${q}»: مافيش أرقام معروضة`);
  assert.ok(!JSON.stringify(r).includes(money(1400)), `«${q}»: إجمالي كل التاريخ مش ظاهر`);
}

// لو المستخدم طلب كل الفترات صراحةً، بنجاوب
const all = understandAndExecute('مبيعات كل الفترات', data);
assert.strictEqual(all.understood, true, '«كل الفترات» الصريحة بتتجاوب');
assert.ok(all.summary!.includes(money(1400)), 'والمجموع صح: ' + all.summary);
console.log('PASS E23: بدون فترة بيسأل، و«كل الفترات» صريحة بتتجاوب');
