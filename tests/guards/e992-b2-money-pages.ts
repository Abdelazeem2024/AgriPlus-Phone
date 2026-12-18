/**
 * B2 صفحات (M-010..M-017/M-023) + تعديل سعر سطر (M-011) بأرقام يدوية:
 * فاتورة ١٠×١٠٠ خصم ١٠٠ (صافي ٩٠٠) مسددة ٩٠٠ ومرتجع ٢ (١٨٠)؛ تعديل
 * السعر لـ٨٠ ⇒ صافي ٧٠٠، مرتجع معاد تسعيره ١٤٠، دفعة زيادة ٣٤٠،
 * ربح (٧٠٠−١٤٠)−(٥٠٠−١٠٠)=١٦٠.
 * كشف فترة: مُرحَّل ١٠٠ + مدين ٣٠٠ − دائن ١٥٠ = ختامي ٢٥٠.
 */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { setupDom, renderApp, makeData, STORAGE_KEY, savedData } from './lib/harness';
import Profits from '../../src/pages/Profits';
import Collections from '../../src/pages/Collections';

const read = (p: string) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const W = () => (globalThis as any);
const latin = (s: string) => s
  .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
  .replace(/[٬,]/g, '').replace(/٫/g, '.');

// ── M-010/M-023 وحدات ──
const utils: any = await import('../../src/lib/utils');
assert.ok(utils.formatCurrency(-5).startsWith('\u2066'), 'السالب معزول اتجاهيًا');
assert.ok(/دائن/.test(utils.formatBalance(-350.25)), 'رصيد سالب مكتوب دائن: ' + utils.formatBalance(-350.25));
assert.ok(/٣٥٠/.test(utils.formatBalance(-350.25)), 'والقيمة المطلقة ظاهرة');
assert.ok(/مدين/.test(utils.formatBalance(200)), 'الموجب مدين');
assert.ok(/مسدد/.test(utils.formatBalance(0)), 'الصفر مسدد');
const num: any = await import('../../src/components/NumberInput');
assert.strictEqual(num.isAmbiguousNumberText('1,500'), true, '«1,500» ملتبس بيترفض');
assert.strictEqual(Number(num.normalizeDigits('1,500.00')), 1500, '«1,500.00» = 1500');
assert.ok(/ملتبس — اكتب/.test(read('src/components/NumberInput.tsx')),
  'رسالة قصيرة واضحة');

// ── M-014 كشف فترة بأرقام ──
const statement: any = await import('../../src/lib/statement');
const cust = { id: 'c1', name: 'أحمد', phone: '0100', openingBalance: 100, openingBalanceDate: '2026-01-01', createdAt: '2026-01-01' };
const stData: any = {
  customers: [cust],
  invoices: [{ id: 'i1', number: 'INV-1', customerId: 'c1', customerName: 'أحمد', date: '2026-02-01',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 3, unitPrice: 100, total: 300 }],
    subtotal: 300, discount: 0, total: 300, createdAt: '2026-02-01' }],
  collections: [{ id: 'col1', customerId: 'c1', customerName: 'أحمد', amount: 150, date: '2026-02-02', createdAt: '2026-02-02' }],
  returns: []
};
const period = statement.customerPeriodStatement(
  statement.buildCustomerStatement(cust, stData, 'summary'),
  { fromDate: '2026-02-01', toDate: '2026-02-28' });
assert.strictEqual(period.opening, 100);
assert.strictEqual(period.totalDebit, 300);
assert.strictEqual(period.totalCredit, 150);
assert.strictEqual(period.balance, 250, '١٠٠+٣٠٠−١٥٠=٢٥٠');
assert.ok(/إجمالي الفترة/.test(read('src/pages/CustomerStatement.tsx')), 'صف إجماليات كشف العميل');
assert.ok(/هاتف العميل/.test(read('src/pages/CustomerStatement.tsx')), 'هاتف العميل على المطبوع');
assert.ok(/الفترة:/.test(read('src/pages/RepresentativeStatement.tsx')), 'فترة كشف المندوب على المطبوع');
assert.ok(/salesTotalsRow/.test(read('src/pages/Reports.tsx')), 'صف إجماليات تقرير المبيعات');

// ── M-012/M-013 مصدر الشاشتين ──
for (const f of ['src/pages/NewInvoice.tsx', 'src/pages/EditInvoice.tsx']) {
  const src = read(f);
  assert.ok(/discount-over-subtotal/.test(src), f + ' بيحذّر خصم أكبر من المجموع فورًا');
  assert.ok(/أكبر من صفر/.test(src), f + ' بيرفض سعر صفر فورًا');
}
assert.ok(/addUnitPrice/.test(read('src/pages/EditInvoice.tsx')), 'سعر إضافة سطر قابل للتعديل');

