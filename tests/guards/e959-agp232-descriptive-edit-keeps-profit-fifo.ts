/**
 * E959 (AGP-232): «FIFO كاملاً» — تعديل وصفي ما يغيّرش الربح، وتغيير البنود
 * يبني المتبقي صح.
 *
 * البند: «تعديل وصفي قد يغيّر الربح، وتغيير بنود يعيد بناء متبقية −19».
 * المقاس على r52 (قياس ٦، ١١:٢٢) حكم «مش عيب» لأن البنود المطابقة بتاخد مسار
 * `itemsUnchanged` (AppContext) اللي بيمسح `items` قبل أي عمل مخزون، و`remaining`
 * بيتحسب من `syncInvoiceRemaining`. الحارس ده بيثبّت الحقيقتين على مسار
 * الاستخدام الحقيقي (المتجر نفسه، مش دالة مساعدة):
 *
 *   ١) تعديل الملاحظات بس (نفس البنود) ⇒ الربح والطبقات والمتبقي زي ما هم.
 *   ٢) تغيير كمية البند ⇒ الطبقات تتبني من جديد FIFO، والمتبقي = الإجمالي الجديد
 *      (مش رقم سالب زي −19).
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, savedData } from './lib/harness';
import { computeProfit } from '../../src/lib/profit';

console.log('E959 · AGP-232 · تعديل وصفي ما يغيّرش الربح، وتغيير البنود يبني المتبقي صح');

const now = '2026-12-15T00:00:00.000Z';
setupDom({ storage: { 'agri-plus-data': JSON.stringify(makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 12, category: 'pesticide', notes: '', createdAt: now, updatedAt: now }],
  inventoryLayers: [
    { id: 'L1', productId: 'p1', quantity: 6, unitCost: 70, date: '2026-11-01', receiptId: 'rc1', createdAt: now },
    { id: 'L2', productId: 'p1', quantity: 6, unitCost: 60, date: '2026-11-02', receiptId: 'rc1', createdAt: now }
  ]
})) } });
const W = () => (globalThis as any).window;
W().alert = () => {};
W().confirm = () => true;
const app = await renderApp();
const ctx: any = app.ctx();

const items = (qty: number, total: number) =>
  [{ productId: 'p1', productName: 'صنف', quantity: qty, unitPrice: 100, total }];

await app.act(async () => {
  ctx.addInvoice({ customerId: 'c1', customerName: 'عميل', date: '2026-12-01', notes: '',
    items: items(5, 500), subtotal: 500, discount: 0, total: 500 } as any);
  await new Promise(r => setTimeout(r, 40));
});
const invId = (savedData()?.invoices || [])[0]?.id || '';
assert.ok(invId, 'الفاتورة اتسجلت');

const layersKey = () => (savedData()?.inventoryLayers || [])
  .filter((l: any) => Number(l.quantity) > 0.00001)
  .map((l: any) => `${Number(l.quantity)}@${Number(l.unitCost)}`)
  .sort().join(' , ');
const profitOf = () => {
  const d = savedData() || {};
  const p = computeProfit(d.invoices || [], d.returns || [], d.products || []);
  return { net: Math.round(p.netProfit * 100) / 100, known: p.known };
};
const invOf = () => (savedData()?.invoices || [])[0] || {};

const before = { profit: profitOf(), layers: layersKey(), remaining: Number(invOf().remaining) };
assert.strictEqual(before.profit.net, 150, `ربح البيع ٥×١٠٠ − تكلفة ٥@٧٠ = ١٥٠ — طلع ${before.profit.net}`);
assert.strictEqual(before.layers, '1@70 , 6@60', `الطبقات بعد البيع — طلعت ${before.layers}`);

// ── ١) تعديل وصفي: نفس البنود + ملاحظة جديدة ─────────────────────────
await app.act(async () => {
  ctx.updateInvoice(invId, { items: items(5, 500), subtotal: 500, discount: 0, total: 500,
    notes: 'ملاحظة وصفية — مش بضاعة' } as any);
  await new Promise(r => setTimeout(r, 40));
});
const afterNotes = { profit: profitOf(), layers: layersKey(), remaining: Number(invOf().remaining) };
assert.strictEqual(afterNotes.profit.net, before.profit.net,
  `تعديل الملاحظات ما يغيّرش الربح — كان ${before.profit.net} وبقى ${afterNotes.profit.net}`);
assert.strictEqual(afterNotes.layers, before.layers,
  `ولا يلمس طبقات المخزون — كان ${before.layers} وبقى ${afterNotes.layers}`);
assert.strictEqual(afterNotes.remaining, before.remaining,
  `ولا المتبقي — كان ${before.remaining} وبقى ${afterNotes.remaining}`);
assert.strictEqual(String(invOf().notes), 'ملاحظة وصفية — مش بضاعة', 'والملاحظة نفسها اتحفظت');

// ── ٢) تغيير البنود: ٥ ← ٣ ⇒ الطبقات والمتبقي يتبنوا من جديد ─────────
await app.act(async () => {
  ctx.updateInvoice(invId, { items: items(3, 300), subtotal: 300, discount: 0, total: 300 } as any);
  await new Promise(r => setTimeout(r, 40));
});
const afterQty = invOf();
assert.strictEqual(Number(afterQty.total), 300, `الإجمالي الجديد ٣٠٠ — طلع ${afterQty.total}`);
assert.strictEqual(Number(afterQty.remaining), 300,
  `المتبقي = الإجمالي الجديد ٣٠٠ (العيب كان بيدّي −١٩) — طلع ${afterQty.remaining}`);
assert.strictEqual(Number(afterQty.remaining), Number(afterQty.total) - Number(afterQty.paid || 0),
  'والمتبقي = الإجمالي − المسدد بالظبط');
const layersAfter = layersKey();
// B4/U-059: الاستعادة بشرائح المصدر بتاريخها الأصلي (١١-٠١) لا تاريخ الفاتورة،
// فالأكل FIFO بياخد ٣@٧٠ ⇒ الفاضل ٣@٧٠ + ٦@٦٠.
assert.strictEqual(layersAfter, '3@70 , 6@60',
  `الطبقات بعد التعديل: ٩ وحدات (٣@٧٠ + ٦@٦٠) — طلعت ${layersAfter}`);
const layerValue = Math.round((savedData()?.inventoryLayers || [])
  .reduce((s: number, l: any) => s + Number(l.quantity) * Number(l.unitCost), 0) * 100) / 100;
assert.strictEqual(layerValue, 570, `وقيمة الطبقات ٥٧٠ (٣×٧٠ + ٦×٦٠) — طلعت ${layerValue}`);
const profitAfter = profitOf();
assert.strictEqual(profitAfter.net, 90,
  `وربح الفاتورة بعد التعديل ٣٠٠ − ٢١٠ = ٩٠ — طلع ${profitAfter.net}`);
assert.strictEqual(Number((savedData()?.products || [])[0].currentStock), 9,
  'ورصيد الصنف ٩ (١٢ − ٣) — طلع ' + (savedData()?.products || [])[0].currentStock);

console.log('PASS E959: تعديل وصفي ما غيّرش الربح (١٥٠) ولا الطبقات ولا المتبقي، وتغيير البنود بنى ٩ وحدات ومتبقي ٣٠٠');
