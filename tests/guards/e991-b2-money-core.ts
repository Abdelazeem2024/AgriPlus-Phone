/**
 * B2 (M-001/M-002/M-003/M-006/M-008/M-009/M-019/M-020/M-021/M-022):
 * أرقام محسوبة يدويًا على المتجر الحقيقي.
 * M-001: استلام ٥ مجهول، بيع ٤×٣٠، مرتجع ١، تصحيح ٢٠ ⇒ رف ٢×٢٠=٤٠
 *        ومجهول صفر، وبيع لاحق للمرتجعة ربحه معروف.
 * M-008: A‏٥×١٠ (١/١) + B‏٥×٢٠ (٢/١)، بيع ٥×٣٠ (٣/١) تكلفته ٥٠، نقل A
 *        إلى ١٥/٣ ⇒ تكلفة البيع ١٠٠ والرف ٥×١٠=٥٠ (المجموع ١٥٠=المشتريات).
 * M-022: فاتورة ١٠٠٠ مسددة ١٠٠٠ ومرتجع ٢٠٠ ⇒ دفعة زيادة ٢٠٠ في الحقل
 *        والمحسوب والكشف.
 * M-009: استلام ٦٠٠ مدفوع ٢٠٠ بلا صف + دفعة ١٠٠ ⇒ رصيد المندوب ٣٠٠.
 */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { setupDom, renderApp, makeData, STORAGE_KEY, savedData } from './lib/harness';

const read = (p: string) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
setupDom({});
const W = () => (globalThis as any);
const alerts: string[] = [];
const confirms: string[] = [];
W().window.alert = (m: string) => { alerts.push(String(m)); };
W().window.confirm = (m: string) => { confirms.push(String(m)); return true; };

const seed = makeData({
  customers: [
    { id: 'c1', name: 'أحمد', phone: '0100', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: '2026-01-01', updatedAt: '2026-01-01' },
    { id: 'c2', name: 'محمود', phone: '0101', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: '2026-01-01', updatedAt: '2026-01-01' }
  ],
  representatives: [{ id: 'rep1', name: 'مندوب', phone: '0111', company: '', region: '', notes: '', active: true, createdAt: '2026-01-01', updatedAt: '2026-01-01' }],
  products: ['p1', 'p2', 'p3', 'p4'].map(id => ({
    id, name: 'صنف ' + id, tradeName: '', activeIngredient: '', concentration: '', company: '',
    unit: 'عبوة', purchasePrice: 0, salePrice: 30, minStock: 0, currentStock: 0,
    category: 'insecticide', notes: '', createdAt: '2026-01-01', updatedAt: '2026-01-01'
  })),
  settings: { name: 'محل', phone: '', address: '', currency: 'ج.م', profitPassword: 'pbkdf2$seed', profitRecoveryHash: 'pbkdf2$seed' },
  savedAt: new Date().toISOString(), revision: 5, writeToken: 'seed-token'
});
W().localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
const app = await renderApp();
const ctx: any = app.ctx();
const data = () => savedData();
const act = async (fn: () => any) => { let r: any; await app.act(async () => { r = fn(); }); return r; };

// ── M-001 ──
assert.strictEqual(await act(() => ctx.addStockReceipt({
  representativeId: 'rep1', representativeName: 'مندوب', date: '2026-01-01',
  items: [{ productId: 'p1', productName: 'صنف p1', quantity: 5, unitCost: 0 }],
  paidAmount: 0, notes: ''
})), true, 'استلام مجهول التكلفة');
assert.strictEqual(await act(() => ctx.addInvoice({
  customerId: 'c1', customerName: 'أحمد', date: '2026-01-02',
  items: [{ productId: 'p1', productName: 'صنف p1', quantity: 4, unitPrice: 30, total: 120 }],
  subtotal: 120, discount: 0, total: 120, notes: ''
}, 0, { requestId: 'e991-inv1' })), true, 'بيع ٤×٣٠');
const inv1 = data().invoices.find((i: any) => i.requestId === 'e991-inv1');
assert.strictEqual(await act(() => ctx.addReturn({
  invoiceId: inv1.id, customerId: 'c1', customerName: 'أحمد', date: '2026-01-03',
  items: [{ productId: 'p1', productName: 'صنف p1', quantity: 1, unitPrice: 30, total: 30 }],
  total: 30, refundAmount: 0, notes: ''
}, { requestId: 'e991-ret1' })), true, 'مرتجع ١');
const unknownFix: any = await import('../../src/lib/unknownCostFix');
const receipt1 = data().stockReceipts[0];
const issue = unknownFix.listUnknownCostIssues(data())
  .find((i: any) => i.kind === 'receipt' && i.docId === receipt1.id);
