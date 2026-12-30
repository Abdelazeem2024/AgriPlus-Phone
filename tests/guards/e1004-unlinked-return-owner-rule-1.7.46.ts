/**
 * E1004 (1.7.46): قاعدة المالك 2026-12-20 لكل البرامج — المرتجع غير المرتبط
 * بفاتورة يسأل صاحب المحل عن سعره قبل الحفظ أو يأتي بالسعر من آخر فاتورة
 * بيع سابقة للعميل؛ وبلا فاتورة سابقة لا حفظ حتى يدخل القيمة يدويًا.
 * أرقام يدوية: تكلفة 100، بيع 5×300، مرتجع 2 غير مرتبط ⇒ قيمة 600،
 * تكلفة مرتجعات 200، ربح 600 بالضبط (1.7.45: تكلفة مجهولة وربح معروف 1000).
 */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { lastCustomerSalePrice, unlinkReturnItems, allocateUnlinkedReturnCosts } from '../../src/lib/returnPricing';
import { computeProfit } from '../../src/lib/profit';
import { customerBalance } from '../../src/lib/statement';
import { repBalance } from '../../src/lib/repBalance';

let checks = 0;
const ok = (c: any, m: string) => { checks++; assert.ok(c, m); };
const eq = (a: any, b: number, m: string) => { checks++; assert.ok(Math.abs(Number(a) - b) < 0.005, `${m} — طلع ${a} والمطلوب ${b}`); };
const now = '2026-12-14T00:00:00.000Z';
const cust = { id: 'c1', name: 'عميل', phone: '', address: '', notes: '', openingBalance: 0, createdAt: now, updatedAt: now };
const rep = { id: 'r1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now };
const prod = (stock = 5, sale = 350) => ({ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
  purchasePrice: 100, salePrice: sale, minStock: 0, currentStock: stock, category: 'pesticide', notes: '', createdAt: now, updatedAt: now });
const line = (qty: number, price: number, cost: number, extra: any = {}) => ({
  productId: 'p1', productName: 'صنف', quantity: qty, unitPrice: price, total: qty * price,
  costAtSale: cost, knownQty: qty, knownCostTotal: qty * cost,
  costSlices: [{ quantity: qty, unitCost: cost, date: '2026-12-01', receiptId: 'rec1' }], ...extra });
const inv = (id: string, items: any[], total: number, date = '2026-12-02', extra: any = {}) => ({
  id, number: 'INV-' + id, customerId: 'c1', customerName: 'عميل', date,
  createdAt: date + 'T10:00:00.000Z', updatedAt: now, items,
  subtotal: items.reduce((s, i) => s + i.total, 0), discount: items.reduce((s, i) => s + i.total, 0) - total,
  total, notes: '', ...extra });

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
const retItem = (qty: number, price: number, extra: any = {}) => ({ productId: 'p1', productName: 'صنف', quantity: qty, unitPrice: price, total: qty * price, ...extra });

// ── آخر فاتورة: 300 حديثة مقابل 250 قديمة وسعر اليوم 350 ──
{
  const invoices: any[] = [
    inv('old', [line(2, 250, 80)], 500, '2026-11-01'),
    inv('new', [line(5, 300, 100)], 1500, '2026-12-02'),
    inv('dmg', [line(1, 999, 100)], 999, '2026-12-10', { dataDamaged: true }),
    inv('other', [line(1, 777, 100)], 777, '2026-12-11', { customerId: 'c2' })
  ];
  const last = lastCustomerSalePrice(invoices, 'c1', 'p1');
  eq(last?.unitPrice, 300, 'الاقتراح من آخر فاتورة للعميل 300 لا القديمة 250 ولا اليوم 350');
  ok(last?.invoiceNumber === 'INV-new' && last?.date === '2026-12-02', 'المصدر برقم/تاريخ الفاتورة');
  // خصم فاتورة: 5×300 بخصم 150 ⇒ صافي الوحدة 270 (أساس السقف نفسه)
  const disc = lastCustomerSalePrice([inv('d', [line(5, 300, 100)], 1350)] as any, 'c1', 'p1');
  eq(disc?.unitPrice, 270, 'الاقتراح صافي الوحدة بعد خصم الفاتورة 270');
  ok(lastCustomerSalePrice(invoices, 'c1', 'nope') === null, 'بلا فاتورة سابقة للصنف: لا اقتراح');
  // فك الربط: آخر فاتورة لا سعر اليوم؛ وبلا تاريخ صفر موسوم يدوي
  const un = unlinkReturnItems([retItem(2, 300, { lineIndex: 0 })] as any, invoices, 'c1') as any[];
  eq(un[0].unitPrice, 300, 'فك الربط يقترح 300 من آخر فاتورة');
  ok(un[0].lineIndex === undefined && un[0].priceSourceInvoiceNumber === 'INV-new', 'فك الربط يشيل lineIndex ويوثّق المصدر');
  const unNone = unlinkReturnItems([retItem(1, 300)] as any, [], 'c1') as any[];
  eq(unNone[0].unitPrice, 0, 'فك ربط بلا تاريخ: لا سعر مخترع');
  ok(unNone[0].priceManual === true, 'فك ربط بلا تاريخ موسوم قيمة يدوية');
}

// ── مثال المالك كاملًا على المتجر: الربح 600 ──
{
  const seed = makeData({ customers: [cust], products: [prod(5, 350)],
    invoices: [inv('new', [line(5, 300, 100)], 1500)],
    inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 5, unitCost: 100, receiptId: 'rec1', date: '2026-12-01' }] });
  const { app, store, alerts, confirms } = await boot(seed);
  // صفر/فارغ مرفوض في المتجر نفسه
  ok(await act(app, () => store.addReturn({ invoiceId: '', customerId: 'c1', customerName: 'عميل', date: '2026-12-05', items: [retItem(1, 0)], total: 0, refundAmount: 0, notes: '' })) === false, 'غير مرتبط بصفر مرفوض في المتجر');
  ok(await act(app, () => store.addReturn({ invoiceId: '', customerId: 'c1', customerName: 'عميل', date: '2026-12-05', items: [retItem(1, NaN)], total: 0, refundAmount: 0, notes: '' })) === false, 'غير مرتبط بسعر غير صالح مرفوض');
  eq(savedData().returns.length, 0, 'لا مرتجع اتحفظ بالصفر');
  // فوق السقف التاريخي (320 > 300) مرفوض رغم التعديل اليدوي
  ok(await act(app, () => store.addReturn({ invoiceId: '', customerId: 'c1', customerName: 'عميل', date: '2026-12-05', items: [retItem(2, 320)], total: 640, refundAmount: 0, notes: '' })) === false, 'تعديل فوق السقف التاريخي مرفوض');
  // بالسعر المقترح 300
  const saved = await act(app, () => store.addReturn({ invoiceId: '', customerId: 'c1', customerName: 'عميل', date: '2026-12-05',
    items: [retItem(2, 300, { priceSourceInvoiceNumber: 'INV-new', priceSourceDate: '2026-12-02' })], total: 600, refundAmount: 0, notes: '' }));
  ok(saved === true, `مرتجع 2×300 غير مرتبط يحفظ — ${alerts.join(' | ')}`);
  ok(confirms.some(c => c.includes('INV-new') && c.includes('300')), 'تأكيد الحفظ يسمّي السعر ومصدره');
  const d = savedData();
  eq(d.returns[0].total, 600, 'قيمة المرتجع 600');
  eq(d.returns[0].totalCost, 200, 'تكلفة المرتجع 200 من لقطة بيع العميل');
  eq(d.returns[0].items[0].costAtSale, 100, 'تكلفة الوحدة الراجعة 100 الأصلية');
  const profit = computeProfit(d.invoices, d.returns.filter((r: any) => !r.cancelledAt), d.products);
  eq(profit.netProfit, 600, 'الربح 600 بالضبط');
  eq(profit.knownProfit, 600, 'الربح المعروف 600');
  ok(profit.known === true && profit.unknownQty === 0, 'لا مجهول في مثال المالك');
  eq(d.products[0].currentStock, 7, 'المخزون 5+2');
  const restored = d.inventoryLayers.filter((l: any) => String(l.receiptId).startsWith('ret-'));
  eq(restored.reduce((s: number, l: any) => s + l.quantity, 0), 2, 'طبقة راجعة وحدتين');
  ok(restored.every((l: any) => l.unitCost === 100 && l.date === '2026-12-01'), 'الطبقة الراجعة بتكلفتها وتاريخها الأصليين');
  eq(customerBalance('c1', d), 900, 'رصيد العميل 1500-600');
  // تعديل يدوي ضمن السقف: 1×280
  ok(await act(app, () => store.addReturn({ invoiceId: '', customerId: 'c1', customerName: 'عميل', date: '2026-12-06', items: [retItem(1, 280, { priceManual: true })], total: 280, refundAmount: 0, notes: '' })) === true, 'تعديل يدوي 280 ضمن السقف يحفظ');
  eq(savedData().returns[1].totalCost, 100, 'تكلفة المعدّل يدويًا من سطر البيع 100');
  // إلغاء المرتجع الأول: الربح والمخزون يرجعوا، ودفتر التكلفة يتحرر
  const firstId = savedData().returns[0].id;
  ok(await act(app, () => store.cancelReturn(firstId, 'غلط', {})) === true, 'إلغاء المرتجع');
  const d2 = savedData();
  const profit2 = computeProfit(d2.invoices, d2.returns.filter((r: any) => !r.cancelledAt), d2.products);
  eq(profit2.netProfit, 1000 - (280 - 100), 'بعد الإلغاء الربح = 1000-180');
  eq(d2.products[0].currentStock, 6, 'المخزون بعد الإلغاء 7-2+1');
  await app.unmount();
}

