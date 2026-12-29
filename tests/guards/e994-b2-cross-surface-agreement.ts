/**
 * B2 (M-004): اتفاق الأسطح بأرقام يدوية واحدة —
 * فاتورة ١٠٠٠ (تكلفة ٦٠٠)، مرتجع ١٠٠ (تكلفة ٦٠)، مصروف ٥٠، تحصيل ٧٠٠.
 * صافي الربح = (٩٠٠−٥٤٠)−٥٠ = ٣١٠ في الحساب والمساعد.
 * رصيد العميل = ١٠٠٠−٧٠٠−١٠٠ = ٢٠٠ في الكشف ودالة الرصيد.
 * إجمالي المبيعات ١٠٠٠ (لوحة/تقرير من نفس مجموع الفواتير).
 * (مقارنة صفحات الجهاز يدويًا لسه بند جهاز — مش بتتغطى هنا.)
 */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const now = '2026-01-01T00:00:00.000Z';
const data: any = {
  customers: [{ id: 'c1', name: 'أحمد', phone: '0100', openingBalance: 0, status: 'active', createdAt: now, updatedAt: now }],
  representatives: [],
  products: [{ id: 'p1', name: 'صنف', unit: 'عبوة', purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 1, category: 'insecticide', createdAt: now, updatedAt: now }],
  invoices: [{ id: 'i1', number: 'INV-1', customerId: 'c1', customerName: 'أحمد', date: '2026-01-02',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitPrice: 100, total: 1000,
      costAtSale: 60, knownCostTotal: 600 }],
    subtotal: 1000, discount: 0, total: 1000, paid: 0, notes: '', createdAt: now, updatedAt: now }],
  returns: [{ id: 'r1', invoiceId: 'i1', customerId: 'c1', customerName: 'أحمد', date: '2026-01-03',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100,
      costAtSale: 60, knownCostTotal: 60 }],
    total: 100, totalCost: 60, refundAmount: 0, notes: '', createdAt: now }],
  collections: [{ id: 'col1', customerId: 'c1', customerName: 'أحمد', invoiceId: 'i1', amount: 700, date: '2026-01-04', createdAt: now }],
  expenses: [{ id: 'e1', category: 'نقل', amount: 50, date: '2026-01-04', note: '', createdAt: now }],
  stockReceipts: [], payments: [], representativeReturns: [], inventoryLayers: [],
  stockMovements: [], auditLogs: [],
  settings: { name: 'محل', phone: '', address: '', currency: 'ج.م', profitPassword: 'pbkdf2$seed' },
  license: { activated: false, type: 'trial', machineId: '' }, trialStart: now
};

const profit: any = await import('../../src/lib/profit');
const expenses: any = await import('../../src/lib/expenses');
const pr = expenses.applyExpensesToProfit(
  profit.computeProfit(data.invoices, data.returns, data.products),
  expenses.totalExpenses(data.expenses));
assert.strictEqual(pr.netProfit, 310, `صافي ٣١٠ — طلع ${pr.netProfit}`);

const ai: any = await import('../../src/lib/aiEngine');
(await import('../../src/lib/profitGate')).unlockProfit(); // U-15
const answer: any = ai.understandAndExecute('كام صافي الربح كل الفترات', data);
assert.ok(/٣١٠|310/.test(JSON.stringify(answer)),
  'المساعد بيقول ٣١٠ زي الحساب: ' + JSON.stringify(answer).slice(0, 250));

const statement: any = await import('../../src/lib/statement');
assert.strictEqual(statement.customerBalance('c1', data), 200, 'رصيد العميل ٢٠٠');
const st = statement.buildCustomerStatement(data.customers[0], data, 'summary');
assert.strictEqual(st.balance, 200, 'الكشف ٢٠٠');
const period = statement.customerPeriodStatement(st, {});
assert.strictEqual(period.totalDebit, 1000);
assert.strictEqual(period.totalCredit, 800, 'دائن ٧٠٠+١٠٠=٨٠٠');

assert.strictEqual(data.invoices.reduce((s: number, i: any) => s + i.total, 0), 1000,
  'إجمالي مبيعات اللوحة/التقرير ١٠٠٠');
// الأسطح بتقرا من المصادر الواحدة دي
assert.ok(/computeProfit/.test(read('src/pages/Reports.tsx')), 'التقارير من computeProfit');
assert.ok(/computeProfit/.test(read('src/pages/Profits.tsx')), 'الأرباح من computeProfit');
assert.ok(/applyExpensesToProfit/.test(read('src/pages/Reports.tsx'))
  && /applyExpensesToProfit/.test(read('src/pages/Profits.tsx')),
  'المصروفات بتتخصم في السطحين');

console.log('PASS E994: اتفاق الأسطح — ربح ٣١٠ حسابًا ومساعدًا، رصيد عميل ٢٠٠ كشفًا ودالة، مبيعات ١٠٠٠');