assert.ok(issue, 'بند تصحيح الاستلام موجود');
// U-05: التصحيح خلف بوابة مفتوحة
(await import('../../src/lib/profitGate')).unlockProfit();
const fixRes = await act(() => ctx.correctUnknownCost(issue.id,
  { unitCost: 20, sourceNote: 'فاتورة مورد رقم ٧ بتاريخ ١ يناير' }));
assert.strictEqual(fixRes.ok, true, 'التصحيح نجح: ' + fixRes.message);
const stockValue: any = await import('../../src/lib/stockValue');
const val1 = stockValue.valuationSummary(
  data().products.filter((p: any) => p.id === 'p1'),
  data().inventoryLayers.filter((l: any) => l.productId === 'p1'));
assert.strictEqual(val1.value, 40, `قيمة الرف ٢×٢٠=٤٠ — طلعت ${val1.value}`);
assert.strictEqual(val1.unknownQty, 0, `مجهول صفر — طلع ${val1.unknownQty}`);
const profit: any = await import('../../src/lib/profit');
const pr1 = profit.computeProfit(data().invoices, data().returns, data().products);
assert.strictEqual(pr1.known, true, 'الربح معروف بعد التصحيح');
assert.strictEqual(pr1.netProfit, 30, `صافي ١٢٠−٨٠−٣٠+٢٠=٣٠ — طلع ${pr1.netProfit}`);
// بيع لاحق للوحدة المرتجعة: تكلفته معروفة ٢٠
assert.strictEqual(await act(() => ctx.addInvoice({
  customerId: 'c1', customerName: 'أحمد', date: '2026-01-04',
  items: [{ productId: 'p1', productName: 'صنف p1', quantity: 1, unitPrice: 30, total: 30 }],
  subtotal: 30, discount: 0, total: 30, notes: ''
}, 0, { requestId: 'e991-inv2' })), true);
const inv2 = data().invoices.find((i: any) => i.requestId === 'e991-inv2');
assert.strictEqual(inv2.items[0].costAtSale, 20, 'تكلفة البيع اللاحق ٢٠ معروفة');

// ── M-008 ──
await act(() => ctx.addStockReceipt({
  representativeId: 'rep1', representativeName: 'مندوب', date: '2026-01-01',
  items: [{ productId: 'p2', productName: 'صنف p2', quantity: 5, unitCost: 10 }], paidAmount: 0, notes: ''
}));
await act(() => ctx.addStockReceipt({
  representativeId: 'rep1', representativeName: 'مندوب', date: '2026-01-02',
  items: [{ productId: 'p2', productName: 'صنف p2', quantity: 5, unitCost: 20 }], paidAmount: 0, notes: ''
}));
await act(() => ctx.addInvoice({
  customerId: 'c1', customerName: 'أحمد', date: '2026-01-03',
  items: [{ productId: 'p2', productName: 'صنف p2', quantity: 5, unitPrice: 30, total: 150 }],
  subtotal: 150, discount: 0, total: 150, notes: ''
}, 0, { requestId: 'e991-inv3' }));
let inv3 = data().invoices.find((i: any) => i.requestId === 'e991-inv3');
assert.strictEqual(inv3.items[0].knownCostTotal, 50, 'قبل النقل تكلفة ٥×١٠=٥٠');
const receiptA = data().stockReceipts.find((r: any) =>
  r.items.some((i: any) => i.productId === 'p2' && i.unitCost === 10));
assert.strictEqual(await act(() => ctx.updateStockReceipt(receiptA.id, {
  representativeId: 'rep1', representativeName: 'مندوب', date: '2026-03-15',
  items: [{ productId: 'p2', productName: 'صنف p2', quantity: 5, unitCost: 10 }],
  paidAmount: 0, notes: ''
})), true, 'نقل تاريخ A');
inv3 = data().invoices.find((i: any) => i.requestId === 'e991-inv3');
assert.strictEqual(inv3.items[0].knownCostTotal, 100,
  `بعد النقل FIFO: البيع من B تكلفته ٥×٢٠=١٠٠ — طلعت ${inv3.items[0].knownCostTotal}`);
const shelfP2 = data().inventoryLayers.filter((l: any) => l.productId === 'p2');
assert.strictEqual(shelfP2.reduce((s: number, l: any) => s + l.quantity * l.unitCost, 0), 50,
  'الرف ٥×١٠=٥٠ والمجموع ١٥٠=المشتريات');
assert.ok(inv3.items[0].costSlices.every((sl: any) => sl.date <= '2026-01-03'),
  'مفيش شريحة بتاريخ بعد البيع');

// ── M-019: حذف استلام مستهلك — الرفض قبل أي تأكيد ──
confirms.length = 0; alerts.length = 0;
// بعد إعادة FIFO المستهلك هو B (٢٠) وA على الرف — الحذف الممنوع بتاع B
const receiptB = data().stockReceipts.find((r: any) =>
  r.items.some((i: any) => i.productId === 'p2' && i.unitCost === 20));
