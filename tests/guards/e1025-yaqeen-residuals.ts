/** E1025: بقايا المحقق العدائي — قاعدة اليقين أو التأكد (2026-12-30).
 * سلوكيًا بالأرقام: 1 ملغي فارغ، 10 سقف تكلفة، 11 تقدير الحجم،
 * 13 رسالة خصم المرتجع من المتجر، 16 أرقام عربية، 17 بوابة الجرد في المتجر. */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, savedData, STORAGE_KEY } from './lib/harness';
let n = 0; const ok = (v: any, l: string) => { n++; assert.ok(v, l); };

// 16: مبلغ بالأرقام العربية يُقرأ ثم يُرفض بالسقف لا برسالة مضللة
const ex: any = await import('../../src/lib/expenses');
const ar = ex.validateExpense({ category: 'نقل', amount: '٩٠٠٠٠٠٠٠٠٠', date: '2026-12-30' });
ok(ar.ok === false && /مليار|سقف|أكبر من/.test(ar.error) && !/لازم يكون أكبر من صفر/.test(ar.error),
  'arabic 9e9 rejected by cap, got: ' + JSON.stringify(ar));
const ar2 = ex.validateExpense({ category: 'نقل', amount: '٥٠٠٫٥٠', date: '2026-12-30' });
ok(ar2.ok === true && ar2.value.amount === 500.5, 'arabic 500.50 accepted');

// 10: تكلفة تصحيح فوق المليار مرفوضة بالاسم
const uc: any = await import('../../src/lib/unknownCostFix');
const d10: any = { products: [{ id: 'p1', name: 'كالسيوم', currentStock: 10 }],
  inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 10, unitCost: 0, costUnknown: true, receiptId: 'gap', date: '' }],
  stockReceipts: [], openingStockDocs: [], invoices: [], returns: [], representativeReturns: [] };
const issue = uc.listUnknownCostIssues(d10)[0];
const bad = uc.applyUnknownCostCorrection(d10, issue.id, { unitCost: 1e12, sourceNote: 'فاتورة مورد' });
ok(bad.ok === false && /مليار/.test(bad.message), 'unitCost 1e12 rejected: ' + bad.message);
const good = uc.applyUnknownCostCorrection(d10, issue.id, { unitCost: 60, sourceNote: 'فاتورة مورد' });
ok(good.ok === true, 'unitCost 60 accepted');

// 11: تقدير الحجم يحسب بنود الفواتير والتسويات
const st: any = await import('../../src/db/storage');
const big: any = { invoices: Array.from({ length: 50000 }, () => ({ items: Array.from({ length: 20 }, () => ({})) })),
  customerSettlements: Array.from({ length: 100000 }, () => ({})) };
const est = st.estimateDataBytes(big);
ok(est >= 48 * 1024 * 1024, '50k x20 lines + 100k settlements estimate warns, est MB=' + Math.round(est / 1048576));
ok(st.getDataCeilingState(big).level !== 'ok', 'ceiling state not ok');

// 1 + 13 + 17: متجر فعلي
const now = '2026-12-30T00:00:00.000Z';
const shop = makeData({
  customers: [{ id: 'c1', name: 'عميل', openingBalance: 0, createdAt: now }],
  products: [{ id: 'p1', name: 'كالسيوم', unit: 'عبوة', purchasePrice: 60, salePrice: 100, currentStock: 5, createdAt: now }],
  invoices: [{ id: 'i1', number: '1', customerId: 'c1', customerName: 'عميل', date: '2026-12-01',
    items: [{ productId: 'p1', productName: 'كالسيوم', quantity: 1, unitPrice: 100, total: 100, costAtSale: 60 }],
    subtotal: 100, discount: 10, total: 90, paidAmount: 90, createdAt: now }],
  collections: [{ id: 'k1', customerId: 'c1', amount: 90, date: '2026-12-01', createdAt: now }],
  openingStockDocs: [
    { id: 'o1', status: 'approved', date: '2026-12-01', approvedValue: 300,
      lines: [{ productId: 'p1', quantity: 5, unitCost: 60, layerId: 'l1' }] },
    { id: 'o2', status: 'cancelled', date: '2026-12-02', approvedValue: 0, lines: [] }
  ],
  inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 5, unitCost: 60, receiptId: 'o1', date: '2026-12-01' }],
  auditLogs: []
});
setupDom({ storage: { [STORAGE_KEY]: JSON.stringify(shop) } });
const W = () => (globalThis as any);
const alerts: string[] = [];
W().window.alert = (m: string) => alerts.push(String(m));
W().window.confirm = () => true;
const app = await renderApp();
const ctx: any = app.ctx();

// 1: استيراد شامل فيه مستند ملغي فارغ لا يُرفض
const file = JSON.parse(JSON.stringify(shop));
const res = await st.importFromJSON(JSON.stringify(file), { acknowledgeMissing: true, acknowledgeLocks: true });
ok(res.success === true, 'cancelled empty opening doc imports: ' + res.message);

// 17: زيادة جرد بلا تكلفة بلا تأكيد صريح مرفوضة بالاسم في المتجر
let r17: any;
await app.act(async () => { r17 = ctx.addOpeningStocktake('o1', [{ productId: 'p1', newQty: 10, unitCost: null }], { requestId: 'e1025-a' }); });
ok(r17.ok === false && r17.errors.join(' ').includes('كالسيوم'), 'unknown increase gated in store: ' + JSON.stringify(r17));
await app.act(async () => { r17 = ctx.addOpeningStocktake('o1', [{ productId: 'p1', newQty: 10, unitCost: null }],
  { requestId: 'e1025-b', confirmUnknownIncrease: true }); });
ok(r17.ok === true, 'confirmed unknown increase saves');
const saved: any = savedData();
ok((saved.inventoryLayers || []).some((l: any) => l.quantity === 5 && l.costUnknown === true),
  'unknown layer 5 saved after confirm');

// 13: مسترد أكبر من إجمالي مرتجع مخصوم — الرسالة تذكر الخصم والفرق
alerts.length = 0;
let r13: any;
await app.act(async () => {
  r13 = ctx.addReturn({ customerId: 'c1', customerName: 'عميل', invoiceId: 'i1', date: '2026-12-05',
    items: [{ productId: 'p1', productName: 'كالسيوم', quantity: 1, unitPrice: 100, total: 100, lineIndex: 0 }],
    total: 90, refundAmount: 100, notes: '' }, { requestId: 'e1025-ret' });
});
ok(r13 === false, 'refund above discounted total refused');
ok(alerts.some(a => a.includes('خصم 10') && a.includes('الفرق 10')),
  'refusal names discount and difference: ' + JSON.stringify(alerts));

console.log(`e1025-yaqeen-residuals: ${n} checks PASS`);
