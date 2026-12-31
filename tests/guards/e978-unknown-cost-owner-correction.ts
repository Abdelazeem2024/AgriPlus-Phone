/** E978 (U-023/U-024/U-029/U-059/U-060/U-068/U-098): مسار تصحيح يدوي
 *  موثّق للمجهول القديم — وسم صريح، بلا تخمين، وانعكاس متسق على
 *  رصيد المندوب وكشفه والربح وقيمة المخزون من تصحيح مصدر واحد. */
import assert from 'node:assert';
import { setupDom } from './lib/harness';

setupDom({});
const fix: any = await import('../../src/lib/unknownCostFix');
const { repBalance } = await import('../../src/lib/repBalance');
const { computeProfit } = await import('../../src/lib/profit');
const { valuationSummary, valueLayers } = await import('../../src/lib/stockValue');
const now = '2026-12-16T10:00:00.000Z';
const prod = { id: 'p1', name: 'صنف', currentStock: 6, purchasePrice: 0, salePrice: 100 };
const baseData = () => ({
  products: [prod],
  representatives: [{ id: 'rp1', name: 'مندوب' }],
  customers: [], collections: [], payments: [], returns: [], openingStockDocs: [],
  stockReceipts: [{ id: 'srU', representativeId: 'rp1', representativeName: 'مندوب', date: '2026-12-01',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 0 }],
    totalValue: 0, paidAmount: 0, costUnknownQty: 10, notes: '', createdAt: now }],
  inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 6, unitCost: 0, costUnknown: true, receiptId: 'srU', date: '2026-12-01' }],
  invoices: [{ id: 'inv1', number: '1', customerId: 'c1', customerName: 'عميل', date: '2026-12-02',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 4, unitPrice: 100, total: 400,
      costUnknown: true, costShortfallQty: 4,
      costSlices: [{ quantity: 4, unitCost: null, date: '2026-12-01', receiptId: 'srU' }] }],
    subtotal: 400, discount: 0, total: 400, notes: '', createdAt: now, updatedAt: now }],
  representativeReturns: [{ id: 'rr1', representativeId: 'rp1', representativeName: 'مندوب', date: '2026-12-03',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 0, costUnknownQty: 2,
      costSlices: [{ quantity: 2, unitCost: null, date: '2026-12-01', receiptId: 'srU' }] }],
    totalValue: 0, costUnknownQty: 2, notes: '', createdAt: now }],
  auditLogs: []
});

