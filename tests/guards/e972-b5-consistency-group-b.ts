/**
 * E972 (B5 مجموعة B، دفعة 3): U-063/074/084/086/087/089/090/091/095/096
 * + وجهان: إلغاء مرتجع مختلط بعد استهلاك جزئي لطبقته، وربح فترة بتاريخ
 * المرتجع مع اتساق مجموع الفترات.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { computeProfit, profitValueLabel } from '../../src/lib/profit';
import { stockReportRows, negativeStockLabel } from '../../src/lib/stockValue';
import { buildCustomerStatement } from '../../src/lib/statement';
import { statementPeriod } from '../../src/lib/repBalance';
import { saleCostWarnings } from '../../src/lib/saleCostWarnings';
import { understandAndExecute } from '../../src/lib/aiEngine';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
const src = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

// ── U-096: المعروف ٤٠ لا ١٨٠، والمساعد نفس الرقم ──
{
  const inv: any = { id: 'i1', number: 'INV-1', date: '2026-12-01', customerId: 'c1', customerName: 'c',
    items: [
      { productId: 'p1', productName: 'k', quantity: 1, unitPrice: 60, total: 60, costAtSale: 20 },
      { productId: 'p2', productName: 'u', quantity: 1, unitPrice: 140, total: 140, costAtSale: null }
    ], subtotal: 200, discount: 0, total: 200 };
  const p = computeProfit([inv], [], [] as any);
  assert.strictEqual(p.knownProfit, 40, `knownProfit=${p.knownProfit}`);
  assert.ok(/المعروف 40\.00/.test(profitValueLabel(p, n => n.toFixed(2))));
  const data: any = makeData({ invoices: [inv],
    settings: { name: 'محل', phone: '', address: '', currency: 'ج.م', profitPassword: 'pbkdf2$seed' } });
  (await import('../../src/lib/profitGate')).unlockProfit(); // U-15
  const res: any = understandAndExecute('كام صافي الربح كل الفترات', data);
  assert.ok(/المعروف ٤٠|المعروف 40/.test(JSON.stringify(res)), JSON.stringify(res).slice(0, 300));
  // خصم: معروف 100/تكلفة60 + مجهول100، خصم100 على 200 => صافي معروف50 => خسارة معروفة -10
  const inv2: any = { ...inv, items: [
    { productId: 'p1', productName: 'k', quantity: 1, unitPrice: 100, total: 100, costAtSale: 60 },
    { productId: 'p2', productName: 'u', quantity: 1, unitPrice: 100, total: 100, costAtSale: null }
  ], subtotal: 200, discount: 100, total: 100 };
  assert.strictEqual(computeProfit([inv2], [], [] as any).knownProfit, -10);
}

// ── وجه ربح الفترة: مرتجع بتاريخه، ومجموع فترات منفصلة = الكل ──
{
  const sale: any = { id: 'i1', number: 'INV-1', date: '2026-11-15', items: [{ productId: 'p1', productName: 'x', quantity: 10, unitPrice: 100, total: 1000, costAtSale: 60 }], subtotal: 1000, discount: 0, total: 1000 };
  const ret: any = { id: 'r1', invoiceId: 'i1', date: '2026-12-05', items: [{ productId: 'p1', productName: 'x', quantity: 2, unitPrice: 100, total: 200, costAtSale: 60 }], total: 200 };
  const nov = computeProfit([sale], [], [] as any);
  const dec = computeProfit([], [ret], [] as any);
  const all = computeProfit([sale], [ret], [] as any);
  assert.strictEqual(nov.netProfit, 400);
  assert.strictEqual(dec.netProfit, -80, 'أثر المرتجع في فترة المرتجع لا فترة البيع');
  assert.strictEqual(nov.netProfit + dec.netProfit, all.netProfit, 'مجموع الفترات = الكل');
  // الشاشتان ترشحان بنفس القاعدة
  assert.ok(/filteredReturns = activeReturns\(data\.returns\)\.filter\(r =>/.test(src('src/pages/Profits.tsx')));
  assert.ok(/activeReturns\(data\.returns\)\.filter\(r => r\.date >= dateRange\.from/.test(src('src/lib/aiEngine.ts')));
}

// ── U-063: كل الوسوم معًا + وسم صريح لوحة/أصناف ──
{
  const rows = stockReportRows(
    [{ id: 'p1', name: 'x', currentStock: -2, minStock: 5, purchasePrice: 10, salePrice: 20 } as any],
    [{ id: 'l1', productId: 'p1', quantity: 3, unitCost: 10, receiptId: 'r', date: '2999-01-01' } as any]);
  for (const label of ['رصيد سالب', 'طبقات أكبر من الرصيد', 'مستقبلي', 'منخفض'])
    assert.ok(rows[0].status.includes(label), `status=${rows[0].status} missing ${label}`);
  assert.strictEqual(negativeStockLabel(-1), 'رصيد سالب — محتاج جرد');
  assert.strictEqual(negativeStockLabel(0), null);
  assert.ok(/negativeStockLabel/.test(src('src/pages/Dashboard.tsx')));
  assert.ok(/negativeStockLabel/.test(src('src/pages/Products.tsx')));
}

// ── U-074: مُرحَّل مجهول + جارئ بعد مجهول + بطاقات فترة ──
{
  const period: any = statementPeriod(
    [{ date: '2026-12-01', debit: 100, credit: 0, unknownQty: 2 },
     { date: '2026-12-05', debit: 0, credit: 50, unknownQty: 3 },
     { date: '2026-12-06', debit: 0, credit: 10, unknownQty: 0 }],
    { fromDate: '2026-12-03', toDate: '2026-12-31', allTimeBalance: 40, allTimeKnown: false });
  assert.strictEqual(period.openingKnown, false);
  assert.strictEqual(period.unknownBeforeQty, 2);
  assert.deepStrictEqual(period.periodRowsKnown, [false, false], 'الجارئ بعد مجهول لا يرجع رقمًا');
  assert.strictEqual(period.balanceKnown, false, 'مجهول مرتجع داخل الفترة يمنع الحكم');
  const page = src('src/pages/RepresentativeStatement.tsx');
  assert.ok(/periodLabel/.test(page) && /balanceKnownAfter/.test(page) && /openingKnown/.test(page));
}

// ── U-089/U-090: كشف عميل ──
{
  const cust: any = { id: 'c1', name: 'c', openingBalance: 0 };
  const st = buildCustomerStatement(cust, { customers: [cust],
    invoices: [{ id: 'i1', number: 'INV-9', customerId: 'c1', customerName: 'c', date: '2026-12-01',
      createdAt: '2026-12-15T10:00:00Z', items: [{ productId: 'p1', productName: 'x', quantity: 1, unitPrice: 100, total: 100 }],
      discount: 150, total: 0, overpaidGap: 20 }],
    collections: [{ id: 'col1', customerId: 'c1', customerName: 'c', invoiceId: 'i1', amount: 20,
      date: '2026-12-01', createdAt: '2026-12-02T09:00:00Z', notes: '' }],
    returns: [] }, 'detailed');
  assert.deepStrictEqual(st.rows.map(r => r.kind), ['invoice', 'discount', 'collection'],
    'مدين نفس اليوم قبل الدائن ولو تسجيل الفاتورة متأخرًا');
  assert.strictEqual(st.rows[0].debit, 100, 'الخصم التفصيلي مقيد بمجموع البنود');
  assert.strictEqual(st.rows[1].credit, 100);
  assert.strictEqual(st.balance, -20);
  assert.ok(/فاتورة INV-9/.test(st.rows[2].desc), st.rows[2].desc);
  assert.strictEqual((st.rows[0] as any).overpaidGap, 20);
  assert.ok(/الفاتورة \/ الدفعة/.test(src('src/pages/Collections.tsx')));
  assert.ok(/statement-overpaid-badge/.test(src('src/pages/CustomerStatement.tsx')));
}

// ── U-095: خصم يخسّر + costAtSale=0 + مختلط بلا تضخيم ──
{
  assert.ok(/بتضيع 10 جنيه على 1/.test(saleCostWarnings(
    [{ productId: 'p1', productName: 'x', quantity: 1, unitPrice: 100, costAtSale: 60 }],
    [] as any, { discount: 50, subtotal: 100 }) || ''));
  assert.ok(/غير معروفة على 1 وحدة/.test(saleCostWarnings(
    [{ productId: 'p1', productName: 'x', quantity: 1, unitPrice: 50, costAtSale: 0 }],
    [{ id: 'p1', purchasePrice: 80 }]) || ''));
  const mixed = saleCostWarnings(
    [{ productId: 'p1', productName: 'x', quantity: 10, unitPrice: 50, costAtSale: null, knownQty: 5, knownCostTotal: 300 }],
    [{ id: 'p1', purchasePrice: 80 }]) || '';
  assert.ok(/بتضيع 50 جنيه على 5/.test(mixed), mixed);
  assert.ok(!/بتضيع 100/.test(mixed));
}

// ── سلوك المتجر ──
const now = '2026-12-13T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  representatives: [{ id: 'r1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const alerts: string[] = [];
const confirms: string[] = [];
let confirmAnswer = true;
(globalThis as any).window.alert = (m: string) => alerts.push(String(m));
(globalThis as any).window.confirm = (m: string) => { confirms.push(String(m)); return confirmAnswer; };
const app = await renderApp();
const store: any = app.ctx();
const act = async (fn: () => any) => { let r: any; await app.act(async () => { r = fn(); }); return r; };

// استلام 10@60
await act(() => store.addStockReceipt({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-01', notes: '',
  items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 60 }] }));

// U-084: مسدد الآن بتاريخ أمس (بعد تاريخ الفاتورة) + U-086 مفتاح محفوظ
const invOk = await act(() => store.addInvoice(
  { customerId: 'c1', customerName: 'عميل', items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitPrice: 100, total: 500 }],
    subtotal: 500, discount: 0, total: 500, notes: '', date: '2026-12-10' },
  200, { requestId: 'req-inv-1', paidDate: '2026-12-11' }));
assert.strictEqual(invOk, true);
let d = savedData();
assert.strictEqual(d.collections[0].date, '2026-12-11', 'تاريخ الدفع الصريح لا اليوم');
assert.strictEqual(d.invoices[0].requestId, 'req-inv-1');
const invId = d.invoices[0].id;
// تكرار نفس المفتاح (كأنه بعد إعادة تشغيل: الفحص ضد المحفوظ)
alerts.length = 0;
const dupInv = await act(() => store.addInvoice(
  { customerId: 'c1', customerName: 'عميل', items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100 }],
    subtotal: 100, discount: 0, total: 100, notes: '', date: '2026-12-10' }, 0, { requestId: 'req-inv-1' }));
assert.strictEqual(dupInv, false);
assert.ok(alerts.some(a => /اتسجلت.*بالفعل/.test(a)));
assert.strictEqual(savedData().invoices.length, 1);

// U-095/U-087 مسار خفيف: خصم وحده يخسّر => تحذير، وإلغاؤه لا يحفظ؛
// ثم قبول + مسدد الآن بتاريخ صريح => تدقيق يسمي كل شيء
confirms.length = 0; confirmAnswer = false;
const lightCancel = await act(() => store.updateInvoice(invId,
  { items: d.invoices[0].items, discount: 250, notes: 'ملاحظة جديدة', date: '2026-12-10' }, { paidNow: 0 }));
assert.strictEqual(lightCancel, false, 'إلغاء تحذير الخصم الخاسر يوقف الحفظ');
assert.ok(confirms.some(c => /بيع بأقل من التكلفة/.test(c)), confirms.join(' | '));
assert.strictEqual(savedData().invoices[0].discount, 0);
confirmAnswer = true;
const lightOk = await act(() => store.updateInvoice(invId,
  { items: savedData().invoices[0].items, discount: 50, notes: 'ملاحظة جديدة', date: '2026-12-10' },
  { paidNow: 100, paidDate: '2026-12-12' }));
assert.strictEqual(lightOk, true);
d = savedData();
assert.strictEqual(d.collections[d.collections.length - 1].date, '2026-12-12');
const lightAudit = (d.auditLogs || []).find((l: any) => l.action === 'update' && l.entity === 'invoice');
assert.ok(lightAudit && /الإجمالي 500 ← 450/.test(lightAudit.details)
  && /الخصم 0 ← 50/.test(lightAudit.details)
  && /مسدد الآن 100 بتاريخ 2026-12-12/.test(lightAudit.details)
  && /الملاحظات اتغيّرت/.test(lightAudit.details), JSON.stringify(lightAudit));

// مرتجع 2 بكاش 50 + تنبيه تسعير بعد الحفظ فقط (U-091) + مفتاح محفوظ (U-086)
alerts.length = 0;
const retOk = await act(() => store.addReturn(
  { invoiceId: invId, customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100, total: 200 }],
    total: 200, refundAmount: 50, date: '2026-12-12', notes: '' }, { requestId: 'req-ret-1' }));
assert.strictEqual(retOk, true);
d = savedData();
const ret = d.returns[0];
assert.strictEqual(ret.requestId, 'req-ret-1');
assert.ok(ret.restoredLayerQtyByProduct && ret.restoredLayerQtyByProduct.p1 === 2,
  JSON.stringify(ret.restoredLayerQtyByProduct));
assert.ok(alerts.some(a => /اتسجل واتسعّر/.test(a)), alerts.join(' | '));
alerts.length = 0;
const dupRet = await act(() => store.addReturn(
  { invoiceId: invId, customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100 }],
    total: 100, refundAmount: 0, date: '2026-12-12', notes: '' }, { requestId: 'req-ret-1' }));
assert.strictEqual(dupRet, false, 'تكرار مرتجع لا يرجع نجاحًا صامتًا');
assert.ok(alerts.some(a => /اتسجل.*بالفعل/.test(a)));
assert.strictEqual(savedData().returns.length, 1);

// وجه الإلغاء: بيع 1 من طبقة المرتجع (FIFO: تاريخها تاريخ الفاتورة الأقدم)
// ثم استلام جديد يغطي الكمية، فالإلغاء ممنوع بدل تبديل الطبقات
await act(() => store.addInvoice(
  { customerId: 'c1', customerName: 'عميل', items: [{ productId: 'p1', productName: 'صنف', quantity: 6, unitPrice: 100, total: 600 }],
    subtotal: 600, discount: 0, total: 600, notes: '', date: '2026-12-13' }, 0, { requestId: 'req-inv-2' }));
await act(() => store.addStockReceipt({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-13', notes: '',
  items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 80 }] }));
alerts.length = 0;
const cancelBlocked = await act(() => store.cancelReturn(ret.id, 'سبب', { cashReturned: false }));
assert.strictEqual(cancelBlocked, false, 'إلغاء بعد استهلاك جزئي لطبقة المرتجع ممنوع');
assert.ok(alerts.some(a => /اتباع بعد المرتجع/.test(a) && /فاتورة بيع جديدة/.test(a)), alerts.join(' | '));
assert.ok(!savedData().returns[0].cancelledAt);

// U-086 غلاف: إلغاء حذف تحصيل لا يحجب إعادة المحاولة
{
  const colId = savedData().collections[0].id;
  confirmAnswer = false;
  const cancelled = await act(() => store.deleteCollection(colId));
  assert.strictEqual(cancelled, false);
  confirmAnswer = true; alerts.length = 0;
  const retried = await act(() => store.deleteCollection(colId));
  assert.strictEqual(retried, true, 'إعادة بعد إلغاء لا تُحجب برسالة اتسجلت');
  assert.ok(!alerts.some(a => /اتسجلت مرة واحدة/.test(a)), alerts.join(' | '));
}

// U-087 حذف تحصيل له تدقيق بمبلغ وطرف واتجاه وتاريخ أثر
{
  const row = (savedData().auditLogs || []).find((l: any) => l.action === 'delete' && l.entity === 'collection');
  assert.ok(row && row.amount === 200 && row.direction === 'out' && row.effectDate === '2026-12-11',
    JSON.stringify(row));
}

// U-091 نص فشل الحفظ لا يدّعي الذاكرة
assert.ok(!/التغيير في الذاكرة بس/.test(src('src/store/AppContext.tsx')));
assert.ok(/رجعنا لآخر حالة محفوظة/.test(src('src/store/AppContext.tsx')));

await app.unmount();
console.log('PASS E972 B5-B: U-063/074/084/086/087/089/090/091/095/096 + وجهَا الإلغاء المختلط وربح الفترة');
