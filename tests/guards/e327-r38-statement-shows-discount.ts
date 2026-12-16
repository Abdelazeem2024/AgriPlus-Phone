/**
 * E327 (R38b / A-22): الكشف التفصيلي بيعرض الخصم كسطر، والأصناف بتجمع على
 * الإجمالي — والرصيد النهائي زي الكشف المختصر بالظبط.
 * العيب على r38: الكشف كان بيعرض صافي الفاتورة بس، فسطر الخصم غايب والأرقام
 * مش بتتجمع.
 */
import assert from 'node:assert';
import { buildCustomerStatement } from '../../src/lib/statement';

const customer = { id: 'c1', openingBalance: 0 };
const data: any = {
  invoices: [{
    id: 'i1', number: 'INV-0001', customerId: 'c1', customerName: 'عميل', date: '2026-12-01',
    createdAt: '2026-12-01T10:00:00.000Z',
    items: [{ productId: 'p1', productName: 'مبيد', quantity: 2, unitPrice: 100, total: 200 }],
    discount: 30, total: 170
  }],
  collections: [],
  returns: []
};

const detailed = buildCustomerStatement(customer, data, 'detailed');
const summary = buildCustomerStatement(customer, data, 'summary');

const discountRow = detailed.rows.find(r => /خصم/.test(r.desc));
assert.ok(discountRow, `سطر الخصم ظاهر في التفصيلي — السطور: ${detailed.rows.map(r => r.desc).join(' / ')}`);
assert.strictEqual(discountRow!.credit, 30, 'الخصم دائن بقيمته');
const invoiceRow = detailed.rows.find(r => /فاتورة/.test(r.desc))!;
assert.strictEqual(invoiceRow.debit, 200, `مدين الفاتورة = قيمة الأصناف قبل الخصم — طلع ${invoiceRow.debit}`);

assert.strictEqual(detailed.balance, 170, `رصيد التفصيلي 170 — طلع ${detailed.balance}`);
assert.strictEqual(summary.balance, 170, `رصيد المختصر 170 — طلع ${summary.balance}`);
assert.strictEqual(detailed.balance, summary.balance, 'الشكلين بيعطوا نفس الرصيد');
assert.ok(!summary.rows.some(r => /خصم/.test(r.desc)), 'المختصر بيفضل مختصر (مفيش سطر خصم)');

const noDisc = buildCustomerStatement(customer, { ...data, invoices: [{ ...data.invoices[0], discount: 0, total: 200 }] }, 'detailed');
assert.ok(!noDisc.rows.some(r => /خصم/.test(r.desc)), 'فاتورة بلا خصم مالهاش سطر خصم');
assert.strictEqual(noDisc.balance, 200, 'رصيدها 200');
console.log('PASS E327: الكشف التفصيلي بيعرض الخصم، والأرقام بتتجمع على الإجمالي');