assert.strictEqual(await act(() => ctx.deleteStockReceipt(receiptB.id)), false);
assert.strictEqual(confirms.length, 0, 'مفيش تأكيد قبل فحص الاستهلاك');
assert.ok(alerts.some(a => /اتباعت/.test(a)), 'رسالة المنع: ' + alerts.join('|'));

// ── M-006: الحجب بيرجع duplicate مش نجاح ──
const exp = { category: 'نقل', amount: 50, date: '2026-01-05', note: 'e991' };
assert.strictEqual(await act(() => ctx.addExpense(exp)), true);
assert.strictEqual(await act(() => ctx.addExpense(exp)), 'duplicate',
  'التانية duplicate مميزة');
assert.strictEqual(data().expenses.filter((e: any) => e.note === 'e991').length, 1,
  'مصروف واحد بس اتسجل');

// ── M-022 ──
await act(() => ctx.addStockReceipt({
  representativeId: 'rep1', representativeName: 'مندوب', date: '2026-01-01',
  items: [{ productId: 'p4', productName: 'صنف p4', quantity: 10, unitCost: 50 }], paidAmount: 0, notes: ''
}));
await act(() => ctx.addInvoice({
  customerId: 'c1', customerName: 'أحمد', date: '2026-01-06',
  items: [{ productId: 'p4', productName: 'صنف p4', quantity: 10, unitPrice: 100, total: 1000 }],
  subtotal: 1000, discount: 0, total: 1000, notes: ''
}, 1000, { requestId: 'e991-inv4' }));
const inv4 = data().invoices.find((i: any) => i.requestId === 'e991-inv4');
await act(() => ctx.addReturn({
  invoiceId: inv4.id, customerId: 'c1', customerName: 'أحمد', date: '2026-01-07',
  items: [{ productId: 'p4', productName: 'صنف p4', quantity: 2, unitPrice: 100, total: 200 }],
  total: 200, refundAmount: 0, notes: ''
}, { requestId: 'e991-ret4' }));
const inv4After = data().invoices.find((i: any) => i.id === inv4.id);
assert.strictEqual(inv4After.overpaidGap, 200, `الحقل اتحدّث ٢٠٠ — طلع ${inv4After.overpaidGap}`);
const invoicePayments: any = await import('../../src/lib/invoicePayments');
assert.strictEqual(invoicePayments.invoiceOverpaid(inv4After, data().collections, data().returns), 200);
const statement: any = await import('../../src/lib/statement');
const cust = data().customers.find((c: any) => c.id === 'c1');
const st = statement.buildCustomerStatement(cust, data(), 'summary');
assert.ok(st.rows.some((r: any) => r.overpaidGap === 200), 'الكشف بيوري الدفعة الزيادة ٢٠٠');

// ── M-020: نقل فاتورة عليها تحصيل بس — الرسالة ما تذكرش مرتجع ──
alerts.length = 0;
await act(() => ctx.addInvoice({
  customerId: 'c1', customerName: 'أحمد', date: '2026-01-08',
  items: [{ productId: 'p4', productName: 'صنف p4', quantity: 1, unitPrice: 100, total: 100 }],
  subtotal: 100, discount: 0, total: 100, notes: ''
}, 50, { requestId: 'e991-inv5' }));
const inv5 = data().invoices.find((i: any) => i.requestId === 'e991-inv5');
assert.strictEqual(await act(() => ctx.updateInvoice(inv5.id, { customerId: 'c2' })), false);
const transferMsg = alerts.find(a => /نقل الفاتورة/.test(a)) || '';
assert.ok(/احذف التحصيلات/.test(transferMsg), 'الحل من المانع الفعلي: ' + transferMsg);
assert.ok(!/مرتجع الساري أولاً/.test(transferMsg), 'مفيش ذكر مرتجع مش موجود: ' + transferMsg);

// ── M-003: حذف فاتورة مجهولة التكلفة — التنبيه في التأكيد ──
await act(() => ctx.addInvoice({
  customerId: 'c1', customerName: 'أحمد', date: '2026-01-09',
  items: [{ productId: 'p3', productName: 'صنف p3', quantity: 2, unitPrice: 30, total: 60 }],
  subtotal: 60, discount: 0, total: 60, notes: ''
}, 0, { requestId: 'e991-inv6' }));
const inv6 = data().invoices.find((i: any) => i.requestId === 'e991-inv6');
confirms.length = 0;
assert.strictEqual(await act(() => ctx.deleteInvoice(inv6.id)), true);
assert.ok(confirms.some(c => /تكلفتها غير معروفة/.test(c)),
  'تأكيد الحذف بيقول المجهول صراحة: ' + confirms.join('|'));
