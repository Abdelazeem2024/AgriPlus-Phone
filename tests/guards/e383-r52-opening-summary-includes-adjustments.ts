/**
 * E383 (r52 / AGP-082): ملخص مستند أول المدة لازم يشمل التسويات.
 *
 * المقاس على r51: مستند ١٠×٦٠ معتمد ⇒ تسوية جرد ١٠⇒٧ ⇒ المخزون ٧ والملخص لسه
 * بيقول «١ سطر · 10 وحدة · قيمة معروفة 600». يعني رقم على الشاشة بيخالف الواقع.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-15T00:00:00.000Z';
const W = () => (globalThis as any).window;
const seeded: any = makeData({
  customers: [], representatives: [],
  products: [
    { id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now },
    { id: 'p2', name: 'صنف تاني', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 50, salePrice: 90, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }
  ],
  inventoryLayers: []
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
W().alert = () => {}; W().confirm = () => true;
const storage: any = await import('../../src/db/storage');
storage.restoreMemoryCache?.(null);
const app = await renderApp();
const ctx = () => app.ctx() as any;
const { openingSummary } = await import('../../src/lib/openingStock');
const doc = () => (savedData().openingStockDocs || [])[0] as any;
const stockOf = (id: string) => Number((savedData().products || []).find((p: any) => p.id === id)?.currentStock) || 0;

let docId = '';
await app.act(async () => {
  const d = ctx().createOpeningDoc({ date: '2026-12-01', notes: '',
    lines: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 60, costKnown: true }] } as any);
  docId = d.id;
});
await app.act(async () => { ctx().approveOpeningDoc(docId); });
assert.match(openingSummary(doc()), /10 وحدة/, 'قبل أي تسوية: ١٠ وحدة — ' + openingSummary(doc()));

// تسوية جرد ١٠ ⇒ ٧
await app.act(async () => { ctx().addOpeningStocktake(docId, [{ productId: 'p1', newQty: 7 }], { notes: 'جرد' }); });
assert.strictEqual(stockOf('p1'), 7, `المخزون بقى ٧ — طلع ${stockOf('p1')}`);
const afterStocktake = openingSummary(doc());
assert.match(afterStocktake, /7 وحدة/, `الملخص بيقول ٧ وحدة بعد تسوية الجرد — طلع «${afterStocktake}»`);
assert.match(afterStocktake, /420/, `وقيمة ٧×٦٠ = ٤٢٠ — طلع «${afterStocktake}»`);
assert.match(afterStocktake, /1 تسوية/, `وبيسمّي عدد التسويات — طلع «${afterStocktake}»`);

// دفعة إضافية ٣×٥٠ للصنف التاني ⇒ ١٠ وحدات في المستند
await app.act(async () => {
  ctx().addOpeningExtraLot(docId, [{ productId: 'p2', productName: 'صنف تاني', quantity: 3, unitCost: 50, costKnown: true }] as any, { notes: 'دفعة' });
});
const afterLot = openingSummary(doc());
// ١٠ − ٣ (جرد) + ٣ (دفعة) = ١٠ وحدات، والقيمة ٤٢٠ + ١٥٠ = ٥٧٠
assert.match(afterLot, /10 وحدة/, `بعد دفعة إضافية ٣ على ٧ ⇒ ١٠ وحدة — طلع «${afterLot}»`);
assert.match(afterLot, /570/, `والقيمة ٤٢٠ + ٣×٥٠ = ٥٧٠ — طلع «${afterLot}»`);
assert.match(afterLot, /2 تسوية/, `وتسويتين — طلع «${afterLot}»`);
assert.strictEqual(stockOf('p2'), 3, `ومخزون الصنف التاني ٣ — طلع ${stockOf('p2')}`);
await app.unmount();

console.log('PASS E383: ملخص أول المدة بيتبع التسويات (٧ وحدة و٤٢٠ بعد جرد ١٠⇒٧ · ١٣ وحدة بعد دفعة ٣) وبيسمّي عدد التسويات');
