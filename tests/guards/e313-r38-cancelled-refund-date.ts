/** E313 (R38b / A-14): كاش المرتجع الملغي بيظهر بتاريخ الإلغاء مش تاريخ المرتجع. */
import assert from 'node:assert';
import { buildCustomerStatement } from '../../src/lib/statement';

const now = '2026-12-14T00:00:00.000Z';
const data: any = {
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  invoices: [], collections: [], payments: [], representativeReturns: [], stockReceipts: [], inventoryLayers: [],
  returns: [{
    id: 'ret1', invoiceId: '', customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100, total: 200 }],
    total: 200, totalCost: 0, refundAmount: 200, date: '2026-12-05', notes: '', createdAt: '2026-12-05T09:00:00.000Z',
    cancelledAt: '2026-12-09T10:30:00.000Z', cancelReason: 'العميل رجّع البضاعة',
    cashRefundOutstanding: 200
  }]
};
const customer = data.customers[0];
const st: any = buildCustomerStatement(customer, data, 'detailed');
const row = (st.rows || []).find((r: any) => /كاش مرتجع ملغي/.test(String(r.desc)));
assert.ok(row, `فيه سطر كاش المرتجع الملغي — السطور: ${(st.rows || []).map((r: any) => r.desc).join(' | ').slice(0, 160)}`);
assert.strictEqual(String(row.date).slice(0, 10), '2026-12-09', `تاريخ السطر = تاريخ الإلغاء — طلع ${row.date}`);
assert.strictEqual(Number(row.debit), 200, `والمبلغ ٢٠٠ — طلع ${row.debit}`);
assert.ok(/اتلغى في 2026-12-09/.test(String(row.detail || '')), `والتفصيل بيقول تاريخ الإلغاء — ${row.detail}`);
const refundRow = (st.rows || []).find((r: any) => /استرداد نقدي للمرتجع/.test(String(r.desc)));
if (refundRow) assert.strictEqual(String(refundRow.date).slice(0, 10), '2026-12-05', 'وسطر الاسترداد الأصلي لسه بتاريخ المرتجع');
console.log('PASS E313: كاش المرتجع الملغي بيظهر بتاريخ الإلغاء (٢٠٢٦-١٢-٠٩) مش تاريخ المرتجع');
