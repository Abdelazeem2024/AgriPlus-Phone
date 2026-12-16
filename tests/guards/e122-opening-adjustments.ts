/**
 * E122: بعد الاعتماد مفيش تعديل — فيه تسوية.
 *
 * القاعدة اللي بيحميها الحارس: المستند المعتمد أثر محاسبي. لو اتعدّل، الكميات
 * اللي دخلت المخزون مالهاش مستند يفسّرها. عشان كده التصحيح دفعة إضافية
 * (طبقة جديدة) أو تسوية جرد (الفرق محفوظ بالقديم والجديد)، والأصل مايتلمسش.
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
  unitCost: 10, costKnown: true, supplierCompany: '', representativeId: '',
  representativeName: '', batchNumber: '', expiryDate: '', notes: '', sourceGroup: 'يدوي',
  ...over
});

const seeded = makeData({ products: [product('p1', 'صنف 1')] });
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();

let docId = '';
await app.act(async () => { docId = app.ctx().createOpeningDoc({ date: '2026-01-01' }).id; });
await app.act(async () => { app.ctx().updateOpeningDoc(docId, { lines: [line({ quantity: 10, unitCost: 10 })] }); });
await app.act(async () => { assert.strictEqual(app.ctx().approveOpeningDoc(docId).ok, true, 'الاعتماد نجح'); });

// ── 1) التعديل والحذف والإلغاء على معتمد: كلهم مرفوضين برسالة ──
let upd: { ok: boolean; error?: string } = { ok: true };
await app.act(async () => { upd = app.ctx().updateOpeningDoc(docId, { lines: [line({ quantity: 99 })] }); });
assert.strictEqual(upd.ok, false, 'تعديل مستند معتمد مرفوض');
assert.ok((upd.error || '').includes('تسوية'), 'والرسالة بتوجّه للتسوية: ' + upd.error);

let del: { ok: boolean; error?: string } = { ok: true };
await app.act(async () => { del = app.ctx().deleteOpeningDoc(docId); });
assert.strictEqual(del.ok, false, 'حذف مستند معتمد مرفوض');

let can: { ok: boolean; error?: string } = { ok: true };
await app.act(async () => { can = app.ctx().cancelOpeningDoc(docId); });
assert.strictEqual(can.ok, false, 'إلغاء مستند معتمد مرفوض — الكميات دخلت المخزون');

assert.strictEqual(savedData().products.find((p: any) => p.id === 'p1').currentStock, 10, 'الرصيد زي ما هو بعد كل المحاولات');

// ── 2) دفعة إضافية: طبقة جديدة بتكلفتها، والأصل مايتغيّرش ──
const originalLines = JSON.stringify(savedData().openingStockDocs.find((d: any) => d.id === docId).lines);
let extra: { ok: boolean; errors: string[] } = { ok: false, errors: [] };
await app.act(async () => {
  extra = app.ctx().addOpeningExtraLot(docId, [line({ productId: 'p1', productName: 'صنف 1', quantity: 5, unitCost: 14 })], { date: '2026-01-10', notes: 'دفعة ناقصة' });
});
assert.strictEqual(extra.ok, true, 'الدفعة الإضافية اتقبلت: ' + JSON.stringify(extra.errors));

let d = savedData();
let doc = d.openingStockDocs.find((x: any) => x.id === docId);
assert.strictEqual(doc.lines.length, 1, 'سطور الأصل ما اتغيّرتش');
assert.strictEqual(JSON.stringify(doc.lines), originalLines, 'الأصل محفوظ بالحرف');
assert.strictEqual(doc.adjustments.length, 1, 'التسوية مسجّلة في المستند');
assert.strictEqual(doc.adjustments[0].kind, 'extra_lot', 'نوعها دفعة إضافية');
assert.strictEqual(doc.adjustments[0].beforeValue, 100, 'القيمة قبل = 10×10 = 100');
assert.strictEqual(doc.adjustments[0].afterValue, 170, 'القيمة بعد = 100 + 5×14 = 170 — الاتنين محفوظين');
assert.strictEqual(d.products.find((p: any) => p.id === 'p1').currentStock, 15, 'الرصيد بقى 15');
const layers = d.inventoryLayers.filter((l: any) => l.productId === 'p1');
assert.strictEqual(layers.length, 2, 'طبقتين: الأصل والدفعة');
assert.deepStrictEqual(layers.map((l: any) => l.unitCost).sort((a: number, b: number) => a - b), [10, 14], 'كل طبقة بتكلفتها');
const adjMovement = d.stockMovements.find((m: any) => m.type === 'opening_adjust');
assert.ok(adjMovement && adjMovement.notes.includes('دفعة إضافية'), 'حركة الدفعة مسجّلة ومسمّاة: ' + (adjMovement && adjMovement.notes));

// ── 3) تسوية جرد بالنقص: الفرق بيتحفظ، والطبقات بتتخصم من الأقدم ──
let st: { ok: boolean; errors: string[] } = { ok: false, errors: [] };
await app.act(async () => {
  st = app.ctx().addOpeningStocktake(docId, [{ productId: 'p1', newQty: 12 }], { notes: 'جرد فعلي' });
});
assert.strictEqual(st.ok, true, 'تسوية الجرد اتقبلت: ' + JSON.stringify(st.errors));
d = savedData();
doc = d.openingStockDocs.find((x: any) => x.id === docId);
const take = doc.adjustments[1];
assert.strictEqual(take.kind, 'stocktake', 'نوعها تسوية جرد');
assert.deepStrictEqual(
  { oldQty: take.stocktake[0].oldQty, newQty: take.stocktake[0].newQty, diff: take.stocktake[0].diff },
  { oldQty: 15, newQty: 12, diff: -3 },
  'القديم والجديد والفرق كلهم محفوظين'
);
assert.strictEqual(d.products.find((p: any) => p.id === 'p1').currentStock, 12, 'الرصيد بقى 12');
const afterTake = d.inventoryLayers.filter((l: any) => l.productId === 'p1');
const totalQty = afterTake.reduce((s: number, l: any) => s + l.quantity, 0);
assert.strictEqual(totalQty, 12, `مجموع الطبقات لازم يساوي الرصيد 12، طلع ${totalQty}`);
assert.strictEqual(afterTake.find((l: any) => l.unitCost === 10).quantity, 7, 'النقص اتخصم من أقدم طبقة (10 ← 7)');
assert.strictEqual(take.beforeValue, 170, 'القيمة قبل التسوية محفوظة');
assert.ok(take.afterValue < take.beforeValue, 'وبعدها أقل — الاتنين محفوظين');

// ── 4) تسوية جرد بالزيادة: طبقة جديدة ──
await app.act(async () => {
  app.ctx().addOpeningStocktake(docId, [{ productId: 'p1', newQty: 20, unitCost: 9 }], { notes: 'زيادة جرد' });
});
d = savedData();
assert.strictEqual(d.products.find((p: any) => p.id === 'p1').currentStock, 20, 'الرصيد بقى 20');
const added = d.inventoryLayers.filter((l: any) => l.productId === 'p1' && l.unitCost === 9);
assert.strictEqual(added.length, 1, 'الزيادة دخلت كطبقة بتكلفتها');
assert.strictEqual(added[0].quantity, 8, 'بكمية الفرق 8');

// ── 5) تسوية على مسودة مرفوضة ──
let draftId = '';
await app.act(async () => { draftId = app.ctx().createOpeningDoc({ date: '2026-02-01' }).id; });
let bad: { ok: boolean; errors: string[] } = { ok: true, errors: [] };
await app.act(async () => { bad = app.ctx().addOpeningExtraLot(draftId, [line({})]); });
assert.strictEqual(bad.ok, false, 'دفعة إضافية على مسودة مرفوضة');

// ── 6) طرق الإدخال التلاتة: يدوي / استيراد / مجمّع ──
const modeOf = (id: string) => savedData().openingStockDocs.find((d: any) => d.id === id).entryMode;
let modeId = '';
await app.act(async () => { modeId = app.ctx().createOpeningDoc({ date: '2026-05-01' }).id; });
assert.strictEqual(modeOf(modeId), 'manual', 'المستند الجديد «يدوي»');

await app.act(async () => {
  app.ctx().updateOpeningDoc(modeId, { lines: [line({ quantity: 1, unitCost: 5, sourceGroup: 'يدوي' })] });
});
assert.strictEqual(modeOf(modeId), 'manual', 'سطور مكتوبة بيد = «يدوي»');

await app.act(async () => {
  app.ctx().updateOpeningDoc(modeId, { lines: [line({ quantity: 1, unitCost: 5, sourceGroup: 'استيراد' })] });
});
assert.strictEqual(modeOf(modeId), 'import', 'سطر جاي من ملف = «استيراد» (وأقوى من التجميع)');

// المستخدم بنى المستند من شاشة التجميع
await app.act(async () => {
  app.ctx().updateOpeningDoc(modeId, { lines: [line({ quantity: 1, unitCost: 5, sourceGroup: 'يدوي' })], entryMode: 'aggregated' });
});
assert.strictEqual(modeOf(modeId), 'aggregated', 'بناء المستند من التجميع = «مجمّع»');
await app.act(async () => {
  app.ctx().updateOpeningDoc(modeId, { lines: [line({ quantity: 2, unitCost: 5, sourceGroup: 'يدوي' })] });
});
assert.strictEqual(modeOf(modeId), 'aggregated', 'و«مجمّع» بيفضل لاصق على المستند بعد كده');

await app.act(async () => {
  app.ctx().updateOpeningDoc(modeId, { lines: [line({ quantity: 2, unitCost: 5, sourceGroup: 'استيراد' })] });
});
assert.strictEqual(modeOf(modeId), 'import', 'ولو دخل سطر من ملف بعد كده، «استيراد» بيغلب');

// ── 7) تسوية برصيد سالب مرفوضة ──
let neg: { ok: boolean; errors: string[] } = { ok: true, errors: [] };
await app.act(async () => { neg = app.ctx().addOpeningStocktake(docId, [{ productId: 'p1', newQty: -5 }]); });
assert.strictEqual(neg.ok, false, 'رصيد جرد سالب مرفوض');

await app.unmount();
console.log('PASS E122: بعد الاعتماد مفيش تعديل — دفعة إضافية بطبقة جديدة وتسوية جرد بالقديم والجديد، والأصل محفوظ بالحرف');
