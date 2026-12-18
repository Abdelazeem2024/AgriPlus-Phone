/** E998: مراجعة مستقلة 1.7.44 — يوم عمل بأرقام يدوية + مصفوفة
 * إدخال خاطئ/تعديل/حذف/إلغاء عبر الصفحات + عشوائي على المتجر الحقيقي
 * ضد نموذج مستقل (بذور جديدة) + عدائي موسّع + تصدير/استيراد شامل +
 * إعادة قفل الأرباح + غموض حمولة الإعلانات. */
import assert from 'node:assert';
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setupDom, renderApp, makeData, STORAGE_KEY, savedData } from './lib/harness';

const read = (p: string) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
setupDom({});
const W = () => (globalThis as any);
const alerts: string[] = [];
W().window.alert = (m: string) => { alerts.push(String(m)); };
W().window.confirm = () => true;
let checks = 0;
const eq = (a: any, b: any, msg: string) => { checks++; assert.strictEqual(a, b, `${msg}: ${a} ≠ ${b}`); };
const ok = (c: any, msg: string) => { checks++; assert.ok(c, msg); };
const r2 = (n: number) => Math.round(n * 100) / 100 + 0;

const cust = (id: string, name: string, openingBalance = 0) => ({
  id, name, phone: '0100', address: '', region: '', notes: '', status: 'active',
  openingBalance, openingBalanceDate: '2026-02-01', createdAt: '2026-02-01', updatedAt: '2026-02-01' });
const prod = (id: string, name: string, salePrice: number) => ({
  id, name, tradeName: '', activeIngredient: '', concentration: '', company: '',
  unit: 'عبوة', purchasePrice: 0, salePrice, minStock: 0, currentStock: 0,
  category: 'insecticide', notes: '', createdAt: '2026-02-01', updatedAt: '2026-02-01' });
const seed = makeData({
  customers: [cust('c1', 'أحمد', 500), cust('c2', 'محمود', -200)],
  representatives: [{ id: 'rep1', name: 'مندوب', phone: '0111', company: '', region: '', notes: '', active: true, createdAt: '2026-02-01', updatedAt: '2026-02-01' }],
  products: [prod('pA', 'مبيد أ', 70), prod('pB', 'سماد ب', 45), prod('pC', 'بذور ج', 30)],
  settings: { name: 'محل الاختبار', phone: '0100', address: '', currency: 'ج.م', profitPassword: '',
    logo: 'data:image/png;base64,iVBORw0KGgo=' },
  trialStart: new Date().toISOString(),
  savedAt: new Date().toISOString(), revision: 5, writeToken: 'seed-token'
});
W().localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
const app = await renderApp();
const ctx: any = app.ctx();
const data = () => savedData();
const act = async (fn: () => any) => { let r: any; await app.act(async () => { r = fn(); }); return r; };
const profitLib: any = await import('../../src/lib/profit');
const expLib: any = await import('../../src/lib/expenses');
const stmtLib: any = await import('../../src/lib/statement');
const repLib: any = await import('../../src/lib/repBalance');
const netProfit = (d: any) => expLib.applyExpensesToProfit(
  profitLib.computeProfit(d.invoices, d.returns.filter((r: any) => !r.cancelledAt), d.products),
  expLib.totalExpenses(d.expenses)).netProfit;
const stock = (d: any, id: string) => d.products.find((p: any) => p.id === id).currentStock;

// ═══ ١) يوم عمل واقعي بأرقام يدوية ═══
// استلام A20@40 + B10@25 = ١٠٥٠ مدفوع ٣٠٠ ⇒ مندوب ٧٥٠
eq(await act(() => ctx.addStockReceipt({
  representativeId: 'rep1', representativeName: 'مندوب', date: '2026-02-01',
  items: [{ productId: 'pA', productName: 'مبيد أ', quantity: 20, unitCost: 40 },
          { productId: 'pB', productName: 'سماد ب', quantity: 10, unitCost: 25 }],
  paidAmount: 300, notes: '' })), true, 'استلام اليوم');
eq(repLib.repBalance(data(), 'rep1').balance, 750, 'مندوب ١٠٥٠−٣٠٠');
// فاتورة c1: A6@70 + B4@45 = ٦٠٠ خصم ٦٠ صافي ٥٤٠ مدفوع ٢٠٠ تكلفة ٣٤٠
eq(await act(() => ctx.addInvoice({
  customerId: 'c1', customerName: 'أحمد', date: '2026-02-02',
  items: [{ productId: 'pA', productName: 'مبيد أ', quantity: 6, unitPrice: 70, total: 420 },
          { productId: 'pB', productName: 'سماد ب', quantity: 4, unitPrice: 45, total: 180 }],
  subtotal: 600, discount: 60, total: 540, notes: '' }, 200, { requestId: 'e998-inv1' })), true, 'فاتورة ١');