// ── بلا فاتورة سابقة: يدوي إجباري ──
{
  const seed = makeData({ customers: [cust], products: [prod(10, 350)], invoices: [] });
  const { app, store, alerts } = await boot(seed);
  ok(await act(app, () => store.addReturn({ invoiceId: '', customerId: 'c1', customerName: 'عميل', date: '2026-12-05', items: [retItem(1, 0)], total: 0, refundAmount: 0, notes: '' })) === false, 'بلا تاريخ وبصفر مرفوض');
  ok(await act(app, () => store.addReturn({ invoiceId: '', customerId: 'c1', customerName: 'عميل', date: '2026-12-05', items: [retItem(1, 280, { priceManual: true })], total: 280, refundAmount: 0, notes: '' })) === true, `يدوي 280 بلا تاريخ يحفظ — ${alerts.join(' | ')}`);
  const d = savedData();
  eq(d.returns[0].total, 280, 'قيمة اليدوي 280');
  eq(d.returns[0].totalCost, 0, 'لا تكلفة مخترعة بلا تاريخ بيع');
  ok(d.returns[0].items[0].costUnknown === true, 'التكلفة مجهولة مسمّاة');
  eq(customerBalance('c1', d), -280, 'رصيد العميل ينزل بالقيمة اليدوية');
  // كاش بلا دفع فعلي يفضل مرفوضًا حتى بلا تاريخ
  ok(await act(app, () => store.addReturn({ invoiceId: '', customerId: 'c1', customerName: 'عميل', date: '2026-12-06', items: [retItem(1, 280, { priceManual: true })], total: 280, refundAmount: 280, notes: '' })) === false, 'كاش بلا دفع فعلي مرفوض');
  await app.unmount();
}

