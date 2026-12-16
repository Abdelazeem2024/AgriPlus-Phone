/**
 * E118: بضاعة أول المدة بتكوّن طبقات تكلفة بترتيب البيع (FIFO) بالظبط زي
 * استلام من مندوب — مش «حاجة شبهه».
 *
 * ليه ده مهم: لو الطبقات اختلفت، بيع من بضاعة أول المدة هيحسب تكلفة غير
 * اللي بيحسبه بيع من بضاعة مشتراة، والاتنين هيتفرّقوا في تقرير الأرباح بعد
 * شهر. الحارس بيمشي المسار الحقيقي (المتجر) ويقارن الرقمين، وكمان بيخلط
 * دفعتين بتكلفتين مختلفة عشان يتأكد إن الترتيب نفسه واحد.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-01T00:00:00.000Z';
const product = (id: string, name: string) => ({
  id, name, tradeName: '', activeIngredient: '', concentration: '', company: '',
  unit: 'عبوة', purchasePrice: 0, salePrice: 100, minStock: 0, currentStock: 0,
  category: 'insecticide' as const, notes: '', createdAt: now, updatedAt: now
});
const line = (over: Record<string, unknown> = {}) => ({
  id: `l-${Math.random().toString(36).slice(2, 8)}`,
  productId: 'p1', productName: 'صنف 1', unit: 'عبوة', quantity: 10,
  unitCost: 30, costKnown: true, supplierCompany: '', representativeId: '',
  representativeName: '', batchNumber: '', expiryDate: '', notes: '', sourceGroup: 'يدوي',
  ...over
});

const seeded = makeData({
  representatives: [{ id: 'r1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [product('p1', 'صنف من بضاعة أول المدة'), product('p2', 'صنف من فاتورة شراء'), product('p3', 'صنف مختلط')]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();

// ── 1) بضاعة أول المدة: 10 وحدات بتكلفة 30 ──
let docId = '';
await app.act(async () => {
  const doc = app.ctx().createOpeningDoc({ date: '2026-01-01', createdBy: 'صاحب المحل' });
  docId = doc.id;
});
await app.act(async () => {
  app.ctx().updateOpeningDoc(docId, {
    lines: [
      line({ productId: 'p1', productName: 'صنف من بضاعة أول المدة', quantity: 10, unitCost: 30 }),
      line({ productId: 'p3', productName: 'صنف مختلط', quantity: 5, unitCost: 10 })
    ]
  });
});
await app.act(async () => {
  const res = app.ctx().approveOpeningDoc(docId);
  assert.strictEqual(res.ok, true, 'الاعتماد لازم ينجح: ' + JSON.stringify(res.errors));
});

const afterApprove = savedData();
const doc = afterApprove.openingStockDocs.find((d: any) => d.id === docId);
assert.strictEqual(doc.status, 'approved', 'المستند بقى معتمد');
assert.ok(doc.number.startsWith('OPN-20260101-'), `رقم المستند لازم يبدأ بتاريخه: ${doc.number}`);

const openingLayer = afterApprove.inventoryLayers.find((l: any) => l.productId === 'p1');
assert.ok(openingLayer, 'الاعتماد لازم يكوّن طبقة تكلفة');
assert.strictEqual(openingLayer.quantity, 10, 'كمية الطبقة = كمية السطر');
assert.strictEqual(openingLayer.unitCost, 30, 'تكلفة الطبقة = تكلفة السطر');
assert.strictEqual(openingLayer.receiptId, docId, 'الطبقة مربوطة بالمستند اللي كوّنها');

const openingMovement = afterApprove.stockMovements.find((m: any) => m.productId === 'p1');
assert.ok(openingMovement, 'الاعتماد لازم يسجّل حركة مخزون');
assert.strictEqual(openingMovement.type, 'opening', 'نوع الحركة بضاعة أول المدة');
assert.strictEqual(openingMovement.quantity, 10, 'كمية الحركة = 10');
assert.strictEqual(afterApprove.products.find((p: any) => p.id === 'p1').currentStock, 10, 'رصيد الصنف زاد 10');

// ── 2) نفس الكمية من فاتورة شراء عادية ──
await app.act(async () => {
  app.ctx().addStockReceipt({
    representativeId: 'r1', representativeName: 'مندوب', date: '2026-01-02', notes: '',
    items: [{ productId: 'p2', productName: 'صنف من فاتورة شراء', quantity: 10, unitCost: 30 }]
  } as any);
});

// ── 3) بيع وحدة من كل واحد: التكلفة لازم تطلع نفس الرقم ──
await app.act(async () => {
  app.ctx().addInvoice({
    customerId: 'c1', customerName: 'عميل',
    items: [
      { productId: 'p1', productName: 'صنف من بضاعة أول المدة', quantity: 2, unitPrice: 100, total: 200 },
      { productId: 'p2', productName: 'صنف من فاتورة شراء', quantity: 2, unitPrice: 100, total: 200 }
    ],
    subtotal: 400, discount: 0, total: 400, notes: '', date: '2026-02-01'
  });
});
const inv = savedData().invoices[0];
const fromOpening = inv.items.find((i: any) => i.productId === 'p1');
const fromPurchase = inv.items.find((i: any) => i.productId === 'p2');
assert.strictEqual(fromOpening.costAtSale, 30, `بيع من بضاعة أول المدة تكلفته 30، طلعت ${JSON.stringify(fromOpening.costAtSale)}`);
assert.strictEqual(fromOpening.costAtSale, fromPurchase.costAtSale,
  'التكلفة من بضاعة أول المدة لازم تساوي التكلفة من فاتورة شراء بنفس السعر');
assert.ok(!fromOpening.costShortfallQty, 'مفيش نقص تكلفة — الطبقة غطّت الكمية');

// ── 4) خلط دفعة أول المدة باستلام لاحق بتكلفة مختلفة: نفس ترتيب FIFO ──
await app.act(async () => {
  app.ctx().addStockReceipt({
    representativeId: 'r1', representativeName: 'مندوب', date: '2026-01-05', notes: '',
    items: [{ productId: 'p3', productName: 'صنف مختلط', quantity: 5, unitCost: 20 }]
  } as any);
});
await app.act(async () => {
  app.ctx().addInvoice({
    customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p3', productName: 'صنف مختلط', quantity: 7, unitPrice: 100, total: 700 }],
    subtotal: 700, discount: 0, total: 700, notes: '', date: '2026-02-02'
  });
});
const mixed = savedData().invoices.find((i: any) => i.items.some((it: any) => it.productId === 'p3'));
const mixedLine = mixed.items.find((i: any) => i.productId === 'p3');
const expected = (5 * 10 + 2 * 20) / 7; // الأقدم أولاً: 5 من طبقة أول المدة ثم 2 من الاستلام
assert.ok(Math.abs(mixedLine.costAtSale - expected) < 1e-9,
  `متوسط التكلفة لازم ${expected} (5×10 ثم 2×20)، طلع ${mixedLine.costAtSale}`);

await app.unmount();
console.log('PASS E118: طبقات بضاعة أول المدة بتدخل محرك التكلفة زي الاستلام بالظبط (30 = 30، وFIFO واحد)');
