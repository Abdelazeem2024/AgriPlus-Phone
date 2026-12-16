/**
 * B3 مصفوفة عمليات×صفحات — رقم واحد من مصدر حساب واحد.
 * سيناريو متسلسل بأمثلة عددية:
 *  افتتاحي عميل ٥٠٠ + فاتورة ١٠٠٠ (تكلفة ٦٠٠) مسدد الآن ٤٠٠
 *  ← تحصيل موزع ٧٠٠ (افتتاحي ٥٠٠ + فاتورة ٢٠٠)
 *  ← مرتجع ٢٠٠ ← خصم ١٠٠ (الصافي ٩٠٠ والمرتجع يعاد تسعيره ١٨٠)
 *  ← حذف تحصيل ٧٠٠ ← دفعة مندوب ٣٠٠ ثم تعديل ٢٥٠ ثم حذف
 * كل خطوة تتقاس على: لوحة (مجاميع)، فواتير (متبقي)، كشف عميل/فترة،
 * مرتجعات، تحصيلات، مخزون وقيمته، أرباح، كشف مندوب، تصدير.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { customerBalance, buildCustomerStatement, customerLedger, customerPeriodStatement } from '../../src/lib/statement';
import { invoiceRemaining, invoicePaidTotal } from '../../src/lib/invoicePayments';
import { computeProfit } from '../../src/lib/profit';
import { repBalance } from '../../src/lib/repBalance';
import { valuationSummary } from '../../src/lib/stockValue';
import { activeReturns } from '../../src/lib/returns';
const storeMod: any = await import('../../src/db/storage');
const { stripSecretsForExport } = storeMod;

const now = '2026-12-15T00:00:00.000Z';
const r2 = (n: number) => Math.round(n * 100) / 100;
const seed = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 500, openingBalanceDate: '2026-11-01', createdAt: now, updatedAt: now }],
  representatives: [{ id: 'rp1', name: 'مندوب', phone: '', company: '', region: '', notes: '', active: true, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'يوريا', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'شيكارة', purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 100, category: 'fertilizer', notes: '', createdAt: now, updatedAt: now }],
  inventoryLayers: [{ id: 'L1', productId: 'p1', quantity: 100, unitCost: 60, receiptId: 'seed', date: '2026-11-01' }],
  stockReceipts: [{ id: 'rc1', representativeId: 'rp1', representativeName: 'مندوب', date: '2026-12-01', items: [{ productId: 'p1', productName: 'يوريا', quantity: 5, unitCost: 60 }], totalValue: 300, paidAmount: 0, notes: '', createdAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed) } });
storeMod.restoreMemoryCache(JSON.parse(JSON.stringify(seed)));
(globalThis as any).window.alert = () => {};
(globalThis as any).window.confirm = () => true;
const app = await renderApp();
const store = app.ctx() as any;

function check(label: string, exp: { balance: number; remaining: number; sales: number; collections: number; returns: number; profit: number; stock: number; stockValue: number }) {
  const d = savedData();
  const inv = d.invoices[0];
  assert.strictEqual(r2(customerBalance('c1', d)), exp.balance, `${label} | كشف عميل: الرصيد ${exp.balance} — طلع ${customerBalance('c1', d)}`);
  const ledger = customerLedger(d.customers[0], d);
  assert.ok(ledger.reconciles, `${label} | دفتر العميل يجمع: ${JSON.stringify(ledger)}`);
  const period = customerPeriodStatement(buildCustomerStatement(d.customers[0], d), { fromDate: '2026-12-01', toDate: '2026-12-31' });
  assert.strictEqual(r2(period.balance), exp.balance, `${label} | كشف فترة ينتهي لنفس الرصيد`);
  if (inv) assert.strictEqual(invoiceRemaining(inv, d.collections, d.returns), exp.remaining, `${label} | فواتير: المتبقي ${exp.remaining}`);
  // لوحة التحكم: نفس مجاميع الصفحة
  assert.strictEqual(r2(d.invoices.reduce((s: number, i: any) => s + i.total, 0)), exp.sales, `${label} | لوحة: إجمالي المبيعات ${exp.sales}`);
  assert.strictEqual(r2(d.collections.reduce((s: number, c: any) => s + c.amount, 0)), exp.collections, `${label} | لوحة/تحصيلات: الإجمالي ${exp.collections}`);
  assert.strictEqual(r2(activeReturns(d.returns).reduce((s: number, r: any) => s + r.total, 0)), exp.returns, `${label} | لوحة/مرتجعات: الإجمالي ${exp.returns}`);
  const profit = computeProfit(d.invoices, activeReturns(d.returns), d.products);
  assert.strictEqual(r2(profit.netProfit), exp.profit, `${label} | أرباح/تقارير: الصافي ${exp.profit} — طلع ${profit.netProfit}`);
  assert.strictEqual(d.products[0].currentStock, exp.stock, `${label} | مخزون: ${exp.stock}`);
  assert.strictEqual(r2(valuationSummary(d.products, d.inventoryLayers).value), exp.stockValue, `${label} | قيمة مخزون: ${exp.stockValue}`);
  if (inv) {
    const ex = stripSecretsForExport(JSON.parse(JSON.stringify(d))).invoices[0];
    assert.strictEqual(Number(ex.paid || 0), 0, `${label} | تصدير: paid ثابت ٠`);
    assert.strictEqual(Number(ex.remaining), exp.remaining, `${label} | تصدير: remaining = متبقي الشاشة`);
    assert.strictEqual(r2(invoicePaidTotal(inv, d.collections)), r2(exp.collections - d.collections.filter((c: any) => !c.invoiceId).reduce((s: number, c: any) => s + c.amount, 0)),
      `${label} | مدفوع الفاتورة = تحصيلاتها المرتبطة بس`);
  }
}

// ١) فاتورة ١٠٠٠ مسدد الآن ٤٠٠: رصيد ٥٠٠+١٠٠٠−٤٠٠=١١٠٠، متبقي ٦٠٠، ربح ٤٠٠، مخزون ٩٠×٦٠
await app.act(async () => {
  const ok = store.addInvoice({ customerId: 'c1', customerName: 'عميل', date: '2026-12-02', notes: '',
    items: [{ productId: 'p1', productName: 'يوريا', quantity: 10, unitPrice: 100, total: 1000 }],
    subtotal: 1000, discount: 0, total: 1000 } as any, 400);
  assert.strictEqual(ok, true, 'إنشاء الفاتورة ينجح');
});
check('فاتورة+مسدد الآن', { balance: 1100, remaining: 600, sales: 1000, collections: 400, returns: 0, profit: 400, stock: 90, stockValue: 5400 });

// ٢) تحصيل موزع ٧٠٠ = افتتاحي ٥٠٠ + فاتورة ٢٠٠: رصيد ٤٠٠، متبقي ٤٠٠
await app.act(async () => {
  assert.strictEqual(store.addCollection({ customerId: 'c1', customerName: 'عميل', amount: 700, date: '2026-12-03', notes: '' }), true);
});
check('تحصيل موزع', { balance: 400, remaining: 400, sales: 1000, collections: 1100, returns: 0, profit: 400, stock: 90, stockValue: 5400 });

// ٣) مرتجع وحدتين ٢٠٠: رصيد ٢٠٠، متبقي ٢٠٠، ربح ٣٢٠، مخزون ٩٢
const invId = savedData().invoices[0].id;
await app.act(async () => {
  const ok = store.addReturn({ invoiceId: invId, customerId: 'c1', customerName: 'عميل', date: '2026-12-04', notes: '',
    total: 200, refundAmount: 0,
    items: [{ productId: 'p1', productName: 'يوريا', quantity: 2, unitPrice: 100, total: 200 }] } as any);
  assert.strictEqual(ok, true, 'المرتجع ينجح');
});
check('مرتجع', { balance: 200, remaining: 200, sales: 1000, collections: 1100, returns: 200, profit: 320, stock: 92, stockValue: 5520 });

// ٤) خصم ١٠٠: صافي ٩٠٠، مرتجع ١٨٠، رصيد ١٢٠، متبقي ١٢٠، ربح ٢٤٠
await app.act(async () => {
  assert.strictEqual(store.updateInvoice(invId, { discount: 100 } as any), true, 'تعديل الخصم ينجح');
});
check('خصم بعد مرتجع', { balance: 120, remaining: 120, sales: 900, collections: 1100, returns: 180, profit: 240, stock: 92, stockValue: 5520 });

// ٥) حذف تحصيل ٧٠٠ (دفعته كلها): رصيد ٨٢٠، متبقي ٣٢٠، تحصيلات ٤٠٠
const batchRow = savedData().collections.find((c: any) => c.batchId);
await app.act(async () => {
  assert.strictEqual(store.deleteCollection(batchRow.id), true, 'حذف التحصيل الموزع ينجح');
});
check('حذف تحصيل', { balance: 820, remaining: 320, sales: 900, collections: 400, returns: 180, profit: 240, stock: 92, stockValue: 5520 });

// ٦) دفعة مندوب مربوطة ٣٠٠ ← تعديل ٢٥٠ ← حذف: paidAmount ورصيد المندوب يتحركوا معًا
let payId = '';
await app.act(async () => {
  assert.strictEqual(store.addPayment({ representativeId: 'rp1', representativeName: 'مندوب', amount: 300, date: '2026-12-05', notes: '', receiptId: 'rc1' } as any), true);
});
{
  const d = savedData(); payId = d.payments[0].id;
  assert.strictEqual(Number(d.stockReceipts[0].paidAmount), 300, 'دفعة مربوطة: paidAmount ٣٠٠');
  assert.strictEqual(repBalance(d, 'rp1').balance, 0, 'كشف مندوب: رصيد صفر');
  assert.strictEqual(repBalance(d, 'rp1').paid, 300, 'ومدفوع الكشف ٣٠٠ = paidAmount');
}
await app.act(async () => {
  assert.strictEqual(store.updatePayment(payId, { representativeId: 'rp1', representativeName: 'مندوب', amount: 250, date: '2026-12-05', notes: '', receiptId: 'rc1' } as any), true);
});
{
  const d = savedData();
  assert.strictEqual(Number(d.stockReceipts[0].paidAmount), 250, 'تعديل دفعة: paidAmount ٢٥٠');
  assert.strictEqual(repBalance(d, 'rp1').balance, 50, 'كشف مندوب: باقي ٥٠');
}
await app.act(async () => {
  assert.strictEqual(store.deletePayment(payId), true, 'حذف الدفعة ينجح');
});
{
  const d = savedData();
  assert.strictEqual(Number(d.stockReceipts[0].paidAmount), 0, 'حذف دفعة: paidAmount صفر');
  assert.strictEqual(repBalance(d, 'rp1').balance, 300, 'كشف مندوب: رصيد ٣٠٠');
  const del = (d.auditLogs || []).find((a: any) => a.action === 'delete' && a.entity === 'payment');
  assert.ok(del && Number(del.amount) === 250 && del.party === 'مندوب', 'تدقيق حذف الدفعة بالمبلغ والطرف');
}

// ٧) إلغاء المرتجع (كاش لم يُدفع): رصيد يرجع ١٠٠٠، متبقي ٥٠٠، ربح ٣٠٠، مخزون ٩٠
const retId = savedData().returns[0].id;
await app.act(async () => {
  const ok = store.cancelReturn(retId, 'إلغاء للاختبار', { cashReturned: true });
  assert.strictEqual(ok, true, 'إلغاء المرتجع ينجح');
});
check('إلغاء مرتجع', { balance: 1000, remaining: 500, sales: 900, collections: 400, returns: 0, profit: 300, stock: 90, stockValue: 5400 });

await app.unmount();
console.log('PASS B3-MATRIX: فاتورة/تحصيل/مرتجع/خصم/حذف تحصيل/دفعة مندوب/إلغاء مرتجع — لوحة وفواتير وكشف وفترة وتحصيلات ومرتجعات ومخزون وأرباح ومندوب وتصدير برقم واحد');