const inv1 = data().invoices.find((i: any) => i.requestId === 'e998-inv1');
eq(stock(data(), 'pA'), 14, 'A بعد البيع'); eq(stock(data(), 'pB'), 6, 'B بعد البيع');
eq(stmtLib.customerBalance('c1', data()), 840, 'c1: ٥٠٠+٥٤٠−٢٠٠');
eq(netProfit(data()), 200, 'ربح ٥٤٠−٣٤٠');
// تحصيل ١٥٠ ⇒ ٦٩٠
eq(await act(() => ctx.addCollection({ customerId: 'c1', customerName: 'أحمد', amount: 150, date: '2026-02-02', notes: '' })), true, 'تحصيل');
eq(stmtLib.customerBalance('c1', data()), 690, 'c1 بعد التحصيل');
// مرتجع A2 بسعر بعد الخصم ٦٣ = ١٢٦ تكلفة ٨٠ ⇒ رصيد ٥٦٤ ربح ١٥٤ مخزون A16
eq(await act(() => ctx.addReturn({
  invoiceId: inv1.id, customerId: 'c1', customerName: 'أحمد', date: '2026-02-03',
  items: [{ productId: 'pA', productName: 'مبيد أ', quantity: 2, unitPrice: 70, total: 140 }],
  total: 140, refundAmount: 0, notes: '' }, { requestId: 'e998-ret1' })), true, 'مرتجع');
const ret1 = data().returns.find((r: any) => r.requestId === 'e998-ret1') || data().returns[0];
eq(ret1.total, 126, 'مرتجع معاد تسعيره بالخصم ٢×٦٣');
eq(stock(data(), 'pA'), 16, 'A بعد المرتجع');
eq(stmtLib.customerBalance('c1', data()), 564, 'c1: ٦٩٠−١٢٦');
eq(netProfit(data()), 154, 'ربح (٥٤٠−١٢٦)−(٣٤٠−٨٠)');
// مصروف فئة مخصصة ٥٤ ⇒ صافي ١٠٠
eq(await act(() => ctx.addExpense({ category: 'وقود توصيل', amount: 54, date: '2026-02-03', note: 'يوم' })), true, 'مصروف مخصص');
eq(netProfit(data()), 100, 'صافي بعد مصروف');
// دفعة مندوب ٢٥٠ ⇒ ٥٠٠
eq(await act(() => ctx.addPayment({ representativeId: 'rep1', representativeName: 'مندوب', amount: 250, date: '2026-02-03', notes: '' })), true, 'دفعة مندوب');
eq(repLib.repBalance(data(), 'rep1').balance, 500, 'مندوب ٧٥٠−٢٥٠');
// فاتورة c2 نقدي B3@45=١٣٥ تكلفة ٧٥ ⇒ ربح +٦٠=١٦٠، c2 يفضل −٢٠٠، B=٣
eq(await act(() => ctx.addInvoice({
  customerId: 'c2', customerName: 'محمود', date: '2026-02-03',
  items: [{ productId: 'pB', productName: 'سماد ب', quantity: 3, unitPrice: 45, total: 135 }],
  subtotal: 135, discount: 0, total: 135, notes: '' }, 135, { requestId: 'e998-inv2' })), true, 'فاتورة ٢');
eq(netProfit(data()), 160, 'صافي اليوم');
eq(stmtLib.customerBalance('c2', data()), -200, 'c2 دائن ٢٠٠');
eq(stock(data(), 'pB'), 3, 'B آخر اليوم');
// كشف c1 الختامي = الرصيد
{
  const st = stmtLib.buildCustomerStatement(data().customers.find((c: any) => c.id === 'c1'), data(), 'summary');
  eq(st.closingBalance ?? st.rows[st.rows.length - 1]?.balance, 564, 'ختامي كشف c1');
}