// قبل التصحيح: كل الصفحات «مش محسوب» باتساق
{
  const d: any = baseData();
  const issues = fix.listUnknownCostIssues(d);
  assert.ok(issues.length >= 2 && !issues.some((i:any)=>i.kind==='layer'||i.kind==='invoice'), `قائمة المجهول شاملة: ${issues.map((i: any) => i.id).join(',')}`);
  assert.ok(issues.every((i: any) => /مجهول|غير مؤكد/.test(i.label)), 'كل بند موسوم مجهول/غير مؤكد صراحة');
  assert.strictEqual(repBalance(d, 'rp1').balanceKnown, false, 'رصيد المندوب مش محسوب قبل التصحيح');
  assert.strictEqual(computeProfit(d.invoices, d.returns, d.products).known, false, 'الربح غير معروف قبل التصحيح');
  assert.strictEqual(valuationSummary(d.products, d.inventoryLayers).unknownQty, 6, 'المخزون مجهول القيمة قبل التصحيح');

  // رفض بلا مصدر/بلا تكلفة/كمية فوق المجهول/جزئي على مصدر
  assert.strictEqual(fix.applyUnknownCostCorrection(d, 'receipt:srU:0', { unitCost: 50, sourceNote: '' }).ok, false, 'بلا مصدر موثّق مرفوض');
  assert.strictEqual(fix.applyUnknownCostCorrection(d, 'receipt:srU:0', { unitCost: 0, sourceNote: 'فاتورة مورد' }).ok, false, 'تكلفة صفر مرفوضة — مفيش تخمين');
  assert.strictEqual(fix.applyUnknownCostCorrection(d, 'receipt:srU:0', { unitCost: 50, quantity: 11, sourceNote: 'فاتورة مورد' }).ok, false, 'كمية فوق المجهول مرفوضة');
  assert.strictEqual(fix.applyUnknownCostCorrection(d, 'receipt:srU:0', { unitCost: 50, quantity: 5, sourceNote: 'فاتورة مورد' }).ok, false, 'جزئي على مصدر مرفوض بلا توزيع بالحدس');

  // تصحيح المصدر مرة واحدة ينعكس على الكل
  const res = fix.applyUnknownCostCorrection(d, 'receipt:srU:0',
    { unitCost: 50, sourceNote: 'فاتورة مورد رقم ١٢ بتاريخ ١ ديسمبر', correctedAt: now });
  assert.strictEqual(res.ok, true, res.message);
  const nd = res.data;
  assert.strictEqual(nd.stockReceipts[0].totalValue, 500, 'قيمة الاستلام ١٠×٥٠');
  assert.strictEqual(nd.stockReceipts[0].costUnknownQty, undefined, 'وسم مجهول الاستلام اتشال');
  assert.strictEqual(nd.inventoryLayers[0].unitCost, 50, 'الطبقة اتصححت من مصدرها');
  assert.strictEqual(nd.inventoryLayers[0].costUnknown, undefined);
  assert.strictEqual(nd.invoices[0].items[0].knownCostTotal, 200, 'شريحة الفاتورة ٤×٥٠');
  assert.strictEqual(nd.representativeReturns[0].totalValue, 100, 'مرتجع المندوب ٢×٥٠');
  assert.strictEqual(nd.representativeReturns[0].costUnknownQty, undefined);
  const bal = repBalance(nd, 'rp1');
  assert.deepStrictEqual([bal.balanceKnown, bal.balance], [true, 400], 'رصيد المندوب معروف ٥٠٠−١٠٠');
  const profit = computeProfit(nd.invoices, nd.returns, nd.products);
  assert.deepStrictEqual([profit.known, profit.netProfit], [true, 200], 'الربح معروف ٤٠٠−٢٠٠');
  assert.strictEqual(valuationSummary(nd.products, nd.inventoryLayers).value, 300, 'قيمة المخزون ٦×٥٠');
  assert.strictEqual(res.audit.amount, 500, 'سطر التدقيق بيحمل المبلغ');
  assert.ok(res.audit.details.includes('فاتورة مورد رقم ١٢'), 'التدقيق بيحمل المصدر الموثّق');
  assert.strictEqual(nd.stockReceipts[0].items[0].costCorrection.basis, 'owner-entered', 'سجل التصحيح على البند نفسه');
  assert.strictEqual(fix.listUnknownCostIssues(nd).length, 0, 'مفيش مجهول باقي بعد تصحيح المصدر');
  // الأصل ما اتغيّرش (دالة نقية)
  assert.strictEqual(d.stockReceipts[0].totalValue, 0, 'البيانات الأصلية ما اتعدّلتش في مكانها');
}

// قديم مختلط بلا وسم (افتراض آمن) — تصحيح المالك بيحسمه بتوثيق
{
  const d: any = {
    products: [prod], representatives: [{ id: 'rp1', name: 'مندوب' }], customers: [], collections: [],
    payments: [], returns: [], openingStockDocs: [], invoices: [], inventoryLayers: [],
    stockReceipts: [{ id: 'sr1', representativeId: 'rp1', representativeName: 'مندوب', date: '2026-12-01',
      items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 60 }],
      totalValue: 600, paidAmount: 0, notes: '', createdAt: now }],
    representativeReturns: [{ id: 'rrL', representativeId: 'rp1', representativeName: 'مندوب', date: '2026-12-05',
      items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitPrice: 36 }],
      totalValue: 180, notes: '', createdAt: now }],
    auditLogs: []
  };
  const issue = fix.listUnknownCostIssues(d).find((i: any) => i.kind === 'rep-return');
  assert.ok(issue && issue.basis === 'safe-assumption' && /غير مؤكد/.test(issue.label),
    'الافتراض الآمن مسمّى غير مؤكد مش حقيقة');
  assert.strictEqual(repBalance(d, 'rp1').balanceKnown, false);
  const res = fix.applyUnknownCostCorrection(d, issue.id,
    { unitCost: 60, sourceNote: 'كشف المندوب الشهري — الوحدتين بتكلفة الاستلام', correctedAt: now });
  assert.strictEqual(res.ok, true, res.message);
  assert.strictEqual(res.data.representativeReturns[0].totalValue, 300, 'مرتجع قديم ١٨٠+٢×٦٠');
  const bal = repBalance(res.data, 'rp1');
  assert.deepStrictEqual([bal.balanceKnown, bal.balance], [true, 300], 'الرصيد اتحسم ٦٠٠−٣٠٠');
}

