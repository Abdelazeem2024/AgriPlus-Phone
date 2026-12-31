/**
 * B4 (U-024/025/026/027/035/059/060/061/065/066/067/068/069/070/076/085/092/093/094):
 * مخزون وتكلفة FIFO واستلام وطبقات — أمثلة عددية ومصفوفة عمليات×صفحات.
 * الرقم الواحد: ربح computeProfit = أرباح/تقارير، قيمة valuationSummary = لوحة،
 * مجموع stockReportRows = تقرير مخزون/تصدير، صافي الحركات = رصيد الصنف،
 * رصيد عميل/مندوب من مصدرهما. كل عملية تُقاس على كل الصفحات المتأثرة.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { consumeLayers } from '../../src/lib/layerCost';
import { summarizeCost } from '../../src/lib/costs';
import { valuationSummary, stockReportRows, stockShortages } from '../../src/lib/stockValue';
import { movementsForExport } from '../../src/lib/movements';
import { openingImportStep, mergeOpeningImport, parseDecimalInput } from '../../src/lib/openingStock';
import { priceReturnItems } from '../../src/lib/returnPricing';
import { computeProfit } from '../../src/lib/profit';
import { customerBalance } from '../../src/lib/statement';
import { repBalance } from '../../src/lib/repBalance';

const now = '2026-12-10T00:00:00.000Z';
const prod = (stock = 0, purchasePrice = 60) => ({ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice, salePrice: 100, minStock: 0, currentStock: stock, category: 'pesticide', notes: '', createdAt: now, updatedAt: now });
const cust = { id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now };
const rep = { id: 'rp1', name: 'مندوب', phone: '', company: '', region: '', notes: '', active: true, createdAt: now, updatedAt: now };
const layer = (id: string, quantity: number, unitCost: number, date: string, receiptId = 'rc-' + id) => ({ id, productId: 'p1', quantity, unitCost, receiptId, date, costUnknown: unitCost > 0 ? undefined : true });
const r2 = (n: number) => Math.round(n * 100) / 100;

/* ── نقية: مستقبلي + شرائح + FIFO ── */
{
  const layers: any[] = [layer('f', 10, 50, '2999-01-01'), layer('k', 10, 70, '2026-01-01')];
  const c: any = consumeLayers(layers, 'p1', 5, { asOfDate: '2026-12-10' } as any);
  assert.strictEqual(c.cost, 350, 'بيع اليوم لا يستهلك طبقة مستقبلية (5×70 لا 5×50)');
  assert.deepStrictEqual((c.slices || []).map((s: any) => [s.quantity, s.unitCost, s.date]), [[5, 70, '2026-01-01']], 'شريحة تكلفة بالمصدر والتاريخ');
  assert.strictEqual(layers[0].quantity, 10, 'المستقبلية لم تُمس');
}
/* ── نقية: تقييم — بلا تاريخ آخرًا، مستقبلي ليس noLayer، يتيمة ليست قيمة ── */
{
  const v: any = valuationSummary([prod(4) as any], [layer('a', 10, 70, '') as any, layer('b', 10, 60, '2026-01-01') as any], '2026-12-10');
  assert.strictEqual(v.value, 240, `قص على الرصيد بترتيب FIFO (بلا تاريخ آخرًا): 4×60=240 لا ${v.value}`);
  const fut: any = valuationSummary([prod(10) as any], [layer('f', 10, 50, '2999-01-01') as any], '2026-12-10');
  assert.strictEqual(fut.value, 0); assert.strictEqual(fut.futureQty, 10);
  const rows = stockReportRows([prod(10) as any], [layer('f', 10, 50, '2999-01-01') as any]);
  assert.strictEqual((rows[0] as any).noLayerQty, 0, 'المستقبلية لا تُحسب «بلا تكلفة»');
  assert.strictEqual((rows[0] as any).futureQty, 10, 'وتظهر مستقبلية في التقرير');
  const orphan: any = valuationSummary([prod(0) as any], [{ ...layer('o', 10, 70, '2026-01-01'), productId: 'gone' } as any], '2026-12-10');
  assert.strictEqual(orphan.value, 0, 'طبقة صنف محذوف لا تدخل قيمة اللوحة');
  assert.strictEqual(orphan.surplusQty, 10, 'وتُسمى فائضًا/يتيمة');
  const sh = stockShortages([{ productId: 'p1', quantity: 5 }], [prod(10) as any], [layer('f', 10, 50, '2999-01-01') as any] as any);
  assert.strictEqual(sh.length, 1, 'المستقبلي لا يغطي نقص اليوم');
  assert.strictEqual(sh[0].available, 0);
}
/* ── نقية: سطر قديم معروف جزئيًا (U-094) ── */
{
  const a = summarizeCost([{ productId: 'p1', productName: 'x', quantity: 10, unitPrice: 100, total: 1000, costAtSale: 60, costShortfallQty: 1 } as any], []);
  assert.strictEqual(a.cost, 540, `9 معروفة×60=540 لا ${a.cost}`); assert.strictEqual(a.unknownQty, 1);
  const b = summarizeCost([{ productId: 'p1', productName: 'x', quantity: 5, unitPrice: 100, total: 500, costAtSale: null, knownQty: 10, knownCostTotal: 600 } as any], []);
  assert.strictEqual(b.cost, 300, 'knownQty تُقص على كمية السطر تناسبيًا'); assert.strictEqual(b.unknownQty, 0);
}
/* ── نقية: حركات REV ظاهرة وصافيها = الرصيد (U-035) ── */
{
  const mv: any[] = [
    { id: '1', productId: 'p1', productName: 'صنف', type: 'out', quantity: 2, reference: 'inv1', date: '2026-12-01', createdAt: now, notes: 'بيع' },
    { id: '2', productId: 'p1', productName: 'صنف', type: 'in', quantity: 2, reference: 'inv1-REV', date: '2026-12-02', createdAt: now, notes: 'إلغاء' },
  ];
  const ex = movementsForExport(mv);
  assert.strictEqual(ex.exported, 2, 'زوج REV لا يُخفى من التصدير');
  assert.strictEqual(ex.rows[0][4], 0, 'الرصيد الجاري بعد العكسي = 0');
}
/* ── نقية: CSV اختيارات متراكمة + بصمة إعادة استيراد + كمية ملتبسة (U-026/065) ── */
{
  const products: any[] = [prod(0)];
  const csv = 'الصنف,الكمية,التكلفة\nصنف,"1,234","2,345"\nصنف,5,"3,456"';
  let step: any = openingImportStep(csv, products, {}, () => 'x' + Math.random());
  assert.ok(step.ambiguities.length >= 2, `التباسات كمية وتكلفة معًا: ${JSON.stringify(step.ambiguities)}`);
  const choices: Record<string, number> = {};
  for (const a of step.ambiguities) choices[a.key || `${a.rowNumber}|${a.raw}`] = a.candidates[1];
  step = openingImportStep(csv, products, choices, () => 'y' + Math.random());
  assert.strictEqual(step.ready, true, `اختيارات متراكمة تُكمل الملف: ${JSON.stringify(step)}`);
  assert.strictEqual(step.lines[0].quantity, 1.234);
  const m1: any = mergeOpeningImport([], step);
  assert.strictEqual(m1.added, 2);
  const m2: any = mergeOpeningImport(m1.lines, step);
  assert.strictEqual(m2.added, 0, 'إعادة نفس الملف لا تضاعف السطور (بصمة)');
  assert.strictEqual(m2.duplicate, true);
  assert.ok(Number.isNaN(parseDecimalInput('1,234')), 'كمية يدوية ملتبسة لا تُقرأ 1234 صامتًا');
  assert.strictEqual(parseDecimalInput('2,5'), 2.5);
}
/* ── نقية: مرتجع عميل ينقل المعروف/المجهول والشرائح تناسبيًا (U-024/059) ── */
{
  const inv: any = { id: 'inv1', number: '1', customerId: 'c1', customerName: 'عميل', date: '2026-12-05', discount: 0, total: 1000, subtotal: 1000,
    items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitPrice: 100, total: 1000, costAtSale: null, knownQty: 5, knownCostTotal: 300, costShortfallQty: 5,
      costSlices: [{ quantity: 5, unitCost: null, date: '2026-01-01', receiptId: 'rcU' }, { quantity: 5, unitCost: 60, date: '2026-01-02', receiptId: 'rcK' }] }] };
  const p1: any = priceReturnItems([{ productId: 'p1', productName: 'صنف', quantity: 5, unitPrice: 100, total: 500, lineIndex: 0 } as any], inv, []);
  assert.strictEqual(p1.pricedItems[0].knownQty ?? 0, 0, 'أول 5 مرتجعة من الشريحة المجهولة الأقدم');
  assert.strictEqual(p1.pricedItems[0].costShortfallQty, 5);
  const p2: any = priceReturnItems([{ productId: 'p1', productName: 'صنف', quantity: 5, unitPrice: 100, total: 500, lineIndex: 0 } as any], inv, [], { alreadyReturnedQtyByLine: new Map([[0, 5]]) } as any);
  assert.strictEqual(p2.pricedItems[0].knownQty, 5); assert.strictEqual(p2.pricedItems[0].knownCostTotal, 300);
  assert.strictEqual(p2.pricedItems[0].costSlices[0].date, '2026-01-02', 'شريحة المرتجع بتاريخ مصدرها لا الفاتورة');
}