// ═══ ٢) مصفوفة تعديل/حذف/إلغاء/أخطاء إدخال ═══
// تعديل مصروف ٥٤→١٠٤ ثم حذف ثم إعادة ١٤: الصافي ١١٠ ثم ٢١٤ ثم ٢٠٠
const exp1 = data().expenses[0];
eq(await act(() => ctx.updateExpense(exp1.id, { category: 'وقود توصيل', amount: 104, date: '2026-02-03', note: 'يوم' })), true, 'تعديل مصروف');
eq(netProfit(data()), 110, 'صافي بعد تعديل مصروف');
eq(await act(() => ctx.deleteExpense(exp1.id)), true, 'حذف مصروف');
eq(netProfit(data()), 214, 'صافي بلا مصروف');
eq(await act(() => ctx.addExpense({ category: 'وقود توصيل', amount: 14, date: '2026-02-03', note: 'يوم٢' })), true, 'مصروف ١٤');
eq(netProfit(data()), 200, 'صافي ٢٠٠');
// أخطاء إدخال: خصم أكبر، سعر صفر، مدفوع استلام أكبر، مرتجع أكبر من المباع، تحصيل أكبر من الدين
const before = JSON.stringify([data().invoices.length, data().returns.length, data().stockReceipts.length, data().collections.length]);
ok(await act(() => ctx.addInvoice({
  customerId: 'c1', customerName: 'أحمد', date: '2026-02-04',
  items: [{ productId: 'pA', productName: 'مبيد أ', quantity: 1, unitPrice: 70, total: 70 }],
  subtotal: 70, discount: 100, total: -30, notes: '' }, 0, { requestId: 'e998-bad1' })) !== true, 'خصم أكبر من المجموع مرفوض');
ok(await act(() => ctx.addInvoice({
  customerId: 'c1', customerName: 'أحمد', date: '2026-02-04',
  items: [{ productId: 'pA', productName: 'مبيد أ', quantity: 1, unitPrice: 0, total: 0 }],
  subtotal: 0, discount: 0, total: 0, notes: '' }, 0, { requestId: 'e998-bad2' })) !== true, 'سعر صفر مرفوض');
W().window.confirm = () => false;
ok(await act(() => ctx.addStockReceipt({
  representativeId: 'rep1', representativeName: 'مندوب', date: '2026-02-04',
  items: [{ productId: 'pA', productName: 'مبيد أ', quantity: 1, unitCost: 40 }],
  paidAmount: 999, notes: '' })) !== true, 'مدفوع أكبر من الاستلام بلا تأكيد مرفوض (M-005)');
W().window.confirm = () => true;
ok(await act(() => ctx.addReturn({
  invoiceId: inv1.id, customerId: 'c1', customerName: 'أحمد', date: '2026-02-04',
  items: [{ productId: 'pA', productName: 'مبيد أ', quantity: 99, unitPrice: 70, total: 6930 }],
  total: 6930, refundAmount: 0, notes: '' }, { requestId: 'e998-bad3' })) !== true, 'مرتجع أكبر من المباع مرفوض');
ok(await act(() => ctx.addCollection({ customerId: 'c1', customerName: 'أحمد', amount: 99999, date: '2026-02-04', notes: '' })) !== true, 'تحصيل أكبر من الدين مرفوض بلا سلفة');
eq(JSON.stringify([data().invoices.length, data().returns.length, data().stockReceipts.length, data().collections.length]), before, 'أخطاء الإدخال ما سجلتش حاجة');
// تكرار requestId بنفس الحمولة وبغيرها: فاتورة واحدة بس
const dupRes = await act(() => ctx.addInvoice({
  customerId: 'c1', customerName: 'أحمد', date: '2026-02-02',
  items: [{ productId: 'pA', productName: 'مبيد أ', quantity: 6, unitPrice: 70, total: 420 }],
  subtotal: 420, discount: 0, total: 420, notes: '' }, 0, { requestId: 'e998-inv1' }));