// ── مرتجعات سابقة تستهلك التكلفة بلا ازدواج ──
{
  const invoices: any[] = [inv('old', [line(2, 250, 80)], 500, '2026-11-01'), inv('new', [line(3, 300, 100)], 900, '2026-12-02')];
  const prior = [{ id: 'r-old', invoiceId: '', customerId: 'c1', date: '2026-11-05', createdAt: now, items: [retItem(2, 250)] }];
  const alloc = allocateUnlinkedReturnCosts(invoices, prior, [retItem(2, 300)] as any);
  eq(alloc[0].knownCostTotal, 200, 'السابق استهلك سطر 250 بتكلفته، والجديد من سطر 300 بتكلفة 200');
  const priorLinked = [{ id: 'r-l', invoiceId: 'new', customerId: 'c1', date: '2026-12-03', createdAt: now, items: [retItem(3, 300, { lineIndex: 0 })] }];
  const alloc2 = allocateUnlinkedReturnCosts(invoices, priorLinked, [retItem(2, 300)] as any);
  eq(alloc2[0].knownCostTotal, 160, 'مرتبط سابق استنفد سطر 300 فالجديد من سطر 250 بتكلفة 160 بلا ازدواج');
  const alloc3 = allocateUnlinkedReturnCosts(invoices, [], [retItem(2, 300), retItem(2, 300)] as any);
  eq(alloc3[0].knownCostTotal + alloc3[1].knownCostTotal, 2 * 100 + 1 * 100 + 1 * 80, 'شقيقان في نفس المرتجع يستهلكان تراكميًا');
}

