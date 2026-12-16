/**
 * E142: توكن الضغطة على مستندات أول المدة — نفس الضغطة مرة واحدة، والعمليات
 * المتطابقة في وقتين مختلفين مسموحة.
 *
 * العيب المقيس على الشجرة القديمة (2a00407b): دوسة مزدوجة على «إنشاء مستند»
 * طلّعت مستندين (OPN-20261201-0001 و OPN-20261201-0002)، ودوسة مزدوجة على
 * «دفعة إضافية» طلّعت دفعتين والمخزون بقى ١٨ بدل ١٤.
 *
 * الحارس بيقيس الحالتين مع الضابط:
 *  - نفس التوكن مرتين ⇒ مستند واحد / دفعة واحدة / تسوية واحدة.
 *  - توكنين مختلفين بنفس المدخلات ⇒ عمليتين (حاجة مشروعة).
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-12T00:00:00.000Z';
const seeded = makeData({
  products: [{
    id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 0, salePrice: 20, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now
  }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const W = () => (globalThis as any).window;
W().alert = () => {};
W().confirm = () => true;

const app = await renderApp();
const ctx = () => app.ctx();
const docs = () => savedData().openingStockDocs || [];
const stock = () => savedData().products[0].currentStock;

// ── ١) نفس التوكن مرتين: مستند واحد ────────────────────────────────────
let a: any, b: any;
await app.act(async () => {
  a = ctx().createOpeningDoc({ date: '2026-12-12', createdBy: 'اختبار', notes: '', requestId: 'press-1' });
  b = ctx().createOpeningDoc({ date: '2026-12-12', createdBy: 'اختبار', notes: '', requestId: 'press-1' });
});
assert.strictEqual(docs().length, 1, 'نفس التوكن = مستند واحد، العدد: ' + docs().length);
assert.strictEqual(a.id, b.id, 'والنداء التاني بيرجّع نفس المستند');

// ── ٢) توكن جديد: مستند تاني مسموح ─────────────────────────────────────
await app.act(async () => {
  ctx().createOpeningDoc({ date: '2026-12-12', createdBy: 'اختبار', notes: '', requestId: 'press-2' });
});
assert.strictEqual(docs().length, 2, 'توكنين مختلفين = مستندان (مستخدم عمل مستندين)، العدد: ' + docs().length);

// ── ٣) دفعة إضافية: نفس التوكن = دفعة واحدة ────────────────────────────
const line = { id: 'l1', productId: 'p1', productName: 'صنف', unit: 'عبوة', quantity: 10, unitCost: 100, costKnown: true, supplierCompany: '', representativeId: '', representativeName: '', batchNumber: '' };
let doc: any;
await app.act(async () => {
  doc = ctx().createOpeningDoc({ date: '2026-12-12', createdBy: 'اختبار', notes: '', lines: [line] as any, requestId: 'press-3' });
});
await app.act(async () => {
  const res = ctx().approveOpeningDoc(doc.id);
  assert.ok(res.ok, 'الاعتماد نجح: ' + JSON.stringify(res.errors));
});
assert.strictEqual(stock(), 10, 'المخزون بعد الاعتماد ١٠');

const extra = { ...line, id: 'l2', quantity: 4 };
await app.act(async () => {
  ctx().addOpeningExtraLot(doc.id, [extra] as any, { notes: '', requestId: 'lot-press' });
  ctx().addOpeningExtraLot(doc.id, [extra] as any, { notes: '', requestId: 'lot-press' });
});
assert.strictEqual(stock(), 14, 'دفعة إضافية واحدة = مخزون ١٤ (مش ١٨)، طلع ' + stock());
const afterOne = docs().find((d: any) => d.id === doc.id);
assert.strictEqual((afterOne.adjustments || []).filter((x: any) => x.kind === 'extra_lot').length, 1, 'تسجّلت دفعة واحدة');

// ── ٤) توكن تاني: دفعة تانية مسموحة ────────────────────────────────────
await app.act(async () => {
  ctx().addOpeningExtraLot(doc.id, [{ ...extra, id: 'l3' }] as any, { notes: '', requestId: 'lot-press-2' });
});
assert.strictEqual(stock(), 18, 'دفعة تانية بتوكن جديد عدّت (١٨)، طلع ' + stock());

// ── ٥) تسوية الجرد: نفس التوكن = تسوية واحدة ────────────────────────────
await app.act(async () => {
  ctx().addOpeningStocktake(doc.id, [{ productId: 'p1', newQty: 12 }], { date: '2026-12-12', requestId: 'take-press' });
  ctx().addOpeningStocktake(doc.id, [{ productId: 'p1', newQty: 12 }], { date: '2026-12-12', requestId: 'take-press' });
});
assert.strictEqual(stock(), 12, 'تسوية واحدة نزّلت المخزون ١٢ (مش ٨)، طلع ' + stock());
const afterTake = docs().find((d: any) => d.id === doc.id);
assert.strictEqual((afterTake.adjustments || []).filter((x: any) => x.kind === 'stocktake').length, 1, 'تسوية واحدة مسجّلة');

await app.unmount();
console.log('PASS E142: نفس التوكن على «إنشاء مستند» و«دفعة إضافية» و«تسوية» بيعمل عملية واحدة (مستند ١، مخزون ١٤، تسوية ١)، وتوكن جديد بيسمح بعملية تانية (١٨)');