/* ── متجر: مصفوفة عمليات×صفحات بأرقام ── */
async function boot(seedExtra: any = {}) {
  const seed = makeData({ customers: [cust], representatives: [rep], products: [prod(0)], ...seedExtra });
  setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed) } });
  const storeMod: any = await import('../../src/db/storage');
  storeMod.restoreMemoryCache(JSON.parse(JSON.stringify(seed)));
  const alerts: string[] = []; const confirms: string[] = [];
  (globalThis as any).window.alert = (m: string) => alerts.push(String(m));
  (globalThis as any).window.confirm = (m: string) => { confirms.push(String(m)); return true; };
  const app = await renderApp();
  return { app, ctx: () => app.ctx() as any, alerts, confirms };
}
const matrix = (d: any) => {
  const profit = computeProfit(d.invoices || [], (d.returns || []).filter((r: any) => !r.cancelledAt), d.products || []);
  const val: any = valuationSummary(d.products, d.inventoryLayers);
  const rows = stockReportRows(d.products, d.inventoryLayers);
  const mv = movementsForExport(d.stockMovements);
  return {
    stock: d.products[0].currentStock, layersQty: r2((d.inventoryLayers || []).reduce((s: number, l: any) => s + l.quantity, 0)),
    dashboardValue: val.value, reportValue: r2(rows.reduce((s, r) => s + r.value, 0)),
    profit: r2(profit.netProfit), profitKnown: profit.known, unknownQty: profit.unknownQty,
    customer: r2(customerBalance('c1', d)), rep: r2(repBalance(d, 'rp1').balance),
    collections: r2((d.collections || []).reduce((s: number, c: any) => s + c.amount, 0)),
    movementsNet: mv.rows.length ? Number(mv.rows[0][4]) : 0,
  };
};
{
  const { app, ctx } = await boot();
  const act = async (fn: () => any) => { let v: any; await app.act(async () => { v = fn(); }); return v; };
  // استلام 10@60 مدفوع 200 ⇒ مخزون10 قيمة600 مندوب مدين له 400
  await act(() => ctx().addStockReceipt({ representativeId: 'rp1', representativeName: 'مندوب', date: '2026-12-01', notes: '', paidAmount: 200, items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 60 }] }));
  let m = matrix(savedData());
  assert.deepStrictEqual([m.stock, m.dashboardValue, m.reportValue, m.rep, m.movementsNet], [10, 600, 600, 400, 10], `استلام: ${JSON.stringify(m)}`);
  // بيع 4×100 مسدد 100 ⇒ مخزون6 قيمة360 ربح160 عميل300 تحصيل100
  await act(() => ctx().addInvoice({ customerId: 'c1', customerName: 'عميل', date: '2026-12-02', notes: '', items: [{ productId: 'p1', productName: 'صنف', quantity: 4, unitPrice: 100, total: 400 }], subtotal: 400, discount: 0, total: 400 }, 100));
  m = matrix(savedData());
  assert.deepStrictEqual([m.stock, m.dashboardValue, m.reportValue, m.profit, m.customer, m.collections, m.movementsNet], [6, 360, 360, 160, 300, 100, 6], `بيع: ${JSON.stringify(m)}`);
  assert.strictEqual(savedData().invoices[0].items[0].costSlices[0].receiptId, savedData().stockReceipts[0].id, 'شريحة البيع بمصدر الاستلام');
  // مرتجع عميل 1 ⇒ مخزون7 قيمة420 ربح120 عميل200
  const invId = savedData().invoices[0].id;
  await act(() => ctx().addReturn({ invoiceId: invId, customerId: 'c1', customerName: 'عميل', date: '2026-12-03', notes: '', total: 100, refundAmount: 0, items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100, lineIndex: 0 }] }));
  m = matrix(savedData());
  assert.deepStrictEqual([m.stock, m.dashboardValue, m.profit, m.customer, m.movementsNet], [7, 420, 120, 200, 7], `مرتجع عميل: ${JSON.stringify(m)}`);
  // تعديل تكلفة الاستلام 60→80 (مستهلك صافٍ 3) ⇒ قيمة7×80=560 ربح بيع صافٍ 300-240=60 مندوب 800-200=600
  const rcId = savedData().stockReceipts[0].id;
  const mvBefore = savedData().stockMovements.length;
  await act(() => ctx().updateStockReceipt(rcId, { representativeId: 'rp1', representativeName: 'مندوب', date: '2026-12-01', notes: '', paidAmount: 200, items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 80 }] }));
  m = matrix(savedData());
  assert.deepStrictEqual([m.stock, m.dashboardValue, m.reportValue, m.profit, m.rep, m.movementsNet], [7, 560, 560, 60, 600, 7], `تعديل استلام بالمصدر: ${JSON.stringify(m)}`);
  assert.strictEqual(savedData().stockMovements.length, mvBefore, 'تعديل تكلفة فقط بلا حركات مخزون مضخّمة');
  assert.strictEqual(savedData().products[0].purchasePrice, 80);
  // مرتجع مندوب 2@80 ⇒ مخزون5 قيمة400 مندوب 600-160=440
  await act(() => ctx().addRepresentativeReturn({ representativeId: 'rp1', representativeName: 'مندوب', date: '2026-12-04', notes: '', totalValue: 0, items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 0 }] }));
  m = matrix(savedData());
  assert.deepStrictEqual([m.stock, m.dashboardValue, m.rep, m.movementsNet], [5, 400, 440, 5], `مرتجع مندوب: ${JSON.stringify(m)}`);
  // حذف مرتجع المندوب ⇒ رجوع كامل
  const rrId = savedData().representativeReturns[0].id;
  await act(() => ctx().deleteRepresentativeReturn(rrId));
  m = matrix(savedData());
  assert.deepStrictEqual([m.stock, m.dashboardValue, m.rep, m.movementsNet], [7, 560, 600, 7], `حذف مرتجع مندوب: ${JSON.stringify(m)}`);
  await app.unmount();
}
/* ── متجر: FIFO تعديل فاتورة + وصفي لا يعيد تسعير + مستقبلي ── */
{
  const { app, ctx } = await boot({ products: [prod(20)], inventoryLayers: [layer('u', 10, 0, '2026-01-01'), layer('k', 10, 70, '2026-01-02')] });
  const act = async (fn: () => any) => { let v: any; await app.act(async () => { v = fn(); }); return v; };
  await act(() => ctx().addInvoice({ customerId: 'c1', customerName: 'عميل', date: '2026-01-03', notes: '', items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitPrice: 100, total: 1000 }], subtotal: 1000, discount: 0, total: 1000 }));
  assert.strictEqual(savedData().invoices[0].items[0].costShortfallQty, 10, 'بيع FIFO يستهلك المجهولة الأقدم');
  const invId = savedData().invoices[0].id;
  await act(() => ctx().updateInvoice(invId, { items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitPrice: 110, total: 1100 }], subtotal: 1100, discount: 0, total: 1100 }));
  assert.strictEqual(savedData().invoices[0].items[0].costShortfallQty, 10, 'تعديل بنود FIFO صارم بلا preferKnown');
  assert.strictEqual(savedData().inventoryLayers.reduce((s: number, l: any) => s + l.quantity * l.unitCost, 0), 700, 'المعروفة باقية 10×70');
  await app.unmount();
}
{
  // بيع مجهول ثم استلام ثم تعديل ملاحظة: لا تحويل مجهول→معروف ولا استهلاك مزدوج
  const { app, ctx } = await boot({ products: [prod(0)] });
  const act = async (fn: () => any) => { let v: any; await app.act(async () => { v = fn(); }); return v; };
  await act(() => ctx().addInvoice({ customerId: 'c1', customerName: 'عميل', date: '2026-12-01', notes: '', items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitPrice: 100, total: 500 }], subtotal: 500, discount: 0, total: 500 }));
  await act(() => ctx().addStockReceipt({ representativeId: 'rp1', representativeName: 'مندوب', date: '2026-12-02', notes: '', paidAmount: 0, items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 60 }] }));
  const invId = savedData().invoices[0].id;
  await act(() => ctx().updateInvoice(invId, { notes: 'وصفي فقط' }));
  assert.strictEqual(savedData().invoices[0].items[0].costAtSale, null, 'تعديل وصفي لا يغيّر ربح فترة ماضية');
  assert.strictEqual(savedData().inventoryLayers[0].quantity, 5, 'طبقة الاستلام لم تُستهلك خفية');
  await app.unmount();
}
/* ── متجر: حذف استلام مكرر/كامل + آخر سعر + قص قبل الحفظ ── */
{
  const receipt = { id: 'rc1', representativeId: 'rp1', representativeName: 'مندوب', date: '2026-12-01', items: [{ productId: 'p1', productName: 'صنف', quantity: 6, unitCost: 60 }, { productId: 'p1', productName: 'صنف', quantity: 6, unitCost: 60 }], totalValue: 720, paidAmount: 0, notes: '', createdAt: now };
  const { app, ctx } = await boot({ products: [prod(10)], stockReceipts: [receipt], inventoryLayers: [layer('a', 10, 60, '2026-12-01', 'rc1')] });
  let ok: any; await app.act(async () => { ok = ctx().deleteStockReceipt('rc1', { silent: true }); });
  assert.strictEqual(ok, false, 'سطرا 6+6 ومتبقٍّ 10 ⇒ مستهلك 2، الحذف مرفوض مجمّعًا');
  assert.strictEqual(savedData().products[0].currentStock, 10);
  await app.unmount();
}
{
  // كامل الاستهلاك: طبقاته صفر وطبقات غيره تفسّر الرصيد كله
  const rcA = { id: 'rcA', representativeId: 'rp1', representativeName: 'مندوب', date: '2026-12-01', items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 60 }], totalValue: 600, paidAmount: 0, notes: '', createdAt: now };
  const rcB = { ...rcA, id: 'rcB', date: '2026-12-02', items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 70 }], totalValue: 700 };
  const { app, ctx } = await boot({ products: [prod(10, 70)], stockReceipts: [rcA, rcB], inventoryLayers: [layer('b', 10, 70, '2026-12-02', 'rcB')] });
  let ok: any; await app.act(async () => { ok = ctx().deleteStockReceipt('rcA', { silent: true }); });
  assert.strictEqual(ok, false, 'حذف كامل الاستهلاك مرفوض ولا يخصم من استلام آخر');
  assert.strictEqual(savedData().products[0].currentStock, 10);
  await app.unmount();
}
{
  const { app, ctx, confirms } = await boot({ products: [prod(0, 55)], inventoryLayers: [layer('u', 10, 0, '2026-01-01', 'old')] });
  // رصيد 0 وطبقة مجهولة 10: استلام 5@60 يقص المجهولة — تأكيد قبل الحفظ، والإلغاء تراجع كامل
  (globalThis as any).window.confirm = (m: string) => { confirms.push(String(m)); return false; };
  let ok: any; await app.act(async () => { ok = ctx().addStockReceipt({ representativeId: 'rp1', representativeName: 'مندوب', date: '2026-12-02', notes: '', paidAmount: 0, items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitCost: 60 }] }); });
  assert.strictEqual(ok, false, 'إلغاء تنبيه القص = لا حفظ');
  assert.strictEqual((savedData().stockReceipts || []).length, 0);
  assert.ok(confirms.some(c => /مجهولة|غير معروفة/.test(c)), 'التنبيه قبل الحفظ يسمّي القص');
  await app.unmount();
}