// ── مرتجع مندوب بلا طبقة ──
{
  const receipt = { id: 'rec1', representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-01', createdAt: now,
    items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 100 }], totalValue: 1000, paidAmount: 0, notes: '' };
  const seed = makeData({ representatives: [rep], products: [prod(3)], stockReceipts: [receipt], inventoryLayers: [] });
  const { app, store, alerts } = await boot(seed);
  ok(await act(app, () => store.addRepresentativeReturn({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-05',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 0 }], totalValue: 0, notes: '' })) === false, 'مندوب بلا طبقة وبلا قيمة مرفوض في المتجر');
  eq(savedData().products[0].currentStock, 3, 'المخزون ما اتحركش مع الرفض');
  ok(await act(app, () => store.addRepresentativeReturn({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-05',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 0, manualUnitValue: 90 }], totalValue: 180, notes: '' })) === true, `مندوب بقيمة يدوية 90×2 يحفظ — ${alerts.join(' | ')}`);
  const d = savedData();
  eq(d.representativeReturns[0].totalValue, 180, 'قيمة مرتجع المندوب اليدوية 180');
  eq(d.representativeReturns[0].items[0].manualValueTotal, 180, 'القيمة اليدوية موثقة على البند');
  eq(d.representativeReturns[0].items[0].knownCostTotal, 0, 'لا تكلفة مخترعة من القيمة اليدوية');
  ok(d.representativeReturns[0].items[0].costUnknownQty === 2, 'التكلفة مجهولة موسومة');
  eq(d.products[0].currentStock, 1, 'المخزون نقص وحدتين');
  const bal = repBalance(d, 'r1');
  eq(bal.balance, 1000 - 180, 'رصيد المندوب ينقص بالقيمة اليدوية');
  eq((bal as any).returnsUnknownQty, 0, 'القيمة اليدوية محسوبة فلا تُسمّى غير محسوبة');
  // حذف مرتجع المندوب: المخزون يرجع والطبقة مجهولة لا معروفة مخترعة
  const rrId = d.representativeReturns[0].id;
  ok(await act(app, () => store.deleteRepresentativeReturn(rrId)) === true, 'حذف مرتجع المندوب');
  const d2 = savedData();
  eq(d2.products[0].currentStock, 3, 'المخزون رجع بعد الحذف');
  ok(d2.inventoryLayers.every((l: any) => !(Number(l.unitCost) > 0) || l.quantity <= 0.00001), 'لا طبقة معروفة مخترعة من القيمة اليدوية');
  await app.unmount();
}
// مندوب مختلط: طبقة 1@60 + مجهولة 1 يدوي 90 = 150
{
  const receipt = { id: 'rec1', representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-01', createdAt: now,
    items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 60 }], totalValue: 600, paidAmount: 0, notes: '' };
  const seed = makeData({ representatives: [rep], products: [prod(5)], stockReceipts: [receipt],
    inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 1, unitCost: 60, receiptId: 'rec1', date: '2026-12-01' }] });
  const { app, store } = await boot(seed);
  ok(await act(app, () => store.addRepresentativeReturn({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-05',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 0, manualUnitValue: 90 }], totalValue: 150, notes: '' })) === true, 'مندوب مختلط يحفظ');
  const d = savedData();
  eq(d.representativeReturns[0].totalValue, 150, 'مختلط: 60 طبقة + 90 يدوي');
  eq(d.representativeReturns[0].items[0].knownCostTotal, 60, 'المعروف 60 بس');
  await app.unmount();
}

// ── محاكاة يوم عمل أوسع: خصم + مرتجع مرتبط وغير مرتبط + تحصيل ──
{
  const p2 = { ...prod(4, 90), id: 'p2', name: 'صنف2', purchasePrice: 40 };
  const line2 = { productId: 'p2', productName: 'صنف2', quantity: 10, unitPrice: 90, total: 900,
    costAtSale: 40, knownQty: 10, knownCostTotal: 400,
    costSlices: [{ quantity: 10, unitCost: 40, date: '2026-12-01', receiptId: 'rec2' }] };
  const seed = makeData({ customers: [cust], products: [prod(3, 350), p2],
    invoices: [
      inv('A', [line(5, 300, 100), line2], 2160, '2026-12-02'),
      inv('B', [line(2, 320, 100)], 640, '2026-12-03')
    ],
    collections: [{ id: 'col1', customerId: 'c1', customerName: 'عميل', amount: 1000, date: '2026-12-04', notes: '', createdAt: now }] });
  const { app, store, alerts } = await boot(seed);
  // آخر سعر p1 للعميل = 320 (فاتورة B) رغم سعر اليوم 350
  eq(lastCustomerSalePrice(seed.invoices as any, 'c1', 'p1')?.unitPrice, 320, 'محاكاة: آخر سعر 320');
  ok(await act(app, () => store.addReturn({ invoiceId: '', customerId: 'c1', customerName: 'عميل', date: '2026-12-05',
    items: [retItem(2, 320, { priceSourceInvoiceNumber: 'INV-B', priceSourceDate: '2026-12-03' })], total: 640, refundAmount: 0, notes: '' })) === true,
    `محاكاة: غير مرتبط 2×320 — ${alerts.join(' | ')}`);
  ok(await act(app, () => store.addReturn({ invoiceId: 'A', customerId: 'c1', customerName: 'عميل', date: '2026-12-05',
    items: [{ productId: 'p2', productName: 'صنف2', quantity: 5, unitPrice: 90, total: 450, lineIndex: 1 }], total: 450, refundAmount: 0, notes: '' })) === true,
    'محاكاة: مرتبط 5 من صنف2');
  const d = savedData();
  eq(d.returns[1].total, 405, 'محاكاة: المرتبط بصافي الخصم 5×81');
  eq(d.returns[0].totalCost, 200, 'محاكاة: تكلفة غير المرتبط 200');
  eq(d.returns[1].totalCost, 200, 'محاكاة: تكلفة المرتبط 5×40');
  const profit = computeProfit(d.invoices, d.returns.filter((r: any) => !r.cancelledAt), d.products);
  eq(profit.netProfit, 1055, 'محاكاة: صافي الربح 2800-1100-1045+400=1055');
  ok(profit.known === true, 'محاكاة: الربح معروف كله');
  eq(customerBalance('c1', d), 755, 'محاكاة: رصيد العميل 2800-1045-1000=755');
  eq(d.products.find((x: any) => x.id === 'p1').currentStock, 5, 'محاكاة: مخزون p1');
  eq(d.products.find((x: any) => x.id === 'p2').currentStock, 9, 'محاكاة: مخزون p2');
  await app.unmount();
}

// ── عيوب المراجع المستقل: حدود/وجود، asOf، تعديل/حذف فاتورة، سقف باقٍ ──
{
  // 1) يدوي بلا سقوف/وجود
  const seed = makeData({ customers: [cust], products: [prod(11, 350)], invoices: [] });
  const { app, store, alerts } = await boot(seed);
  ok(await act(app, () => store.addReturn({ invoiceId: '', customerId: 'c1', customerName: 'عميل', date: '2026-12-05', items: [retItem(1, 2000000000, { priceManual: true })], total: 2000000000, refundAmount: 0, notes: '' })) === false, 'يدوي 2 مليار فوق حد البرنامج مرفوض');
  ok(await act(app, () => store.addReturn({ invoiceId: '', customerId: 'c1', customerName: 'عميل', date: '2026-12-05', items: [retItem(2000000, 100, { priceManual: true })], total: 200000000, refundAmount: 0, notes: '' })) === false, 'كمية 2 مليون فوق الحد مرفوضة');
  eq(savedData().products[0].currentStock, 11, 'المخزون ما انفجرش');
  ok(await act(app, () => store.addReturn({ invoiceId: '', customerId: 'ghost', customerName: 'شبح', date: '2026-12-05', items: [retItem(1, 100, { priceManual: true })], total: 100, refundAmount: 0, notes: '' })) === false, 'عميل شبح مرفوض');
  ok(await act(app, () => store.addReturn({ invoiceId: '', customerId: 'c1', customerName: 'عميل', date: '2026-12-05', items: [{ productId: 'ghost', productName: 'شبح', quantity: 1, unitPrice: 100, total: 100, priceManual: true }], total: 100, refundAmount: 0, notes: '' })) === false, 'صنف شبح مرفوض');
  eq(savedData().returns.length, 0, 'لا مرتجع شبح/منفجر اتحفظ');
  await app.unmount();
}
{
  // 1ب) مندوب: يدوي ضخم مرفوض، وفوق الاستلام بتأكيد يسمّي الرقم
  const receipt = { id: 'rec1', representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-01', createdAt: now,
    items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 100 }], totalValue: 1000, paidAmount: 0, notes: '' };
  const seed = makeData({ representatives: [rep], products: [prod(3)], stockReceipts: [receipt], inventoryLayers: [] });
  const { app, store, confirms } = await boot(seed);
  ok(await act(app, () => store.addRepresentativeReturn({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-05',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 0, manualUnitValue: 2000000000 }], totalValue: 0, notes: '' })) === false, 'مندوب يدوي 2 مليار مرفوض');
  ok(await act(app, () => store.addRepresentativeReturn({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-05',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 0, manualUnitValue: 100000 }], totalValue: 200000, notes: '' })) === true, 'مندوب يدوي فوق الاستلام يحفظ بعد تأكيد فقط');
  ok(confirms.some(c => c.includes('200000') && c.includes('1000')), 'تأكيد المندوب يسمّي اليدوي وقيمة الاستلام');
  await app.unmount();
}
{
  // 3) حدّ تاريخ المرتجع: فاتورة مستقبلية لا تُقترح ولا تُكلّف
  const invoices: any[] = [inv('past', [line(5, 250, 80)], 1250, '2026-12-01'), inv('future', [line(5, 300, 100)], 1500, '2026-12-10')];
  eq(lastCustomerSalePrice(invoices, 'c1', 'p1', '2026-12-05')?.unitPrice, 250, 'asOf: اقتراح 250 لا فاتورة 2026-12-10');
  const alloc = allocateUnlinkedReturnCosts(invoices, [], [retItem(2, 250)] as any, '2026-12-05');
  eq(alloc[0].knownCostTotal, 160, 'asOf: تكلفة 2×80 من الماضي لا 200 من المستقبل');
  // إعادة تشغيل سابق قبل فاتورة أحدث لا تستهلك لوط المستقبل
  const prior = [{ id: 'rp', invoiceId: '', customerId: 'c1', date: '2026-12-03', createdAt: now, items: [retItem(5, 250)] }];
  const alloc2 = allocateUnlinkedReturnCosts(invoices, prior, [retItem(2, 300)] as any, '2026-12-12');
  eq(alloc2[0].knownCostTotal, 200, 'سابق استهلك الماضي كله فالجديد من فاتورة 300 بتكلفة 200 لا 180');
  // متجر: مرتجع 2026-12-05 بسعر المستقبل 300 فوق سقف الماضي مرفوض، وبـ250 يحفظ بتكلفة 160
  const seed = makeData({ customers: [cust], products: [prod(5, 350)], invoices: JSON.parse(JSON.stringify(invoices)) });
  const { app, store } = await boot(seed);
  ok(await act(app, () => store.addReturn({ invoiceId: '', customerId: 'c1', customerName: 'عميل', date: '2026-12-05', items: [retItem(2, 300)], total: 600, refundAmount: 0, notes: '' })) === false, 'asOf متجر: سعر مستقبلي فوق سقف الماضي مرفوض');
  ok(await act(app, () => store.addReturn({ invoiceId: '', customerId: 'c1', customerName: 'عميل', date: '2026-12-05', items: [retItem(2, 250)], total: 500, refundAmount: 0, notes: '' })) === true, 'asOf متجر: 250 يحفظ');
  eq(savedData().returns[0].totalCost, 160, 'asOf متجر: تكلفة 160');
  await app.unmount();
}
{
  // 4) تعديل/حذف فاتورة استهلكها مرتجع غير مرتبط سارٍ: منع صريح
  const seed = makeData({ customers: [cust], products: [prod(5, 350)],
    invoices: [inv('new', [line(5, 300, 100)], 1500)],
    inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 5, unitCost: 100, receiptId: 'rec1', date: '2026-12-01' }] });
  const { app, store, alerts } = await boot(seed);
  ok(await act(app, () => store.addReturn({ invoiceId: '', customerId: 'c1', customerName: 'عميل', date: '2026-12-05', items: [retItem(2, 300)], total: 600, refundAmount: 0, notes: '' })) === true, 'مرتجع غير مرتبط سارٍ');
  const editQty = await act(app, () => store.updateInvoice('new', { items: [line(1, 300, 100)], discount: 0 } as any));
  ok(editQty === false, 'تعديل كمية 5→1 ممنوع مع مرتجع غير مرتبط سارٍ');
  ok(alerts.some(a => a.includes('مرتجع غير مرتبط')), 'رسالة المنع تسمّي المرتجع غير المرتبط');
  ok(await act(app, () => store.deleteInvoice('new')) === false, 'حذف الفاتورة ممنوع مع مرتجع غير مرتبط سارٍ');
  const d = savedData();
  eq(d.invoices[0].items[0].quantity, 5, 'الفاتورة كما هي بعد المنع');
  const profit = computeProfit(d.invoices, d.returns.filter((r: any) => !r.cancelledAt), d.products);
  eq(profit.netProfit, 600, 'الربح يفضل 600 لا سالبًا صامتًا');
  // تعديل وصفي يمر، وبعد إلغاء المرتجع الحذف يمر
  ok(await act(app, () => store.updateInvoice('new', { notes: 'ملاحظة' } as any)) !== false, 'تعديل ملاحظة وصفي يمر');
  const retId = savedData().returns[0].id;
  ok(await act(app, () => store.cancelReturn(retId, 'غلط', {})) === true, 'إلغاء المرتجع غير المرتبط');
  ok(await act(app, () => store.deleteInvoice('new')) === true, 'بعد الإلغاء حذف الفاتورة يمر');
  await app.unmount();
}
{
  // 5) اقتراح مستنفد: سقف باقٍ 250 بعد مرتجع سابق، والشاشة تنبّه/تضبط
  const { unlinkedReturnCaps } = await import('../../src/lib/returnPricing');
  const invoices: any[] = [inv('a', [line(1, 300, 100)], 300, '2026-12-01'), inv('b', [line(1, 250, 80)], 250, '2026-11-01')];
  const prior = [{ id: 'rp', invoiceId: '', customerId: 'c1', date: '2026-12-03', createdAt: now, items: [retItem(1, 300)] }];
  const caps = unlinkedReturnCaps(invoices, prior, [retItem(1, 300)] as any, '2026-12-05');
  eq(caps[0].maxValue, 250, 'السقف الباقي 250 رغم اقتراح آخر فاتورة 300');
  const page = readFileSync(new URL('../../src/pages/CustomerReturns.tsx', import.meta.url), 'utf8');
  ok(page.includes('السقف الباقي') && page.includes('قابل للحفظ'), 'الشاشة تنبّه بالسقف الباقي وتضبط المعروض');
  ok(page.includes('invalidMoneyText()') && page.includes('priceEdited'), 'addItem يفحص النص غير الرقمي ووسم التعديل قبل الإضافة');
}

// ── شاشة + إصدار ──
{
  const page = readFileSync(new URL('../../src/pages/CustomerReturns.tsx', import.meta.url), 'utf8');
  ok(page.includes('سعر الوحدة *') && page.includes('lastCustomerSalePrice'), 'خانة سعر مع اقتراح آخر فاتورة');
  ok(!page.includes('product.salePrice') && !page.includes('p.salePrice'), 'لا سعر بيع اليوم في شاشة مرتجع العميل');
  ok(page.includes('clearPriceSuggestion()'), 'تصفير الاقتراح عند تغيير العميل/الصنف');
  const repPage = readFileSync(new URL('../../src/pages/RepresentativeReturns.tsx', import.meta.url), 'utf8');
  ok(repPage.includes('manualUnitValue') && repPage.includes('اكتب قيمة الوحدة يدويًا'), 'خانة قيمة يدوية لمرتجع المندوب');
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  const [maj, min, pat] = String(pkg.version).split('.').map(Number);
  ok(/^\d+\.\d+\.\d+$/.test(pkg.version) && pkg.build?.android?.versionName === pkg.version
    && pkg.build?.android?.versionCode === maj * 1000000 + min * 10000 + pat * 10,
    'الإصدار وversionName وversionCode متطابقون بالصيغة');
}

console.log(`PASS E1004: مرتجع غير مرتبط بقاعدة المالك 1.7.46 — ${checks} فحصاً`);