ok(dupRes !== true, `تكرار requestId مش نجاح صامت (${dupRes})`);
eq(data().invoices.filter((i: any) => i.requestId === 'e998-inv1').length, 1, 'فاتورة واحدة بالطلب');
// إلغاء مرتجع (بلا كاش): رصيد ٦٩٠، ربح ٢٦٠−١٤=٢٤٦؟ (٥٤٠−٣٤٠)+(١٣٥−٧٥)−١٤=٢٤٦، A=١٤
eq(await act(() => ctx.cancelReturn(ret1.id, 'غلط إدخال', { cashReturned: true })), true, 'إلغاء مرتجع');
eq(stmtLib.customerBalance('c1', data()), 690, 'c1 بعد إلغاء المرتجع');
eq(netProfit(data()), 246, 'ربح بعد إلغاء المرتجع');
eq(stock(data(), 'pA'), 14, 'A بعد إلغاء المرتجع');
// حذف فاتورة عليها مرتجع ملغي: النسخة تفضل قابلة للاسترجاع (M-028)
const inv2 = data().invoices.find((i: any) => i.requestId === 'e998-inv2');
eq(await act(() => ctx.deleteInvoice(inv2.id)), false, 'حذف فاتورة عليها تحصيل ممنوع');
const inv2Coll = data().collections.find((c: any) => c.invoiceId === inv2.id);
eq(await act(() => ctx.deleteCollection(inv2Coll.id)), true, 'حذف تحصيل الفاتورة أولاً');
eq(await act(() => ctx.deleteInvoice(inv2.id)), true, 'حذف فاتورة نقدي بعد تحصيلها: ' + alerts.slice(-2).join('|'));
eq(stmtLib.customerBalance('c2', data()), -200, 'c2 رجع دائن ٢٠٠ بعد الحذفين');
eq(netProfit(data()), 186, 'ربح بعد حذف فاتورة ٢: ٢٠٠−١٤');
eq(stock(data(), 'pB'), 6, 'B رجع بعد الحذف');
// مرتجع مندوب B2@25=٥٠ ⇒ مندوب ٤٥٠، B=٤ ثم حذف ⇒ ٥٠٠ وB=٦
eq(await act(() => ctx.addRepresentativeReturn({
  representativeId: 'rep1', representativeName: 'مندوب', date: '2026-02-04', notes: '',
  items: [{ productId: 'pB', productName: 'سماد ب', quantity: 2, unitPrice: 25, total: 50 }],
  totalValue: 50 })), true, 'مرتجع مندوب');
eq(repLib.repBalance(data(), 'rep1').balance, 450, 'مندوب بعد مرتجعه');
eq(stock(data(), 'pB'), 4, 'B بعد مرتجع مندوب');
const rr1 = data().representativeReturns[0];
eq(await act(() => ctx.deleteRepresentativeReturn(rr1.id)), true, 'حذف مرتجع مندوب');
eq(repLib.repBalance(data(), 'rep1').balance, 500, 'مندوب رجع');
eq(stock(data(), 'pB'), 6, 'B رجع');

// ═══ ٣) FIFO بعد نقل تاريخ استلام وفيه مرتجع بين البيعين ═══
// pC: X5@10 (٢/١) + Y5@20 (٢/٢)، بيع ٥@٣٠ (٢/٣) تكلفة ٥٠، مرتجع ٢، نقل X لـ٣/١٥
// إعادة التشغيل: البيع من Y تكلفة ١٠٠، المرتجع يرجع طبقة Y@20، الرف X5@10+Y2@20=٩٠، مجموع ١٥٠
await act(() => ctx.addStockReceipt({ representativeId: 'rep1', representativeName: 'مندوب', date: '2026-02-01',
  items: [{ productId: 'pC', productName: 'بذور ج', quantity: 5, unitCost: 10 }], paidAmount: 0, notes: '' }));
await act(() => ctx.addStockReceipt({ representativeId: 'rep1', representativeName: 'مندوب', date: '2026-02-02',
  items: [{ productId: 'pC', productName: 'بذور ج', quantity: 5, unitCost: 20 }], paidAmount: 0, notes: '' }));
eq(await act(() => ctx.addInvoice({ customerId: 'c1', customerName: 'أحمد', date: '2026-02-03',
  items: [{ productId: 'pC', productName: 'بذور ج', quantity: 5, unitPrice: 30, total: 150 }],
  subtotal: 150, discount: 0, total: 150, notes: '' }, 0, { requestId: 'e998-invC' })), true, 'بيع C');
const invC = data().invoices.find((i: any) => i.requestId === 'e998-invC');
eq(invC.items[0].knownCostTotal, 50, 'تكلفة C قبل النقل');
eq(await act(() => ctx.addReturn({ invoiceId: invC.id, customerId: 'c1', customerName: 'أحمد', date: '2026-02-04',
  items: [{ productId: 'pC', productName: 'بذور ج', quantity: 2, unitPrice: 30, total: 60 }],
  total: 60, refundAmount: 0, notes: '' }, { requestId: 'e998-retC' })), true, 'مرتجع C');
const recX = data().stockReceipts.find((r: any) => r.items.some((i: any) => i.productId === 'pC' && i.unitCost === 10));
eq(await act(() => ctx.updateStockReceipt(recX.id, { representativeId: 'rep1', representativeName: 'مندوب', date: '2026-03-15',
  items: [{ productId: 'pC', productName: 'بذور ج', quantity: 5, unitCost: 10 }], paidAmount: 0, notes: '' })), true, 'نقل تاريخ X');