const now = '2026-01-01T00:00:00.000Z';
// ── M-011 + M-017 ──
setupDom({});
W().window.alert = () => {};
W().window.confirm = () => true;
W().localStorage.setItem(STORAGE_KEY, JSON.stringify(makeData({
  customers: [
    { id: 'c1', name: 'أحمد', phone: '0100123', openingBalance: 500, openingBalanceDate: '2026-01-01', status: 'active', createdAt: now, updatedAt: now },
    { id: 'c2', name: 'محمود', phone: '0101999', openingBalance: 0, status: 'active', createdAt: now, updatedAt: now }
  ],
  products: [{ id: 'p1', name: 'صنف', unit: 'عبوة', purchasePrice: 50, salePrice: 100, minStock: 0, currentStock: 8, category: 'insecticide', createdAt: now, updatedAt: now }],
  invoices: [{ id: 'inv-price', number: 'INV-P', customerId: 'c1', customerName: 'أحمد', date: '2026-01-02',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitPrice: 100, total: 1000,
      costAtSale: 50, knownCostTotal: 500, costSlices: [{ receiptId: 'r1', date: '2026-01-01', quantity: 10, unitCost: 50 }] }],
    subtotal: 1000, discount: 100, total: 900, paid: 0, notes: '', createdAt: now, updatedAt: now }],
  collections: [{ id: 'col-p', customerId: 'c1', customerName: 'أحمد', invoiceId: 'inv-price', amount: 900, date: '2026-01-02', createdAt: now }],
  returns: [{ id: 'ret-p', invoiceId: 'inv-price', customerId: 'c1', customerName: 'أحمد', date: '2026-01-03',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100, total: 200,
      costAtSale: 50, knownCostTotal: 100, costSlices: [{ receiptId: 'r1', date: '2026-01-01', quantity: 2, unitCost: 50 }] }],
    total: 180, totalCost: 100, refundAmount: 0, notes: '', createdAt: now }],
  inventoryLayers: [{ id: 'lay1', productId: 'p1', receiptId: 'r1', date: '2026-01-01', quantity: 2, unitCost: 50, createdAt: now }],
  savedAt: new Date().toISOString(), revision: 50, writeToken: 'seed2'
})));
W().React = await import('react');
let app = await renderApp(Collections);
const doc2 = W().document;
const openBtn = [...doc2.querySelectorAll('button')]
  .find((b: any) => /تحصيل/.test(b.textContent || ''));
assert.ok(openBtn, 'زر فتح التحصيل');
await app.act(async () => { openBtn.dispatchEvent(new (W().window.Event)('click', { bubbles: true })); });
const search = doc2.querySelector('[data-testid="collections-customer-search"]');
assert.ok(search, 'بحث منتقي العميل موجود');
const setter2 = Object.getOwnPropertyDescriptor(W().window.HTMLInputElement.prototype, 'value')!.set!;
await app.act(async () => {
  setter2.call(search, 'احمد');
  search.dispatchEvent(new (W().window.Event)('input', { bubbles: true }));
});
const options = [...doc2.querySelectorAll('option')].map((o: any) => o.textContent);
assert.ok(options.some((o: string) => /أحمد/.test(o)), '«احمد» لقى «أحمد»: ' + options.join('|'));
assert.ok(!options.some((o: string) => /محمود/.test(o)), 'ومحمود اتفلتر بره');

// تعديل سعر السطر من المتجر (نفس ما الشاشة بتبعته)
const ctx: any = app.ctx();
let saved: any;
await app.act(async () => {
  saved = ctx.updateInvoice('inv-price', {
    items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitPrice: 80, total: 800,
      costAtSale: 50, knownCostTotal: 500, costSlices: [{ receiptId: 'r1', date: '2026-01-01', quantity: 10, unitCost: 50 }] }],
    subtotal: 800, discount: 100, total: 700
  });
});
assert.strictEqual(saved, true, 'تعديل السعر اتحفظ');
const d = savedData();
const invAfter = d.invoices.find((i: any) => i.id === 'inv-price');
const retAfter = d.returns.find((r: any) => r.id === 'ret-p');
assert.strictEqual(invAfter.total, 700, 'صافي ٨٠٠−١٠٠=٧٠٠');
assert.strictEqual(retAfter.total, 140, `المرتجع اتعاد تسعيره ٢×٧٠=١٤٠ — طلع ${retAfter.total}`);
const ip: any = await import('../../src/lib/invoicePayments');
assert.strictEqual(ip.invoiceOverpaid(invAfter, d.collections, d.returns), 340,
  'دفعة زيادة ٩٠٠+١٤٠−٧٠٠=٣٤٠');
assert.strictEqual(ip.invoiceRemaining(invAfter, d.collections, d.returns), 0);
const profit: any = await import('../../src/lib/profit');
const pr = profit.computeProfit(d.invoices, d.returns, d.products);
assert.strictEqual(pr.netProfit, 160, `ربح صافي مبيعات ٥٦٠−صافي تكلفة ٤٠٠=١٦٠ — طلع ${pr.netProfit}`);
await app.unmount();

console.log('PASS E992: B2 pages — سعر سطر يعيد تسعير مرتجع (١٤٠) ودفعة زيادة ٣٤٠ وربح ١٦٠، كشف ٢٥٠، بحث تحصيلات مطبّع');
