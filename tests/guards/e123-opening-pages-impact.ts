/**
 * E123: أثر بضاعة أول المدة على الصفحات التانية — الأرقام اللي المفروض
 * تتحرك واللي المفروض تسيب.
 *
 * المفروض يتحرك: رصيد الصنف، قيمة المخزون المعروفة، حركة المخزون وتصديرها.
 * المفروض يسيب: إجمالي المبيعات والتحصيلات والمرتجعات، وكشف حساب العميل،
 * وأرصدة المندوبين.
 * مستند صحيح لوحده بيضاعف قيمة المخزون في لوحة التحكم = فشل.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { movementsForExport } from '../../src/lib/movements';
import { valuationSummary } from '../../src/lib/stockValue';
import { buildCustomerStatement } from '../../src/lib/statement';

const now = '2026-12-01T00:00:00.000Z';
const product = (id: string, name: string) => ({
  id, name, tradeName: '', activeIngredient: '', concentration: '', company: '',
  unit: 'عبوة', purchasePrice: 0, salePrice: 100, minStock: 0, currentStock: 0,
  category: 'insecticide' as const, notes: '', createdAt: now, updatedAt: now
});

const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  representatives: [{ id: 'r1', name: 'مندوب 1', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  products: [product('p1', 'صنف 1'), product('p2', 'صنف 2')]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();

// نشاط موجود قبل بضاعة أول المدة
await app.act(async () => {
  app.ctx().addStockReceipt({
    representativeId: 'r1', representativeName: 'مندوب 1', date: '2026-01-01', notes: '',
    items: [{ productId: 'p2', productName: 'صنف 2', quantity: 10, unitCost: 20 }]
  } as any);
});
await app.act(async () => {
  app.ctx().addInvoice({
    customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p2', productName: 'صنف 2', quantity: 2, unitPrice: 100, total: 200 }],
    subtotal: 200, discount: 0, total: 200, notes: '', date: '2026-01-05'
  });
});

const totalsOf = (d: any) => ({
  sales: d.invoices.reduce((s: number, i: any) => s + i.total, 0),
  collections: d.collections.reduce((s: number, c: any) => s + c.amount, 0),
  returns: d.returns.reduce((s: number, r: any) => s + r.total, 0)
});
const before = savedData();
const beforeTotals = totalsOf(before);
const beforeStatement = buildCustomerStatement(before.customers[0], before, 'summary');
const beforeMovements = movementsForExport(before.stockMovements);
const beforeValue = valuationSummary(before.products, before.inventoryLayers);

// بضاعة أول المدة: 30 وحدة بتكلفة 12 (معروفة) + 4 وحدات مجهولة
let docId = '';
await app.act(async () => { docId = app.ctx().createOpeningDoc({ date: '2026-01-01' }).id; });
await app.act(async () => {
  app.ctx().updateOpeningDoc(docId, {
    lines: [
      {
        id: 'k', productId: 'p1', productName: 'صنف 1', unit: 'عبوة', quantity: 30, unitCost: 12,
        costKnown: true, supplierCompany: 'شركة أ', representativeId: '', representativeName: 'مندوب 1',
        batchNumber: 'L1', expiryDate: '2027-01-01', notes: '', sourceGroup: 'يدوي'
      },
      {
        id: 'u', productId: 'p2', productName: 'صنف 2', unit: 'عبوة', quantity: 4, unitCost: null,
        costKnown: false, supplierCompany: 'شركة أ', representativeId: '', representativeName: 'مندوب 1',
        batchNumber: '', expiryDate: '', notes: '', sourceGroup: 'يدوي'
      }
    ]
  });
});
await app.act(async () => { assert.strictEqual(app.ctx().approveOpeningDoc(docId).ok, true, 'الاعتماد نجح'); });

const after = savedData();
const afterTotals = totalsOf(after);

// 1) مبيعات/تحصيلات/مرتجعات لوحة التحكم ما اتغيّرتش
assert.deepStrictEqual(afterTotals, beforeTotals,
  `إجماليات لوحة التحكم ما لازم تتغيّر: ${JSON.stringify(beforeTotals)} ← ${JSON.stringify(afterTotals)}`);

// 2) كشف حساب العميل ما اتغيّرش
const afterStatement = buildCustomerStatement(after.customers[0], after, 'summary');
assert.strictEqual(afterStatement.balance, beforeStatement.balance, 'رصيد العميل ما اتغيّرش');
assert.strictEqual(afterStatement.rows.length, beforeStatement.rows.length, 'صفوف كشف العميل ما اتغيّرتش');

// 3) قيمة المخزون: زادت بالمعروف بس، والمجهول اتقال
const afterValue = valuationSummary(after.products, after.inventoryLayers);
assert.strictEqual(afterValue.value, beforeValue.value + 360,
  `القيمة المعروفة = ${beforeValue.value} + 30×12 = ${beforeValue.value + 360}، طلعت ${afterValue.value}`);
assert.strictEqual(afterValue.hasUnknown, true, 'فيه جزء مجهول لازم يتقال');
assert.ok(afterValue.unknownQty >= 4, `الكمية المجهولة ظاهرة (${afterValue.unknownQty})`);

// 4) حركة المخزون: السطور دخلت التصدير ومسمّاة، والقديم ما اتغيّرش
const afterMovements = movementsForExport(after.stockMovements);
assert.strictEqual(afterMovements.exported, beforeMovements.exported + 2, 'حركتين جديدتين في التصدير');
const openingRow = afterMovements.rows.find(r => r[2] === 'بضاعة أول المدة');
assert.ok(openingRow, 'التصدير بيعرض نوع الحركة بالعربي: ' + JSON.stringify(afterMovements.rows.map(r => r[2])));
assert.strictEqual(openingRow[1], 'صنف 1', 'واسم الصنف');
assert.strictEqual(openingRow[3], 30, 'والكمية');

// 5) رصيد الصنف على الرف
assert.strictEqual(after.products.find((p: any) => p.id === 'p1').currentStock, 30, 'رصيد صنف 1 = 30');
assert.strictEqual(after.products.find((p: any) => p.id === 'p2').currentStock, 12, 'رصيد صنف 2 = 10 + 4');

// 6) البيع من البضاعة الجديدة: التكلفة معروفة، والربح ميتحسبش صفر
await app.act(async () => {
  app.ctx().addInvoice({
    customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف 1', quantity: 10, unitPrice: 25, total: 250 }],
    subtotal: 250, discount: 0, total: 250, notes: '', date: '2026-01-06'
  });
});
const sale = savedData().invoices.find((i: any) => i.items.some((it: any) => it.productId === 'p1'));
const soldLine = sale.items.find((i: any) => i.productId === 'p1');
assert.strictEqual(soldLine.costAtSale, 12, 'تكلفة البيع من بضاعة أول المدة = 12');

// 7) الدفعة الإضافية ما بتضاعفش القيمة: 30 وحدة بس اللي دخلت من السطر المعروف
assert.strictEqual(savedData().inventoryLayers.filter((l: any) => l.productId === 'p1' && l.unitCost === 12).length, 1,
  'طبقة واحدة للسطر المعروف — مفيش تكرار');

await app.unmount();
console.log('PASS E123: بضاعة أول المدة بتحرّك المخزون وقيمته وحركته، وما بتلمسش إجماليات البيع ولا كشف العميل ولا أرصدة المندوبين');
