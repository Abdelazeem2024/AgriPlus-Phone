/**
 * E970 (B2: U-018/U-022/U-023/U-028/U-029/U-051/U-054/U-077/U-097/U-098/U-100)
 * + مصفوفة عمليات×صفحات (تأكيد ملزم 2026-12-16).
 *
 * العمليات: مرتجع عميل سطرين/تقسيم/غير مرتبط/إلغاء بكاش · تعديل خصم يعيد
 * التسعير ترتيبيًا · مرتجع مندوب مختلط التكلفة وحذفه · استعادة مختلطة كسرية/صغيرة.
 * الصفحات/المصادر: لوحة (مبيعات/تحصيلات/مرتجعات/قيمة مخزون) · فواتير/تعديل
 * (invoiceRemaining/invoicePaidTotal) · كشف عميل وطباعته (buildCustomerStatement)
 * · مرتجعات (total/totalCost) · تحصيلات (مجموع collections) · مخزون وقيمته
 * (valuationSummary/stockReportRows) · أرباح وتقارير وفترة (computeProfit)
 * · قائمة/كشف مندوب وطباعته (repBalance/repBalanceCell + صفوف الكشف).
 * الرقم الواحد: كل رقم تحت محسوب من نفس الدالة اللي الصفحة بتقراها، وبأمثلة عددية.
 */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { priceReturnItems, buildReturnSave, availableRoomForLine } from '../../src/lib/returnPricing';
import * as returnPricing from '../../src/lib/returnPricing';
import { buildCustomerStatement, customerBalance } from '../../src/lib/statement';
import { computeProfit } from '../../src/lib/profit';
import { activeReturns } from '../../src/lib/returns';
import { valuationSummary, stockReportRows } from '../../src/lib/stockValue';
import { invoiceRemaining, invoicePaidTotal } from '../../src/lib/invoicePayments';
import { repBalance, repBalanceCell } from '../../src/lib/repBalance';

const failures: string[] = [];
const check = (cond: any, msg: string) => { if (!cond) failures.push(msg); };
const eq = (a: any, b: any, msg: string) => check(Math.abs(Number(a) - Number(b)) < 0.005, `${msg} — طلع ${a} والمطلوب ${b}`);
const now = '2026-12-14T00:00:00.000Z';
const cust = { id: 'c1', name: 'عميل', phone: '', address: '', notes: '', openingBalance: 0, createdAt: now, updatedAt: now };
const rep = { id: 'r1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now };
const prod = (id = 'p1', stock = 20, sale = 100) => ({ id, name: 'صنف' + id, tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
  purchasePrice: 60, salePrice: sale, minStock: 0, currentStock: stock, category: 'pesticide', notes: '', createdAt: now, updatedAt: now });
const inv = (id: string, items: any[], total: number, discount = 0, date = '2026-12-01') => ({
  id, number: 'INV-' + id, customerId: 'c1', customerName: 'عميل', date, createdAt: now, updatedAt: now,
  items, subtotal: total + discount, discount, total, paid: 0, notes: '' });
const line = (pid: string, qty: number, price: number, extra: any = {}) => ({
  productId: pid, productName: 'صنف' + pid, quantity: qty, unitPrice: price, total: qty * price, costAtSale: 60, ...extra });

async function boot(seed: any) {
  setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed) } });
  const storage: any = await import('../../src/db/storage');
  storage.restoreMemoryCache(JSON.parse(JSON.stringify(seed)));
  const alerts: string[] = []; const confirms: string[] = [];
  (globalThis as any).window.alert = (m: string) => alerts.push(String(m));
  (globalThis as any).window.confirm = (m: string) => { confirms.push(String(m)); return true; };
  const app = await renderApp();
  return { app, store: app.ctx() as any, alerts, confirms };
}
const act = async (app: any, fn: () => any) => { let r: any; await app.act(async () => { r = fn(); await new Promise(x => setTimeout(x, 20)); }); return r; };