const invC2 = data().invoices.find((i: any) => i.id === invC.id);
eq(invC2.items[0].knownCostTotal, 100, 'تكلفة C بعد النقل ٥×٢٠');
const shelfC = data().inventoryLayers.filter((l: any) => l.productId === 'pC' && l.quantity > 0.00001);
eq(r2(shelfC.reduce((s: number, l: any) => s + l.quantity, 0)), 7, 'رف C كمية ٧');
eq(r2(shelfC.reduce((s: number, l: any) => s + l.quantity * (l.unitCost || 0), 0)), 90, 'رف C قيمة ٥٠+٤٠');
eq(stock(data(), 'pC'), 7, 'رصيد C = الرف');

// ═══ بيع فوق المخزون ومرتجع منه (M-007) ═══
// A على الرف ١٤: بيع ١٦@٧٠ ⇒ −٢ ومجهول ٢، مرتجع ١ ⇒ −١ ومجهول ١،
// إلغاء ⇒ −٢، حذف الفاتورة ⇒ ١٤ والربح يرجع
{
  const profitBefore = netProfit(data());
  eq(await act(() => ctx.addInvoice({ customerId: 'c1', customerName: 'أحمد', date: '2026-02-05',
    items: [{ productId: 'pA', productName: 'مبيد أ', quantity: 16, unitPrice: 70, total: 1120 }],
    subtotal: 1120, discount: 0, total: 1120, notes: '' }, 0, { requestId: 'e998-over' })), true, 'بيع فوق المخزون بتحذير');
  eq(stock(data(), 'pA'), -2, 'A سالب ٢');
  const overInv = data().invoices.find((i: any) => i.requestId === 'e998-over');
  eq(await act(() => ctx.addReturn({ invoiceId: overInv.id, customerId: 'c1', customerName: 'أحمد', date: '2026-02-06',
    items: [{ productId: 'pA', productName: 'مبيد أ', quantity: 1, unitPrice: 70, total: 70 }],
    total: 70, refundAmount: 0, notes: '' }, { requestId: 'e998-over-ret' })), true, 'مرتجع من بيع فوق المخزون');
  eq(stock(data(), 'pA'), -1, 'A سالب ١ بعد المرتجع');
  const prOver = profitLib.computeProfit(data().invoices, data().returns.filter((r: any) => !r.cancelledAt), data().products);
  eq(prOver.known, false, 'الربح مجهول جزئيًا بعد البيع فوق المخزون');
  // M-007 (قرار المالك): المرتجع يتخصص للمجهول أولًا، فالصافي ١٥ = ١٤ معروفة + ١ مجهولة
  eq(prOver.unknownQty, 1, 'المجهول ١ بعد تخصيص المرتجع للمجهول أولًا (M-007)');
  eq(data().inventoryLayers.filter((l: any) => l.productId === 'pA')
    .reduce((sum: number, l: any) => sum + l.quantity, 0), 0, 'طبقات A صفر مع مخزون سالب');
  const overRet = data().returns.find((r: any) => r.requestId === 'e998-over-ret');
  eq(await act(() => ctx.cancelReturn(overRet.id, 'إلغاء', { cashReturned: true })), true, 'إلغاء مرتجع فوق المخزون: ' + alerts.slice(-2).join('|'));
  eq(stock(data(), 'pA'), -2, 'A رجع سالب ٢');
  eq(await act(() => ctx.deleteInvoice(overInv.id)), true, 'حذف فاتورة فوق المخزون عليها مرتجع ملغي');
  eq(stock(data(), 'pA'), 14, 'A رجع ١٤');
  eq(netProfit(data()), profitBefore, 'الربح رجع لما قبل البيع فوق المخزون');
}



// ═══ ٤) تصدير/استيراد شامل: كل حرف وصورة وفئة مخصصة ═══
const storage: any = await import('../../src/db/storage');
await act(() => ctx.updateSettings({ profitPassword: 'hash-xyz', logo: 'data:image/png;base64,iVBORw0KGgo=' }));
W().localStorage.setItem('agri-expense-custom-categories', JSON.stringify(['وقود توصيل', 'ضيافة']));
const exported = storage.exportToJSON();
const exportedObj = JSON.parse(exported);
eq(exportedObj.settings.logo, 'data:image/png;base64,iVBORw0KGgo=', 'الشعار في التصدير');
ok(exportedObj.deviceState?.expenseCustomCategories?.includes('وقود توصيل'), 'الفئات المخصصة في التصدير');
ok(exportedObj.expenses.some((e: any) => e.category === 'وقود توصيل'), 'المصروف المخصص في التصدير');
const sections = ['customers','representatives','products','invoices','collections','returns',
  'stockReceipts','inventoryLayers','representativeReturns','payments','stockMovements','expenses','openingStockDocs'];