// الرصيد رجع صفر والطبقات اتقصّت عليه — مفيش طبقة معروفة مخترعة
assert.strictEqual(data().products.find((p: any) => p.id === 'p3').currentStock, 0);
assert.ok(!data().inventoryLayers.some((l: any) =>
  l.productId === 'p3' && Number(l.unitCost) > 0 && l.quantity > 0.00001),
  'مفيش تكلفة معروفة مخترعة بعد الحذف');

// ── M-002: بوابة المساعد ──
const ai: any = await import('../../src/lib/aiEngine');
const gate: any = await import('../../src/lib/profitGate');
gate.lockProfit();
const lockedData = { ...data(), settings: { ...data().settings, profitPassword: '9977' } };
const lockedAnswer: any = ai.understandAndExecute('كام صافي الربح كل الفترات', lockedData);
assert.ok(/مقفول/.test(JSON.stringify(lockedAnswer)), 'المساعد مقفول: ' + JSON.stringify(lockedAnswer).slice(0, 200));
assert.ok(!/\d{2,}/.test(String(lockedAnswer.summary || '')), 'مفيش رقم ربح في الرد المقفول');
gate.unlockProfit();
const openAnswer: any = ai.understandAndExecute('كام صافي الربح كل الفترات', lockedData);
assert.ok(!/مقفول بكلمة مرور/.test(JSON.stringify(openAnswer)), 'بعد الفتح بيجاوب');
gate.lockProfit();
assert.ok(/profitGateLocked/.test(read('src/pages/Reports.tsx')), 'التقارير على نفس البوابة');
assert.ok(/profitGateLocked/.test(read('src/pages/Settings.tsx')), 'تصدير الإعدادات على نفس البوابة');
assert.ok(/unlockProfit/.test(read('src/pages/Profits.tsx')), 'صفحة الأرباح بتفتح الجلسة');

// ── M-009 ──
const storage: any = await import('../../src/db/storage');
const repBalance: any = await import('../../src/lib/repBalance');
const legacy = storage.normalizeData(makeData({
  representatives: [{ id: 'rep1', name: 'مندوب', phone: '', createdAt: '2026-01-01' }],
  stockReceipts: [{ id: 'r-old', representativeId: 'rep1', representativeName: 'مندوب',
    date: '2026-01-01', items: [{ productId: 'p1', productName: 'صنف', quantity: 6, unitCost: 100 }],
    totalValue: 600, paidAmount: 200, createdAt: '2026-01-01' }],
  payments: [{ id: 'pay1', representativeId: 'rep1', representativeName: 'مندوب',
    amount: 100, date: '2026-01-02', notes: '', createdAt: '2026-01-02' }]
}));
assert.strictEqual(repBalance.repBalance(legacy, 'rep1').balance, 300,
  `٦٠٠−٢٠٠−١٠٠=٣٠٠ — طلع ${repBalance.repBalance(legacy, 'rep1').balance}`);
assert.ok(legacy.payments.some((p: any) => p.id === 'legacy-receipt-payment-r-old' && p.amount === 200),
  'صف ترحيل حتمي ٢٠٠');
const legacy2 = storage.normalizeData(JSON.parse(JSON.stringify(legacy)));
assert.strictEqual(legacy2.payments.filter((p: any) => p.id === 'legacy-receipt-payment-r-old').length, 1,
  'إعادة التحميل ما تكرّرش الترحيل');

// ── M-021 ──
const doc = await act(() => ctx.createOpeningDoc({
  date: '2026-01-01', requestId: 'e991-open',
  lines: [{ id: 'l1', productId: 'p3', productName: 'صنف p3', quantity: 10, unitCost: null, costKnown: false }]
}));
await act(() => ctx.approveOpeningDoc(doc.id, { warningsSeen: true }));
const stockP3 = data().products.find((p: any) => p.id === 'p3').currentStock;
const takeRes = await act(() => ctx.addOpeningStocktake(doc.id,
  [{ productId: 'p3', newQty: stockP3, unitCost: 15 }], { requestId: 'e991-take' }));
assert.strictEqual(takeRes.ok, false, 'تسوية بلا تغيير وبتكلفة مرفوضة');
assert.ok(takeRes.errors.some((e: string) => /الإعدادات/.test(e)),
  'التوجيه لتصحيح المجهول: ' + takeRes.errors.join('|'));

// ── M-018: requestId إلزامي في النوع ──
assert.ok(/options: \{ requestId: string/.test(read('src/store/AppContext.tsx')),
  'addInvoice بلا requestId ما بيعدّيش النوع');

await app.unmount();
console.log('PASS E991: B2 money core — تصحيح يوصل للمرتجع (رف ٤٠)، FIFO بعد نقل التاريخ (١٠٠/٥٠)، duplicate مميز، دفعة زيادة ٢٠٠، بوابة أرباح، ترحيل مدفوع قديم (رصيد ٣٠٠)');