/* ── بقاء الشرائح في الحفظ/الاستيراد (JSON كامل بلا قائمة بيضاء) ── */
{
  const storeMod: any = await import('../../src/db/storage');
  const data: any = makeData({ products: [prod(5)], inventoryLayers: [{ ...layer('a', 5, 60, '2026-12-01', 'rc1'), originReceiptId: 'rc1', sourceLineIndex: 0 }],
    invoices: [{ id: 'i1', number: '1', customerId: 'c1', customerName: 'عميل', date: '2026-12-02', items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitPrice: 100, total: 500, lineIndex: 0, costSlices: [{ quantity: 5, unitCost: 60, date: '2026-12-01', receiptId: 'rc1' }] }], subtotal: 500, discount: 0, total: 500, paidAmount: 0, remainingAmount: 500, status: 'unpaid', notes: '', createdAt: now, updatedAt: now }],
    openingStockDocs: [{ id: 'od1', number: 'افتتاحي', status: 'draft', date: '2026-12-01', lines: [{ id: 'l1', productId: 'p1', productName: 'صنف', quantity: 5, unitCost: 60, importFingerprint: 'fp1' }], adjustments: [], createdAt: now, updatedAt: now }] });
  const round = storeMod.normalizeData(JSON.parse(JSON.stringify(data)));
  assert.strictEqual(round.invoices[0].items[0].costSlices[0].receiptId, 'rc1', 'شرائح التكلفة تبقى بعد الحفظ/التحميل');
  assert.strictEqual(round.inventoryLayers[0].originReceiptId, 'rc1');
  assert.strictEqual(round.openingStockDocs[0].lines[0].importFingerprint, 'fp1', 'بصمة CSV تبقى');
}
/* ── متجر: مرتجع مندوب نصفه من الاستلام المعدّل (U-068 بالمصدر) ── */
{
  const { app, ctx } = await boot();
  const act = async (fn: () => any) => { let v: any; await app.act(async () => { v = fn(); }); return v; };
  await act(() => ctx().addStockReceipt({ representativeId: 'rp1', representativeName: 'مندوب', date: '2026-12-01', notes: '', paidAmount: 0, items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 60 }] }));
  await act(() => ctx().addStockReceipt({ representativeId: 'rp1', representativeName: 'مندوب', date: '2026-12-02', notes: '', paidAmount: 0, items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 60 }] }));
  await act(() => ctx().addRepresentativeReturn({ representativeId: 'rp1', representativeName: 'مندوب', date: '2026-12-03', notes: '', totalValue: 0, items: [{ productId: 'p1', productName: 'صنف', quantity: 20, unitPrice: 0 }] }));
  assert.strictEqual(savedData().representativeReturns[0].totalValue, 1200, 'مرتجع 20×60');
  const rc1 = savedData().stockReceipts[0].id;
  await act(() => ctx().updateStockReceipt(rc1, { representativeId: 'rp1', representativeName: 'مندوب', date: '2026-12-01', notes: '', paidAmount: 0, items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 80 }] }));
  assert.strictEqual(savedData().representativeReturns[0].totalValue, 1400, 'نصف المرتجع فقط أعيد تسعيره: 10×80+10×60=1400 لا 1600');
  await app.unmount();
}
/* ── متجر: جرد زيادة مجهولة موسومة ومعروفة تحدّث آخر سعر (U-066) ── */
{
  const doc = { id: 'od1', number: 'افتتاحي 1', status: 'approved', date: '2026-12-01', lines: [], adjustments: [], createdAt: now, updatedAt: now };
  const { app, ctx } = await boot({ products: [prod(5, 55)], openingStockDocs: [doc], inventoryLayers: [layer('a', 5, 60, '2026-12-01')] });
  const act = async (fn: () => any) => { let v: any; await app.act(async () => { v = fn(); }); return v; };
  let res: any = await act(() => ctx().addOpeningStocktake('od1', [{ productId: 'p1', newQty: 8 }], { date: '2026-12-05', confirmUnknownIncrease: true }));
  assert.strictEqual(res.ok, true, JSON.stringify(res));
  let d = savedData();
  const unk = d.inventoryLayers.find((l: any) => l.costUnknown);
  assert.ok(unk && unk.quantity === 3, 'زيادة جرد بلا تكلفة = طبقة مجهولة موسومة 3');
  assert.strictEqual(d.products[0].purchasePrice, 55, 'المجهولة لا تمس آخر سعر');
  res = await act(() => ctx().addOpeningStocktake('od1', [{ productId: 'p1', newQty: 10, unitCost: 90 }], { date: '2026-12-06' }));
  assert.strictEqual(res.ok, true, JSON.stringify(res));
  d = savedData();
  assert.strictEqual(d.products[0].purchasePrice, 90, 'زيادة معروفة تحدّث آخر سعر شراء');
  assert.strictEqual(d.products[0].currentStock, 10);
  await app.unmount();
}
console.log('PASS B4: FIFO/شرائح/مستقبلي/حذف وتعديل استلام/CSV/حركات/مصفوفة عمليات×صفحات بأرقام واحدة');