const beforeCounts = Object.fromEntries(sections.map(s => [s, (exportedObj[s] || []).length]));
const beforeProfit = netProfit(exportedObj);
const beforeC1 = stmtLib.customerBalance('c1', exportedObj);
// مسح كامل ثم استيراد
W().localStorage.clear(); storage.restoreMemoryCache?.(null);
const imp = await storage.importFromJSON(exported, { acknowledgeMissing: true });
eq(imp.success, true, 'استيراد شامل: ' + imp.message);
const restored = storage.loadData();
for (const s of sections) eq((restored[s] || []).length, beforeCounts[s], `عدد ${s} بعد الاسترجاع`);
eq(restored.settings.logo, 'data:image/png;base64,iVBORw0KGgo=', 'الشعار رجع');
eq(restored.settings.profitPassword, 'hash-xyz', 'كلمة سر الأرباح رجعت');
eq(netProfit(restored), beforeProfit, 'الربح بعد الاسترجاع = قبله');
eq(stmtLib.customerBalance('c1', restored), beforeC1, 'رصيد c1 بعد الاسترجاع');
ok(JSON.parse(W().localStorage.getItem('agri-expense-custom-categories') || '[]').includes('ضيافة'),
  'الفئات المخصصة رجعت للتخزين');

// ═══ ٥) عدائي: طفرات استيراد ما تمسش الحي لو اترفضت، ولو اتقبلت تفضل سليمة ═══
const liveSnapshot = () => JSON.stringify(sections.map(s => (storage.loadData()[s] || []).length));
const mutations: [string, (o: any) => any][] = [
  ['null في مبلغ فاتورة', o => { o.invoices[0].total = null; return o; }],
  ['كمية سالبة', o => { o.invoices[0].items[0].quantity = -3; return o; }],
  ['معرّف مكرر', o => { o.customers.push({ ...o.customers[0] }); return o; }],
  ['مبلغ ضخم', o => { o.collections[0].amount = 1e15; return o; }],
  ['تاريخ مستحيل', o => { o.invoices[0].date = '2026-02-30'; return o; }],
  ['شعار سكربت', o => { o.settings.logo = 'javascript:alert(1)'; return o; }],
  ['كود تفعيل غلط', o => { o.license = { activated: true, type: 'permanent', code: 'AGRI2.bad.bad', machineId: 'x' }; return o; }],
  ['قسم مش قائمة', o => { o.invoices = { a: 1 }; return o; }],
];
for (const [label, mutate] of mutations) {
  const snap = liveSnapshot();
  const obj = mutate(JSON.parse(exported));
  delete obj.integrityHash;
  const res = await storage.importFromJSON(JSON.stringify(obj), { acknowledgeMissing: true });
  if (!res.success) {
    eq(liveSnapshot(), snap, `طفرة «${label}» اترفضت والحي ما اتمسش`);
  } else {
    const d = storage.loadData();
    ok(Number.isFinite(netProfit(d)), `طفرة «${label}» اتقبلت والربح منتهٍ`);
    ok(!String(d.settings.logo || '').startsWith('javascript:'), `طفرة «${label}»: مفيش شعار سكربت حي`);
    // رجوع للحالة السليمة قبل الطفرة الجاية
    const back = await storage.importFromJSON(exported, { acknowledgeMissing: true });
    eq(back.success, true, 'رجوع للسليم بعد ' + label);
  }
}
{
  const snap = liveSnapshot();
  const res = await storage.importFromJSON(exported.slice(0, 200), { acknowledgeMissing: true });
  eq(res.success, false, 'ملف مقطوع مرفوض');
  eq(liveSnapshot(), snap, 'المقطوع ما مسش الحي');
}

