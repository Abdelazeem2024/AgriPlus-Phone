/**
 * E24: المبلغ المسترد نقداً بيتسجل، وبيظهر في كشف الحساب، ورصيد المساعد
 * هو نفسه رصيد الكشف (دالة واحدة).
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { buildCustomerStatement, customerBalance } from '../../src/lib/statement';
import { understandAndExecute } from '../../src/lib/aiEngine';

const now = '2026-12-12T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{
    id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 10, salePrice: 20, minStock: 0, currentStock: 10, category: 'insecticide', notes: '', createdAt: now, updatedAt: now
  }],
  inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 10, unitCost: 10, receiptId: 'r1', date: '2026-01-01' }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();
await app.act(async () => {
  app.ctx().addInvoice({
    customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitPrice: 20, total: 100 }],
    subtotal: 100, discount: 0, total: 100, notes: '', date: '2026-12-01'
  }, 0);
});
const inv = savedData().invoices[0];
// r53 (AGP-101ج): المسترد مايتعدّاش المحصَّل فعلاً على الفاتورة — بنحصّل ٣٠ الأول
await app.act(async () => {
  app.ctx().addCollection({ customerId: 'c1', customerName: 'عميل', invoiceId: inv.id, amount: 30, date: '2026-12-01' });
});
await app.act(async () => {
  app.ctx().addReturn({
    invoiceId: inv.id, customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 20, total: 40 }],
    total: 40, refundAmount: 30, date: '2026-12-02', notes: ''
  });
});

const ret = savedData().returns[0];
assert.strictEqual(ret.refundAmount, 30, 'المبلغ المسترد اتسجل زي ما اتكتب');

// كشف الحساب: سطر استرداد نقدي، والرصيد = 100 − 40 + 30 − 30 محصَّل
const statement = buildCustomerStatement(savedData().customers[0], savedData(), 'summary');
const refundRow = statement.rows.find(r => r.desc.includes('استرداد نقدي'));
assert.ok(refundRow, 'الكشف فيه سطر استرداد نقدي');
assert.strictEqual(refundRow!.debit, 30, 'الاسترداد ظاهر كمدين بالقيمة اللي اتدفعت');
assert.strictEqual(statement.balance, 60, 'رصيد الكشف = 100 − 40 + 30 − 30 محصَّل');

// المساعد بيقول نفس الرقم بالظبط
const answer = understandAndExecute('رصيد العميل عميل كام', savedData());
assert.strictEqual(answer.understood, true, 'المساعد جاوب');
const money = (n: number) => n.toLocaleString('ar-EG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
assert.ok(answer.summary!.includes(money(60)), 'المساعد بيقول 60 زي الكشف: ' + answer.summary);
assert.strictEqual(customerBalance('c1', savedData()), 60, 'دالة الرصيد واحدة للاتنين');

// الاسترداد ما يزيدش عن إجمالي المرتجع
await app.act(async () => {
  app.ctx().addReturn({
    invoiceId: inv.id, customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 20, total: 20 }],
    total: 20, refundAmount: 500, date: '2026-12-03', notes: ''
  });
});
const last = savedData().returns[savedData().returns.length - 1];
assert.ok(last.refundAmount <= last.total, 'الاسترداد المحفوظ ما يزيدش عن إجمالي المرتجع');
await app.unmount();
console.log('PASS E24: الاسترداد النقدي مسجَّل وظاهر، ورصيد الكشف = رصيد المساعد');