// ── U-018/U-022/U-100: تسعير سطرين، تقسيم بندين، معاينة = حفظ ──
{
  const invoice: any = inv('inv1', [line('p1', 6, 25), line('p1', 6, 20)], 243, 27);
  const priced = priceReturnItems([
    { ...line('p1', 6, 22.5), lineIndex: 0 }, { ...line('p1', 6, 18), lineIndex: 1 }] as any, invoice, []);
  eq(priced.total, 243, 'U-018 سطرين بسعرين بخصم = 135+108');
  // تقسيم سطر صافيّه 0.05 لبندين 1+1: كان 0.03+0.03=0.06
  const tiny: any = inv('inv2', [line('p1', 2, 0.05)], 0.05, 0.05);
  const split = priceReturnItems([
    { ...line('p1', 1, 0.05), lineIndex: 0 }, { ...line('p1', 1, 0.05), lineIndex: 0 }] as any, tiny, []);
  eq(split.total, 0.05, 'U-022 تقسيم بندين على سطر 0.05 مايعدّيش الصافي');
  // بندا 1+2 لسطر 3 صافيّه 100: كان 99.99
  const hundred: any = inv('inv3', [line('p1', 3, 40)], 100, 20);
  const sib = priceReturnItems([
    { ...line('p1', 1, 40), lineIndex: 0 }, { ...line('p1', 2, 40), lineIndex: 0 }] as any, hundred, []);
  eq(sib.total, 100, 'U-100 بندا 1+2 يقفلوا السطر على 100');
  // معاينة الثالث: سابق 2 بقيمة 66.66 ⇒ الثالث 33.34 (نفس المحفوظ)
  const preview = buildReturnSave([{ ...line('p1', 1, 40), lineIndex: 0 }] as any, hundred, [],
    { alreadyReturnedByLine: new Map([[0, 66.66]]), alreadyReturnedQtyByLine: new Map([[0, 2]]) } as any);
  eq(preview.total, 33.34, 'U-100 معاينة المرتجع اللي بيقفل = الباقي 33.34');
  // قديم بلا lineIndex داخل سقف سطر بعينه (شاشة/حفظ مجمّع)
  const returnedByLine: any = (returnPricing as any).returnedByLine;
  check(typeof returnedByLine === 'function', 'U-018 دالة returnedByLine المجمّعة موجودة');
  if (returnedByLine) {
    const saved = [{ id: 'old', invoiceId: 'inv1', date: '2026-12-05', createdAt: now,
      items: [{ productId: 'p1', quantity: 6, unitPrice: 25, total: 135 }, { productId: 'p1', quantity: 3, unitPrice: 20, total: 54 }] }];
    const byLine = returnedByLine(invoice, saved);
    eq(byLine.get(0)?.qty, 6, 'U-018 قديم بلا فهرس اتوزّع على سطر سعره (الأول)');
    eq(byLine.get(1)?.qty, 3, 'U-018 قديم بلا فهرس اتوزّع على سطر سعره (الثاني)');
    eq(availableRoomForLine(6, [], saved, 'inv1', 0, invoice as any), 0, 'U-018 متاح الشاشة بيخصم القديم بلا فهرس');
    eq(availableRoomForLine(6, [], saved, 'inv1', 1, invoice as any), 3, 'U-018 متاح السطر الثاني 3');
  }
  // فك الربط (1.7.46): helper بيجرّد lineIndex ويقترح من آخر فاتورة بيع
  // للعميل (صافي وحدة سطرها الأخير 20 بعد خصم الفاتورة... الفاتورة 243/12)
  const unlink: any = (returnPricing as any).unlinkReturnItems;
  check(typeof unlink === 'function', 'U-077 دالة فك الربط موجودة');
  if (unlink) {
    const out = unlink([{ ...line('p1', 2, 18), lineIndex: 1 }], [invoice], 'c1');
    check(out[0].lineIndex === undefined, 'U-077 فك الربط يشيل lineIndex');
    eq(out[0].unitPrice, 18, 'U-077 فك الربط بصافي آخر سطر بيع للعميل 18 لا سعر اليوم');
    eq(out[0].total, 36, 'U-077 إجمالي فك الربط 2×18');
    const none = unlink([{ ...line('p1', 2, 18), lineIndex: 1 }], [], 'c1');
    check(none[0].unitPrice === 0 && none[0].priceManual === true, 'U-077 بلا فاتورة سابقة قيمة يدوية إجبارية');
  }
  const page = readFileSync(new URL('../../src/pages/CustomerReturns.tsx', import.meta.url), 'utf8');
  check(/appConfirm\([^)]*فك الربط|فك الربط[\s\S]{0,400}appConfirm/.test(page), 'U-077 فك الربط بتأكيد يسمّي تغيّر القيمة');
  check(!/\.find\(\(ii: any\) => ii\.lineIndex/.test(page), 'U-018 سقف حفظ الشاشة ماياخدش أول بند مطابق بس');
}

// ── U-051/U-028: كاش بالمدفوع فعلًا، دفعة مقدمة، كاش ملغي غير مردود ──
{
  // دفعة مقدمة 1000 ثم فاتورة 200 ومرتجع كامل بمسترد 200
  const seed = makeData({ customers: [cust], products: [prod('p1', 0)],
    invoices: [inv('inv1', [line('p1', 2, 100)], 200)],
    collections: [{ id: 'adv', customerId: 'c1', customerName: 'عميل', amount: 1000, date: '2026-11-30', notes: 'مقدمة', createdAt: now }] });
  const { app, store, alerts } = await boot(seed);
  const ok = await act(app, () => store.addReturn({ invoiceId: 'inv1', customerId: 'c1', customerName: 'عميل', date: '2026-12-05',
    items: [{ ...line('p1', 2, 100), lineIndex: 0 }], total: 200, refundAmount: 200, notes: '' }));
  check(ok === true, `U-051 دفعة مقدمة تسمح بمسترد 200 — ${alerts.join(' | ')}`);
  eq(customerBalance('c1', savedData()), -800, 'مصفوفة: رصيد العميل بعد المقدمة والمرتجع الكاش = -800 (مقدمة باقية)');
  await app.unmount();
}
{
  // مدفوع 200 بالظبط، مرتجع كاش 200 اتلغى والكاش ما اتردّش ⇒ مرتجع جديد بكاش مرفوض
  const seed = makeData({ customers: [cust], products: [prod('p1', 0)],
    invoices: [inv('inv1', [line('p1', 2, 100)], 200)],
    collections: [{ id: 'col1', customerId: 'c1', customerName: 'عميل', invoiceId: 'inv1', amount: 200, date: '2026-12-02', notes: '', createdAt: now }] });
  const { app, store, alerts } = await boot(seed);
  await act(app, () => store.addReturn({ invoiceId: 'inv1', customerId: 'c1', customerName: 'عميل', date: '2026-12-03',
    items: [{ ...line('p1', 2, 100), lineIndex: 0 }], total: 200, refundAmount: 200, notes: '' }));
  const retId = savedData().returns[0].id;
  await act(app, () => store.cancelReturn(retId, 'غلط', { cashReturned: false }));
  eq(customerBalance('c1', savedData()), 200, 'مصفوفة: كاش ملغي غير مردود = مديونية 200 في الكشف');
  alerts.length = 0;
  const okCash = await act(app, () => store.addReturn({ invoiceId: 'inv1', customerId: 'c1', customerName: 'عميل', date: '2026-12-06',
    items: [{ ...line('p1', 2, 100), lineIndex: 0 }], total: 200, refundAmount: 200, notes: '' }));
  check(okCash === false, `U-051 كاش ملغي غير مردود يمنع دفع الكاش مرتين — ${alerts.join(' | ')}`);
  const okZero = await act(app, () => store.addReturn({ invoiceId: 'inv1', customerId: 'c1', customerName: 'عميل', date: '2026-12-06',
    items: [{ ...line('p1', 2, 100), lineIndex: 0 }], total: 200, refundAmount: 0, notes: '' }));
  check(okZero === true, 'U-051 نفس المرتجع بمسترد صفر يمشي (رصيد لا كاش)');
  await app.unmount();
}
{
  // غير مرتبط: مشتريات 10@100 بلا دفع
  const seed = makeData({ customers: [cust], products: [prod('p1', 0, 1000), prod('p2', 0)],
    invoices: [inv('inv1', [line('p1', 10, 100), line('p2', 10, 100)], 2000)] });
  const { app, store, alerts } = await boot(seed);
  const tryRet = (items: any[], total: number, refund: number) => act(app, () => store.addReturn({
    invoiceId: '', customerId: 'c1', customerName: 'عميل', date: '2026-12-05', items, total, refundAmount: refund, notes: '' }));
  check(await tryRet([line('p1', 1, 1000)], 1000, 0) === false, 'U-028 سعر اليوم 1000 فوق التاريخي 100 مرفوض');
  check(await tryRet([line('p1', 1, 100)], 100, 100) === false, 'U-028 كاش بلا دفع فعلي مرفوض رغم المشتريات');
  check(await tryRet([line('p1', 6, 100), line('p1', 6, 100)], 1200, 0) === false, 'U-028 تقسيم صنف 600+600 فوق سقف الصنف/الكمية مرفوض');
  check(alerts.some(a => /تاريخي|المدفوع فعلًا|سقف/.test(a)), 'U-028 الرسائل تسمّي السقف التاريخي/المدفوع');
  await app.unmount();
}
{
  // غير مرتبط بعد خصم فاتورة: 10@100 بخصم 500 ⇒ التاريخي الصافي 50/وحدة
  const seed = makeData({ customers: [cust], products: [prod('p1', 0)],
    invoices: [inv('inv1', [line('p1', 10, 100)], 500, 500)],
    collections: [{ id: 'col1', customerId: 'c1', customerName: 'عميل', invoiceId: 'inv1', amount: 500, date: '2026-12-02', notes: '', createdAt: now }] });
  const { app, store } = await boot(seed);
  const bad = await act(app, () => store.addReturn({ invoiceId: '', customerId: 'c1', customerName: 'عميل', date: '2026-12-05',
    items: [line('p1', 1, 100)], total: 100, refundAmount: 0, notes: '' }));
  check(bad === false, 'U-028 سقف الصنف بعد خصم الفاتورة (50) لا قبل الخصم (100)');
  const good = await act(app, () => store.addReturn({ invoiceId: '', customerId: 'c1', customerName: 'عميل', date: '2026-12-05',
    items: [line('p1', 1, 50)], total: 50, refundAmount: 50, notes: '' }));
  check(good === true, 'U-028 مرتجع غير مرتبط بالتاريخي الصافي وكاش مدفوع يمشي');
  await app.unmount();
}

// ── U-054: إعادة تسعير ترتيبية بعد تعديل خصم (343.33 لا 343.34، وبلا قرش زيادة) ──
{
  const seed = makeData({ customers: [cust], products: [prod('p1', 10)],
    invoices: [inv('inv1', [line('p1', 7, 20)], 140)] });
  const { app, store } = await boot(seed);
  await act(app, () => store.addReturn({ invoiceId: 'inv1', customerId: 'c1', customerName: 'عميل', date: '2026-12-03',
    items: [{ ...line('p1', 3, 20), lineIndex: 0 }], total: 60, refundAmount: 0, notes: '' }));
  await act(app, () => store.addReturn({ invoiceId: 'inv1', customerId: 'c1', customerName: 'عميل', date: '2026-12-04',
    items: [{ ...line('p1', 4, 20), lineIndex: 0 }], total: 80, refundAmount: 0, notes: '' }));
  await act(app, () => store.updateInvoice('inv1', { discount: 40 }));
  const rets = savedData().returns;
  eq(rets[0].total + rets[1].total, 100, 'U-054 مرتجعان 3+4 بعد خصم 40 يجمعوا صافي 100 لا 100.03');
  eq(rets[1].total, 57.14, 'U-054 اللي بيقفل ترتيبيًا ياخد الباقي 57.14');
  eq(customerBalance('c1', savedData()), 0, 'مصفوفة: رصيد العميل صفر بعد إرجاع الكل (لا -0.03 وهمي)');
  await app.unmount();
}
{
  const seed = makeData({ customers: [cust], products: [prod('p1', 10)],
    invoices: [inv('inv1', [line('p1', 3, 400)], 1200)] });
  const { app, store } = await boot(seed);
  for (const d of ['2026-12-03', '2026-12-04']) {
    await act(app, () => store.addReturn({ invoiceId: 'inv1', customerId: 'c1', customerName: 'عميل', date: d,
      items: [{ ...line('p1', 1, 400), lineIndex: 0 }], total: 400, refundAmount: 0, notes: '' }));
  }
  await act(app, () => store.updateInvoice('inv1', { discount: 170 })); // صافي 1030
  const rets = savedData().returns;
  eq(rets[0].total, 343.33, 'U-054 إعادة تسعير الأول 343.33 لا 343.34');
  eq(rets[1].total, 343.33, 'U-054 إعادة تسعير الثاني 343.33');
  eq(customerBalance('c1', savedData()), 343.34, 'مصفوفة: المتبقي على العميل 343.34 (وحدة لسه عنده)');
  await app.unmount();
}

{
  // مصفوفة: تعديل خصم مع مرتجع ومدفوع — overpaidGap من قيمة المرتجع بعد إعادة التسعير
  const seed = makeData({ customers: [cust], products: [prod('p1', 10)],
    invoices: [inv('inv1', [line('p1', 10, 100)], 1000)],
    collections: [{ id: 'col1', customerId: 'c1', customerName: 'عميل', invoiceId: 'inv1', amount: 800, date: '2026-12-02', notes: '', createdAt: now }],
    returns: [{ id: 'ret1', invoiceId: 'inv1', customerId: 'c1', customerName: 'عميل', date: '2026-12-03', createdAt: now, notes: '',
      items: [{ ...line('p1', 2, 100), lineIndex: 0 }], total: 200, totalCost: 120, refundAmount: 0 }] });
  const { app, store } = await boot(seed);
  await act(app, () => store.updateInvoice('inv1', { discount: 100 }));
  const d = savedData();
  eq(d.returns[0].total, 180, 'مصفوفة/خصم: مرتجع 200 بقى 180');
  eq(d.invoices[0].overpaidGap, 80, 'مصفوفة/فاتورة: زايد 800+180-900=80 لا 100');
  eq(customerBalance('c1', d), -80, 'مصفوفة/كشف: رصيد دائن 80 يطابق overpaidGap');
  await app.unmount();
}

// ── U-023/U-029/U-098: مرتجع مندوب مختلط، مجهوله في الرصيد، وحذفه بلا تكلفة مخترعة ──
{
  const seed = makeData({ representatives: [rep], products: [prod('p1', 5)],
    stockReceipts: [{ id: 'rec1', representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-01', notes: '', createdAt: now,
      items: [{ productId: 'p1', productName: 'صنفp1', quantity: 5, unitCost: 60 }], totalValue: 300, paidAmount: 0 }],
    inventoryLayers: [
      { id: 'l1', productId: 'p1', quantity: 3, unitCost: 60, receiptId: 'rec1', date: '2026-12-01' },
      { id: 'l2', productId: 'p1', quantity: 2, unitCost: 0, receiptId: 'rec1', date: '2026-12-02' }] });
  const { app, store } = await boot(seed);
  // 1.7.46: بلا قيمة يدوية للوحدتين المجهولتين لا حفظ أصلًا
  const noManual = await act(app, () => store.addRepresentativeReturn({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-05', notes: '',
    items: [{ productId: 'p1', productName: 'صنفp1', quantity: 5, unitPrice: 36 }], totalValue: 180 }));
  check(noManual === false, 'U-098/1.7.46 مختلط بلا قيمة يدوية مرفوض');
  const ok = await act(app, () => store.addRepresentativeReturn({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-05', notes: '',
    items: [{ productId: 'p1', productName: 'صنفp1', quantity: 5, unitPrice: 36, manualUnitValue: 90 }], totalValue: 360 }));
  check(ok === true, 'U-098 مرتجع مندوب مختلط 5 (3@60+2 مجهول بقيمة يدوية 90) اتحفظ');
  let d = savedData();
  const rr = d.representativeReturns[0];
  eq(rr.totalValue, 360, 'U-029 قيمة المرتجع 180 معروفة + 180 يدوية');
  eq(rr.items[0].knownCostTotal, 180, 'U-029 التكلفة المعروفة 180 بس بلا اختراع');
  eq(rr.costUnknownQty, 2, 'U-029 المجهول مسجل على المرتجع نفسه (2)');
  eq(rr.items[0].costUnknownQty, 2, 'U-029 المجهول مسجل على بند المرتجع');
  const bal = repBalance(d, 'r1');
  check(bal.balanceKnown === true, 'U-029/1.7.46 الرصيد محسوب بعد القيمة اليدوية');
  eq((bal as any).returnsUnknownQty, 0, 'U-029 لا مجهول غير مقيّم بعد اليدوي');
  check(repBalanceCell(bal as any).text !== '—', 'مصفوفة: قائمة المندوبين تعرض رقمًا محسوبًا');
  const stmtPage = readFileSync(new URL('../../src/pages/RepresentativeStatement.tsx', import.meta.url), 'utf8');
  check(/repReturnUnvaluedUnknownQty\(data, ret\)[\s\S]{0,300}unknownQty,/.test(stmtPage), 'U-029 سطر مرتجع كشف المندوب يحمل unknownQty غير المقيّم');
  // الحذف: ترجع 3@60 معروفة + 2 مجهولة، لا 5@36 معروفة
  const del = await act(app, () => store.deleteRepresentativeReturn(rr.id));
  check(del === true, 'U-023 حذف مرتجع المندوب نجح');
  d = savedData();
  eq(d.products[0].currentStock, 5, 'مصفوفة: مخزون بعد حذف مرتجع المندوب = 5');
  const layers = d.inventoryLayers.filter((l: any) => l.quantity > 0.00001);
  const knownQty = layers.filter((l: any) => l.unitCost > 0).reduce((s: number, l: any) => s + l.quantity, 0);
  const unknownQty = layers.filter((l: any) => !(l.unitCost > 0)).reduce((s: number, l: any) => s + l.quantity, 0);
  const knownValue = layers.reduce((s: number, l: any) => s + l.quantity * l.unitCost, 0);
  eq(knownQty, 3, 'U-098 الحذف يرجّع 3 معروفة بس');
  eq(unknownQty, 2, 'U-098 الحذف يرجّع 2 مجهولة بوسمها');
  eq(knownValue, 180, 'U-098 قيمة الطبقات المعروفة 180 لا طبقة 5@36');
  check(!layers.some((l: any) => l.quantity === 5 && Math.abs(l.unitCost - 36) < 0.001), 'U-098 مفيش طبقة مخترعة 5@36');
  eq(valuationSummary(d.products, d.inventoryLayers).value, 180, 'مصفوفة: قيمة المخزون المعروفة 180');
  eq(valuationSummary(d.products, d.inventoryLayers).unknownQty, 2, 'مصفوفة: مجهول المخزون 2 وحدة');
  await app.unmount();
}

// ── U-097: استعادة مختلطة كسرية وصغيرة ──
for (const [name, item, stock] of [
  ['كسري 1.5 معروف بإجمالي 100 + 0.5 مجهول', { ...line('p1', 2, 100), costAtSale: null, knownQty: 1.5, knownCostTotal: 100, costShortfallQty: 0.5 }, 0],
  ['صغير 3 معروف بإجمالي 0.02', { ...line('p1', 3, 100), costAtSale: null, knownQty: 3, knownCostTotal: 0.02, costShortfallQty: 0 }, 0]
] as any[]) {
  const seed = makeData({ customers: [cust], products: [prod('p1', stock)],
    invoices: [inv('inv1', [item], item.quantity * 100)] });
  const { app, store } = await boot(seed);
  await act(app, () => store.deleteInvoice('inv1'));
  const d = savedData();
  const layers = d.inventoryLayers.filter((l: any) => l.quantity > 0.00001);
  const value = layers.reduce((s: number, l: any) => s + l.quantity * l.unitCost, 0);
  check(Math.abs(value-item.knownCostTotal)<0.001, `U-097 ${name}: قيمة الطبقات ${value} لا ${item.knownCostTotal}`); eq(value, item.knownCostTotal, `U-097 ${name}: قيمة الطبقات = الإجمالي المعروف بالظبط`);
  const knownQty = layers.filter((l: any) => l.unitCost > 0).reduce((s: number, l: any) => s + l.quantity, 0);
  eq(knownQty, item.knownQty, `U-097 ${name}: المعروف ما اتحوّلش مجهول`);
  await app.unmount();
}

{
  // مصفوفة/أرباح: بيع مختلط 10 (5@60+5 مجهول) اترجع كله ⇒ صافي صفر معروف
  const mixedInv: any = inv('invM', [{ ...line('p1', 10, 100), costAtSale: null, knownQty: 5, knownCostTotal: 300, costShortfallQty: 5 }], 1000);
  const pricedMixed = priceReturnItems([{ ...line('p1', 10, 100), lineIndex: 0 }] as any, mixedInv, []);
  eq(pricedMixed.totalCost, 300, 'مصفوفة/مرتجع مختلط: تكلفة معروفة 300');
  eq((pricedMixed.pricedItems[0] as any).costShortfallQty, 5, 'مصفوفة/مرتجع مختلط: مجهول 5 وحدة');
  const profit = computeProfit([mixedInv], [{ id: 'retM', invoiceId: 'invM', customerId: 'c1', customerName: 'عميل',
    items: pricedMixed.pricedItems, total: 1000, totalCost: 300, date: '2026-12-05', notes: '', createdAt: now } as any], [prod('p1', 0)] as any);
  eq(profit.netProfit, 0, 'مصفوفة/أرباح مختلط مرتجع كله: صافي 0');
  eq(profit.unknownQty, 0, 'مصفوفة/أرباح: مجهول البيع اتقاص بمرتجعه لا اتضاعف');
  check(profit.known === true, 'مصفوفة/أرباح: الصافي معروف بعد إرجاع الكل');
}

// ── مصفوفة عددية متكاملة: سطرين + مقدمة + مرتجع كاش + إلغاء ──
{
  const seed = makeData({ customers: [cust], products: [prod('p1', 8)],
    invoices: [inv('inv1', [line('p1', 6, 25), line('p1', 6, 20)], 243, 27)],
    collections: [{ id: 'adv', customerId: 'c1', customerName: 'عميل', amount: 300, date: '2026-11-30', notes: 'مقدمة', createdAt: now }],
    inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 8, unitCost: 60, receiptId: 'recX', date: '2026-11-01' }] });
  const { app, store, alerts } = await boot(seed);
  const ok = await act(app, () => store.addReturn({ invoiceId: 'inv1', customerId: 'c1', customerName: 'عميل', date: '2026-12-05',
    items: [{ ...line('p1', 6, 22.5), lineIndex: 0 }, { ...line('p1', 6, 18), lineIndex: 1 }],
    total: 243, refundAmount: 243, notes: '' }));
  check(ok === true, `مصفوفة: مرتجع سطرين كاش من مقدمة — ${alerts.join(' | ')}`);
  let d = savedData();
  // لوحة: مبيعات 243 · تحصيلات 300 · مرتجعات 243 · قيمة مخزون 20×60=1200
  eq(d.invoices.reduce((s: number, i: any) => s + i.total, 0), 243, 'مصفوفة/لوحة: مبيعات 243');
  eq(d.collections.reduce((s: number, c: any) => s + c.amount, 0), 300, 'مصفوفة/تحصيلات: إجمالي 300');
  eq(activeReturns(d.returns).reduce((s: number, r: any) => s + r.total, 0), 243, 'مصفوفة/لوحة+مرتجعات: مرتجعات 243');
  eq(d.returns[0]?.totalCost, 720, 'مصفوفة/مرتجعات: تكلفة المرتجع 12×60=720');
  eq(d.products[0].currentStock, 20, 'مصفوفة/مخزون: 8+12=20');
  eq(valuationSummary(d.products, d.inventoryLayers).value, 1200, 'مصفوفة/لوحة+تقارير: قيمة مخزون 1200');
  eq(stockReportRows(d.products, d.inventoryLayers)[0].value, 1200, 'مصفوفة/تصدير مخزون: نفس 1200');
  // فواتير/تعديل: مدفوع مرتبط 0 (المقدمة غير مرتبطة) ومتبقي 0 بعد مرتجع كامل
  eq(invoicePaidTotal(d.invoices[0], d.collections), 0, 'مصفوفة/فاتورة: مدفوع مرتبط 0');
  eq(invoiceRemaining(d.invoices[0], d.collections, d.returns), 0, 'مصفوفة/فاتورة: متبقي 0');
  // كشف عميل/طباعة: 243 -300 -243 +243 = -57
  eq(buildCustomerStatement(d.customers[0], d, 'summary').balance, -57, 'مصفوفة/كشف عميل: -57');
  eq(customerBalance('c1', d), -57, 'مصفوفة/مساعد+كشف: نفس -57');
  // أرباح/تقارير/فترة كلها: مبيعات 243 تكلفة 720 مرتجع 243 تكلفته 720 صافي 0
  const profit = computeProfit(d.invoices, activeReturns(d.returns), d.products);
  eq(profit.netProfit, 0, 'مصفوفة/أرباح+تقارير: صافي 0');
  eq(profit.returnsCost, 720, 'مصفوفة/أرباح: تكلفة مرتجع 720');
  // إلغاء والكاش ما اتردّش: كل الصفحات تتحرك معًا
  await act(app, () => d.returns[0] && store.cancelReturn(d.returns[0].id, 'غلط', { cashReturned: false }));
  d = savedData();
  eq(activeReturns(d.returns).length, 0, 'مصفوفة/إلغاء: مرتجعات سارية 0');
  eq(d.products[0].currentStock, 8, 'مصفوفة/إلغاء مخزون: رجع 8');
  eq(valuationSummary(d.products, d.inventoryLayers).value, 480, 'مصفوفة/إلغاء قيمة مخزون: 480');
  eq(customerBalance('c1', d), 186, 'مصفوفة/إلغاء كشف: 243-300+243 كاش مستحق = 186');
  eq(invoiceRemaining(d.invoices[0], d.collections, d.returns), 243, 'مصفوفة/إلغاء فاتورة: متبقي 243');
  eq(computeProfit(d.invoices, activeReturns(d.returns), d.products).netProfit, -477, 'مصفوفة/إلغاء أرباح: 243-720=-477');
  await app.unmount();
}

assert.deepStrictEqual(failures, [], 'B2 failures:\n- ' + failures.join('\n- '));
console.log('PASS E970 B2: سطرين/تقسيم/قديم بلا فهرس · كاش مدفوع فعلًا ومقدمة وكاش ملغي · غير مرتبط تاريخي بعد خصم · إعادة تسعير ترتيبية 343.33 وبلا قرش · مندوب مختلط مجهوله في الرصيد وحذفه بلا اختراع · استعادة كسرية/صغيرة · مصفوفة عمليات×صفحات عددية');