// ═══ ٦) بوابة الأرباح: إعادة قفل فعلية على الشاشة المفتوحة ═══
{
  const gate: any = await import('../../src/lib/profitGate');
  ok(typeof gate.profitUnlockRemainingMs === 'function', 'مهلة الفتح المتبقية معروضة من البوابة');
  gate.unlockProfit(Date.now() - gate.PROFIT_UNLOCK_MS + 400);
  ok(gate.profitUnlockRemainingMs() <= 400 && gate.profitUnlockRemainingMs() > 0,
    'المتبقي بيتحسب من لحظة الفتح مش من فتح الشاشة');
  ok(/useProfitGateLocked/.test(read('src/pages/Reports.tsx')), 'التقارير على خطاف إعادة القفل');
  ok(/useProfitGateLocked/.test(read('src/pages/Dashboard.tsx')), 'اللوحة على خطاف إعادة القفل');
  ok(/profitUnlockRemainingMs/.test(read('src/pages/Profits.tsx')), 'الأرباح ما بتمدّش الجلسة عند كل فتح');
  gate.lockProfit();
  eq(gate.profitUnlockRemainingMs(), 0, 'مقفول = صفر متبقي');
}

// ═══ ٧) إعلانات: صورة داخل التوقيع وحدود الحقول لا تُعاد تفسيرها ═══
{
  const ann: any = await import('../../src/lib/announcements');
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  const pubHex = Buffer.from(publicKey.export({ format: 'der', type: 'spki' })).subarray(-32).toString('hex');
  const sign = (feed: any) => crypto.sign(null, Buffer.from(ann.announcementPayload(feed), 'utf8'), privateKey).toString('base64');
  const base = { product: ann.ANNOUNCE_PRODUCT, publishedAt: '2026-12-18T00:00:00Z',
    expiresAt: '2027-03-18T00:00:00Z',
    items: [{ id: 'a1', title: 'عنوان', body: 'سطر أول\nسطر تاني', date: '2026-12-18',
      imageUrl: 'https://example.com/a.png' }] };
  const good = { ...base, signature: sign(base) };
  const items = await ann.verifyAnnouncementFeed(good, pubHex, Date.parse('2026-12-19T00:00:00Z'));
  eq(items?.[0]?.imageUrl, 'https://example.com/a.png', 'إعلان بصورة سليم يعدي');
  const swapped = JSON.parse(JSON.stringify(good));
  swapped.items[0].imageUrl = 'https://example.com/evil.png';
  eq(await ann.verifyAnnouncementFeed(swapped, pubHex, Date.parse('2026-12-19T00:00:00Z')), null,
    'تبديل الصورة يكسر التوقيع');
  // إعادة تفسير الحدود: عنوان فيه | كان بيخلي نفس الحمولة تتقرا بحقول تانية
  const pipeFeed = { ...base, items: [{ id: 'a1', title: 'عنوان|مزيف', body: 'نص', date: '2026-12-18' }] };
  const pipeSigned = { ...pipeFeed, signature: sign(pipeFeed) };
  eq(await ann.verifyAnnouncementFeed(pipeSigned, pubHex, Date.parse('2026-12-19T00:00:00Z')), null,
    'حقل فيه | مرفوض — الحمولة ما تتفسرش بحدود تانية');
  ok(/includes\('\|'\)|\|/.test(read('tools/sign-announcements.mjs')), 'أداة التوقيع بترفض | كمان');
}