// نسبة مصدر + تصحيح جزئي لطبقة مستقلة
{
  const d: any = { products: [prod], representatives: [], customers: [], collections: [], payments: [],
    returns: [], openingStockDocs: [], invoices: [], stockReceipts: [], representativeReturns: [],
    inventoryLayers: [{ id: 'lx', productId: 'p1', quantity: 10, unitCost: 0, costUnknown: true, receiptId: 'stock-adjust', date: '2026-12-01' }],
    auditLogs: [] };
  const res = fix.applyUnknownCostCorrection(d, 'layer:lx',
    { sourceUnitCost: 80, sourceRatioPercent: 50, quantity: 4, sourceNote: 'نصف الكمية من فاتورة المورد بسعر ٨٠', correctedAt: now });
  assert.strictEqual(res.ok, true, res.message);
  const layers = res.data.inventoryLayers;
  assert.ok(layers.some((l: any) => l.quantity === 4 && l.unitCost === 40), 'جزئي ٤×(٨٠×٥٠٪)');
  assert.ok(layers.some((l: any) => l.quantity === 6 && l.costUnknown), 'الباقي ٦ يفضل مجهولًا موسومًا');
  assert.strictEqual(fix.applyUnknownCostCorrection(d, 'layer:lx',
    { sourceUnitCost: 80, sourceRatioPercent: 150, sourceNote: 'نسبة غلط' }).ok, false, 'نسبة فوق ١٠٠٪ مرفوضة');
}

// فاتورة مستقلة + مرتجعها المربوط بنفس التكلفة
{
  const d: any = { products: [prod], representatives: [], customers: [], collections: [], payments: [],
    openingStockDocs: [], stockReceipts: [], representativeReturns: [], inventoryLayers: [],
    invoices: [{ id: 'inv9', number: '9', customerId: 'c1', customerName: 'عميل', date: '2026-12-02',
      items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitPrice: 100, total: 500, costUnknown: true, costShortfallQty: 5 }],
      subtotal: 500, discount: 0, total: 500, notes: '', createdAt: now, updatedAt: now }],
    returns: [{ id: 'ret9', invoiceId: 'inv9', customerId: 'c1', customerName: 'عميل', date: '2026-12-03',
      items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100, total: 200, costUnknown: true, costShortfallQty: 2 }],
      total: 200, totalCost: 0, notes: '', createdAt: now }],
    auditLogs: [] };
  const res = fix.applyUnknownCostCorrection(d, 'invoice:inv9:0',
    { unitCost: 70, sourceNote: 'فاتورة الشراء الأصلية في الدفتر', correctedAt: now });
  assert.strictEqual(res.ok, true, res.message);
  assert.strictEqual(res.data.invoices[0].items[0].knownCostTotal, 350);
  assert.strictEqual(res.data.returns[0].items[0].knownCostTotal, 140, 'المرتجع المربوط نفس تكلفة بيعه');
  assert.strictEqual(res.data.returns[0].totalCost, 140);
  const profit = computeProfit(res.data.invoices, res.data.returns, res.data.products);
  assert.deepStrictEqual([profit.known, profit.netProfit], [true, 90], 'صافي ربح متسق (٥٠٠−٣٥٠)−(٢٠٠−١٤٠)');
}

// U-059: وسم costUnknown يحكم التقييم حتى لو unitCost موجب قديم
assert.strictEqual(valueLayers([{ id: 'a', productId: 'p1', quantity: 3, unitCost: 99, costUnknown: true, receiptId: 'x', date: '2026-12-01' } as any]).unknownQty, 3,
  'طبقة موسومة مجهولة ما بتتقيمش برقم قديم');

console.log('PASS E978: مجهول قديم موسوم صراحة + تصحيح مالك موثّق (تكلفة/نسبة مصدر) بلا تخمين ينعكس على رصيد/كشف/ربح/مخزون باتساق + افتراض آمن يتحسم بتوثيق');
