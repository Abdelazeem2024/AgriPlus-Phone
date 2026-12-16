/**
 * E157: تسوية جرد بضاعة أول المدة — الطبقات الزايدة عن الرصيد بتتشال (مش بتفضل قيمة وهمية).
 *
 * العيب اللي اتقاس (مراجعة مستقلة، SHA 32c3654b): صنف رصيده ٥ وطبقاته ١٠×١٠،
 * مستند أول مدة معتمد، تسوية الرصيد لصفر ⇒ الرصيد بقى صفر فعلاً، لكن ٥ وحدات
 * فضلت في الطبقات بقيمة **٥٠ وهمية**. السبب: تنظيف الطبقات كان محصور في فرع
 * «الفرق صفر»، والفرق السالب بيخصم فرق الرصيد بس ويسيب الزيادة القديمة.
 *
 * بعد الإصلاح: الطبقات بتتظبط على الرصيد الجديد في كل الحالات، والكمية/القيمة
 * اللي اتشالت بتتسجّل في التسوية **منفصلة** عن تكلفة نقص الجرد (الاتنين مش نفس
 * الرقم ومش نفس القيد).
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, savedData, STORAGE_KEY } from './lib/harness';

setupDom({});
const W = () => (globalThis as any);
const product = { id: 'p1', name: 'سماد يوريا', currentStock: 5, purchasePrice: 10, salePrice: 20, unit: 'شيكارة', minStock: 0, category: '', barcode: '', createdAt: '2026-12-13' } as any;
// الطبقات القديمة: ١٠ وحدات بتكلفة ١٠ = ١٠٠، والرصيد ٥ بس (زيادة ٥ وهمية)
const layers = [
  { id: 'l1', productId: 'p1', quantity: 5, unitCost: 10, date: '2026-12-01' },
  { id: 'l2', productId: 'p1', quantity: 5, unitCost: 10, date: '2026-12-02' }
] as any;
const product2 = { id: 'p2', name: 'بذور', currentStock: 0, purchasePrice: 5, salePrice: 8, unit: 'كيس', minStock: 0, category: '', barcode: '', createdAt: '2026-12-13' } as any;
W().localStorage.setItem(STORAGE_KEY, JSON.stringify(makeData({ products: [product, product2], inventoryLayers: layers })));
W().window.confirm = () => true;
W().window.alert = () => {};

const app = await renderApp();
const ctx: any = app.ctx();
const sv: any = await import('../../src/lib/stockValue');
const layersOf = (saved: any) => (saved.inventoryLayers || []).filter((l: any) => l.productId === 'p1');

let doc: any, res: any;
await app.act(async () => {
  doc = ctx.createOpeningDoc({ date: '2026-12-13', createdBy: 'المالك', requestId: 'd1' });
  ctx.updateOpeningDoc(doc.id, { lines: [{ id: 'l', productId: 'p2', productName: 'بذور', unit: 'كيس', quantity: 1, unitCost: 5, costKnown: true }] } as any);
  ctx.approveOpeningDoc(doc.id);
  await new Promise(r => setTimeout(r, 40));
});
let saved: any = savedData() || {};
assert.strictEqual((saved.products || []).find((p: any) => p.id === 'p1').currentStock, 5, 'الرصيد قبل التسوية ٥');
assert.strictEqual(sv.valueLayers(layersOf(saved)).value, 100, 'قيمة الطبقات قبل التسوية ١٠٠ (٥ زيادة عن الرصيد)');

// ── التسوية لصفر ────────────────────────────────────────────────────────
await app.act(async () => {
  res = ctx.addOpeningStocktake(doc.id, [{ productId: 'p1', newQty: 0 }], { notes: 'جرد', requestId: 't1' });
  await new Promise(r => setTimeout(r, 50));
});
assert.ok(res.ok, 'التسوية نجحت: ' + JSON.stringify(res.errors));
saved = savedData() || {};
const p = (saved.products || []).find((x: any) => x.id === 'p1');
assert.strictEqual(p.currentStock, 0, 'الرصيد بقى صفر');
assert.strictEqual(layersOf(saved).length, 0, 'مفيش طبقات متبقية، العدد: ' + layersOf(saved).length);
assert.strictEqual(sv.valueLayers(layersOf(saved)).value, 0, 'قيمة المخزون صفر (كانت ٥٠ وهمية)');

// ── الأرقام مفصولة: تنظيف الطبقات ≠ تكلفة النقص ────────────────────────
const adj = (saved.openingStockDocs || []).find((d: any) => d.id === doc.id).adjustments.slice(-1)[0];
assert.strictEqual(adj.phantomQtyTrimmed, 5, 'الطبقات اللي اتشالت كزيادة: ٥، طلع ' + adj.phantomQtyTrimmed);
assert.strictEqual(adj.phantomValueTrimmed, 50, 'قيمتها ٥٠، طلع ' + adj.phantomValueTrimmed);
const st = (adj.stocktake || [])[0];
assert.strictEqual(st.diff, -5, 'النقص الفعلي ٥ (٥ ← ٠)');
assert.strictEqual(adj.afterValue, 5, 'قيمة المخزون بعد التسوية ٥ = طبقة الصنف التاني (p2) بس، مفيش أثر لطبقات p1 الوهمية: ' + adj.afterValue);

await app.unmount();
console.log('PASS E157: رصيد ٥ + طبقات ١٠×١٠ + تسوية لصفر ⇒ الرصيد ٠ والطبقات ٠ والقيمة ٠ (كانت ٥٠ وهمية) · زيادة ٥/٥٠ مسجّلة منفصلة عن نقص ٥');