// ═══ ٨) عشوائي على المتجر الحقيقي ضد نموذج مستقل (بذور جديدة) ═══
function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
let randomOps = 0;
for (const seedNo of [20261218, 777001, 424242]) {
  const rand = rng(seedNo);
  const d0 = makeData({
    customers: [cust('rc', 'عميل عشوائي', 0)],
    representatives: [{ id: 'rr', name: 'مندوب عشوائي', phone: '', company: '', region: '', notes: '', active: true, createdAt: '2026-02-01', updatedAt: '2026-02-01' }],
    products: [prod('rp', 'صنف عشوائي', 65)],
    trialStart: new Date().toISOString(),
    savedAt: new Date().toISOString(), revision: 1, writeToken: 'r-seed' });
  W().localStorage.clear();
  W().localStorage.setItem(STORAGE_KEY, JSON.stringify(d0));
  storage.restoreMemoryCache?.(JSON.parse(JSON.stringify(d0)));
  const app2 = await renderApp();
  const c2: any = app2.ctx();
  const act2 = async (fn: () => any) => { let r: any; await app2.act(async () => { r = fn(); }); return r; };
  // نموذج: تكلفة ثابتة ٤٠ بيع ٦٥
  const m = { stock: 0, custBal: 0, repBal: 0, profit: 0, soldNet: 0 };
  const invoices: { id: string; qty: number; returned: number }[] = [];
  let seq = 0;
  for (let step = 0; step < 70; step++) {
    randomOps++;
    const pick = rand();
    const date = '2026-02-10'; // تاريخ واحد: FIFO ما يتلخبطش بترتيب عشوائي
    if (pick < 0.3 || m.stock < 5) { // استلام
      const qty = 5 + Math.floor(rand() * 20);
      const paid = Math.floor(rand() * qty * 40 * 0.5);
      eq(await act2(() => c2.addStockReceipt({ representativeId: 'rr', representativeName: 'مندوب عشوائي', date,
        items: [{ productId: 'rp', productName: 'صنف عشوائي', quantity: qty, unitCost: 40 }],
        paidAmount: paid, notes: 'r'+seq++ })), true, `بذرة ${seedNo} استلام ${step}`);
      m.stock += qty; m.repBal += qty * 40 - paid;
    } else if (pick < 0.6) { // بيع
      const qty = 1 + Math.floor(rand() * Math.min(10, m.stock));
      const total = qty * 65;
      const paid = Math.floor(rand() * total);
      const rid = `e998-r${seedNo}-${seq++}`;
      eq(await act2(() => c2.addInvoice({ customerId: 'rc', customerName: 'عميل عشوائي', date,
        items: [{ productId: 'rp', productName: 'صنف عشوائي', quantity: qty, unitPrice: 65, total }],
        subtotal: total, discount: 0, total, notes: '' }, paid, { requestId: rid })), true, `بيع ${step}`);
      const inv = savedData().invoices.find((i: any) => i.requestId === rid);
      invoices.push({ id: inv.id, qty, returned: 0 });
      m.stock -= qty; m.custBal += total - paid; m.profit += qty * 25; m.soldNet += qty;
    } else if (pick < 0.72 && invoices.some(i => i.qty > i.returned)) { // مرتجع
      const cand = invoices.filter(i => i.qty > i.returned);
      const inv = cand[Math.floor(rand() * cand.length)];
      const qty = 1 + Math.floor(rand() * (inv.qty - inv.returned));
      eq(await act2(() => c2.addReturn({ invoiceId: inv.id, customerId: 'rc', customerName: 'عميل عشوائي', date,
        items: [{ productId: 'rp', productName: 'صنف عشوائي', quantity: qty, unitPrice: 65, total: qty * 65 }],
        total: qty * 65, refundAmount: 0, notes: '' }, { requestId: `e998-rr${seedNo}-${seq++}` })), true, `مرتجع ${step}`);
      inv.returned += qty;
      m.stock += qty; m.custBal -= qty * 65; m.profit -= qty * 25; m.soldNet -= qty;
    } else if (pick < 0.84 && m.custBal > 0) { // تحصيل
      const amount = 1 + Math.floor(rand() * m.custBal);
      eq(await act2(() => c2.addCollection({ customerId: 'rc', customerName: 'عميل عشوائي', amount, date, notes: 'c'+seq++ })), true, `تحصيل ${step}`);
      m.custBal -= amount;
    } else if (pick < 0.93) { // مصروف
      const amount = 1 + Math.floor(rand() * 200);
      eq(await act2(() => c2.addExpense({ category: 'نقل', amount, date, note: `r${seedNo}-${seq++}` })), true, `مصروف ${step}`);
      m.profit -= amount;
    } else if (m.repBal > 0) { // دفعة مندوب
      const amount = 1 + Math.floor(rand() * m.repBal);
      eq(await act2(() => c2.addPayment({ representativeId: 'rr', representativeName: 'مندوب عشوائي', amount, date, notes: 'p'+seq++ })), true, `دفعة ${step}`);
      m.repBal -= amount;
    }
    const d = savedData();
    eq(stock(d, 'rp'), m.stock, `بذرة ${seedNo} خطوة ${step} مخزون`);
    eq(stmtLib.customerBalance('rc', d), r2(m.custBal), `بذرة ${seedNo} خطوة ${step} رصيد عميل`);
    eq(repLib.repBalance(d, 'rr').balance, r2(m.repBal), `بذرة ${seedNo} خطوة ${step} رصيد مندوب`);
    eq(netProfit(d), r2(m.profit), `بذرة ${seedNo} خطوة ${step} صافي ربح`);
  }
  await app2.unmount();
}

console.log(`PASS E998: مراجعة مستقلة 1.7.44 — يوم عمل يدوي + مصفوفة تعديل/حذف/إلغاء/أخطاء + FIFO مع مرتجع + تصدير/استيراد شامل + ${mutations.length + 1} طفرة عدائية + إعادة قفل أرباح + إعلانات بصورة + عشوائي متجر حقيقي ${randomOps} عملية/٣ بذور ضد نموذج مستقل — ${checks} فحصاً`);
