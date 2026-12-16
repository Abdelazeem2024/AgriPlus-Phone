/**
 * E119: التكلفة «غير معروفة» في بضاعة أول المدة: الكمية تتحسب، القيمة
 * تُستبعد، والسطر يتسمّى في المستند والحركة والسجل والملخص — ومش بيتحول
 * لصفر بصامت في أي مكان.
 *
 * الفرق اللي بيحميه الحارس: صفر تكلفة معناها «ربح كامل قيمة البيع وحالته
 * معروفة» — وده أسوأ من «غير معروف»، لأنه رقم مقبول الشكل وغلط.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { openingTotals, UNKNOWN_COST_LABEL } from '../../src/lib/openingStock';
import { valuationSummary } from '../../src/lib/stockValue';
import { computeProfit } from '../../src/lib/profit';

const now = '2026-12-01T00:00:00.000Z';
const product = (id: string, name: string) => ({
  id, name, tradeName: '', activeIngredient: '', concentration: '', company: '',
  unit: 'عبوة', purchasePrice: 0, salePrice: 100, minStock: 0, currentStock: 0,
  category: 'insecticide' as const, notes: '', createdAt: now, updatedAt: now
});

const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [product('p-unknown', 'بضاعة بتكلفة غير معروفة'), product('p-known', 'بضاعة بتكلفة معروفة')]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();

let docId = '';
await app.act(async () => {
  const doc = app.ctx().createOpeningDoc({ date: '2026-01-01' });
  docId = doc.id;
});
await app.act(async () => {
  app.ctx().updateOpeningDoc(docId, {
    lines: [
      {
        id: 'u1', productId: 'p-unknown', productName: 'بضاعة بتكلفة غير معروفة', unit: 'عبوة',
        quantity: 10, unitCost: null, costKnown: false, supplierCompany: '', representativeId: '',
        representativeName: '', batchNumber: '', expiryDate: '', notes: '', sourceGroup: 'يدوي'
      },
      {
        id: 'k1', productId: 'p-known', productName: 'بضاعة بتكلفة معروفة', unit: 'عبوة',
        quantity: 10, unitCost: 40, costKnown: true, supplierCompany: '', representativeId: '',
        representativeName: '', batchNumber: '', expiryDate: '', notes: '', sourceGroup: 'يدوي'
      }
    ]
  });
});
await app.act(async () => {
  const res = app.ctx().approveOpeningDoc(docId);
  assert.strictEqual(res.ok, true, 'الاعتماد لازم ينجح: ' + JSON.stringify(res.errors));
});

const data = savedData();
const doc = data.openingStockDocs.find((d: any) => d.id === docId);
const unknownLine = doc.lines.find((l: any) => l.productId === 'p-unknown');
const knownLine = doc.lines.find((l: any) => l.productId === 'p-known');

// 1) المستند: السطر متوسّم، ومش متخزّن صفر
assert.strictEqual(unknownLine.costKnown, false, 'السطر فضل متوسّم «غير معروف» بعد الاعتماد');
assert.strictEqual(unknownLine.unitCost, null, 'التكلفة فضلت null — مش صفر');
assert.strictEqual(knownLine.unitCost, 40, 'السطر المعروف تكلفته زي ما هي');

// 2) الطبقة: الكمية موجودة، والتكلفة صفر عشان محرك التكلفة يعتبرها مجهولة
const unknownLayer = data.inventoryLayers.find((l: any) => l.productId === 'p-unknown');
assert.ok(unknownLayer, 'الكمية لازم تدخل كطبقة حتى لو التكلفة مش معروفة');
assert.strictEqual(unknownLayer.quantity, 10, 'الكمية 10 اتسجلت');
assert.strictEqual(unknownLayer.unitCost, 0, 'التكلفة المخزّنة صفر — والمحرك هو اللي بيحوّلها «غير معروفة»');

// 3) الحركة: مسمّاة
const movement = data.stockMovements.find((m: any) => m.productId === 'p-unknown');
assert.ok(movement.notes.includes(UNKNOWN_COST_LABEL),
  `الحركة لازم تسمّي «${UNKNOWN_COST_LABEL}»، نصها: ${movement.notes}`);

// 4) السجل: مسمّى
const audit = data.auditLogs.find((a: any) => a.entity === 'openingStock' && a.action === 'approve');
assert.ok(audit && audit.details.includes('غير معروفة'),
  `سجل الاعتماد لازم يذكر السطور المجهولة، نصه: ${audit && audit.details}`);

// 5) الملخص: القيمة المعروفة بس، والمجهول معدد
const totals = openingTotals(doc.lines);
assert.strictEqual(totals.knownValue, 400, `القيمة المعروفة = 10×40 = 400، طلعت ${totals.knownValue}`);
assert.strictEqual(totals.unknownLines, 1, 'سطر واحد مجهول');
assert.strictEqual(totals.unknownQty, 10, '10 وحدات مجهولة');

// 6) تقييم المخزون: القيمة بتستبعد المجهول، والكمية بتتقال
const valuation = valuationSummary(data.products, data.inventoryLayers);
assert.strictEqual(valuation.value, 400, `قيمة المخزون المعروفة 400، طلعت ${valuation.value}`);
assert.ok(valuation.unknownQty >= 10, `الكمية المجهولة لازم تظهر في التقييم، طلعت ${valuation.unknownQty}`);
assert.strictEqual(valuation.hasUnknown, true, 'التقييم بيقول إن فيه جزء مجهول');

// 7) البيع من البضاعة المجهولة: تكلفة غير معروفة، والربح غير معروف — مش صفر تكلفة
await app.act(async () => {
  app.ctx().addInvoice({
    customerId: 'c1', customerName: 'عميل',
    items: [
      { productId: 'p-unknown', productName: 'بضاعة بتكلفة غير معروفة', quantity: 2, unitPrice: 100, total: 200 },
      { productId: 'p-known', productName: 'بضاعة بتكلفة معروفة', quantity: 2, unitPrice: 100, total: 200 }
    ],
    subtotal: 400, discount: 0, total: 400, notes: '', date: '2026-02-01'
  });
});
const inv = savedData().invoices[0];
const soldUnknown = inv.items.find((i: any) => i.productId === 'p-unknown');
const soldKnown = inv.items.find((i: any) => i.productId === 'p-known');
assert.strictEqual(soldUnknown.costAtSale, null, 'تكلفة البيع من بضاعة مجهولة لازم تكون null');
assert.strictEqual(soldUnknown.costShortfallQty, 2, 'والكمية المجهولة بتتقال');
assert.strictEqual(soldKnown.costAtSale, 40, 'والبضاعة المعروفة تكلفتها 40 زي ما هي');

const profit = computeProfit(savedData().invoices, savedData().returns, savedData().products);
assert.strictEqual(profit.known, false, 'الربح غير معروف طول ما فيه بند تكلفته مش مسجّلة');
assert.strictEqual(profit.cost, 80, `التكلفة المعروفة بس = 2×40 = 80، طلعت ${profit.cost}`);

await app.unmount();
console.log('PASS E119: التكلفة غير المعروفة فضلت غير معروفة في المستند والحركة والسجل والملخص والربح — الكمية اتحسبت والقيمة اتستبعدت');
