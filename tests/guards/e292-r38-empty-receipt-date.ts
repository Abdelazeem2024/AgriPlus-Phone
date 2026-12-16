/**
 * E292 (R38 / C-09): تاريخ فاضي في الاستلام — يترفض، ومايتقدّمش على التواريخ.
 *
 * العيب المقاس (المراجع): استلام بتاريخ فاضي اتقبل واتحفظ `date: ""`، و`""`
 * أصغر نص من أي تاريخ ⇒ الطبقة بتتسحب **الأولى** في FIFO، فالتكلفة تطلع من
 * طبقة مش المفروض تتلمس، والترتيب كله يفسد.
 *
 * الإصلاح على بابين:
 *  ١) المتجر بيرفض الاستلام/تعديل الاستلام بتاريخ فاضي أو فاسد (زي الفاتورة
 *     والتحصيل والمرتجع).
 *  ٢) طبقة قديمة تاريخها فاضي (بيانات قديمة) مابتتقدّمش على تاريخ معروف في
 *     ترتيب FIFO — بتمشي آخر الترتيب، لأنها مش معروف إنها الأقدم.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
import { sortLayersFifo } from '../../src/lib/layerCost';
const storeMod: any = await import('../../src/db/storage');

const now = '2026-12-14T00:00:00.000Z';
const prod = { id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
  purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now };
const rep = { id: 'rp1', name: 'مندوب', phone: '', address: '', notes: '', active: true, createdAt: now, updatedAt: now };

const seed = makeData({ products: [prod], representatives: [rep] });
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed) } });
storeMod.restoreMemoryCache(JSON.parse(JSON.stringify(seed)));
const alerts: string[] = [];
(globalThis as any).window.confirm = () => true;
(globalThis as any).window.alert = (m: string) => { alerts.push(String(m)); };
const app = await renderApp();
const store = app.ctx() as any;

// ── ١) استلام بتاريخ فاضي ⇒ مرفوض ومااتسجلش ──
let ok: any;
await app.act(async () => {
  ok = store.addStockReceipt({ representativeId: 'rp1', representativeName: 'مندوب', date: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitCost: 60 }], paidAmount: 0, notes: '' });
});
assert.strictEqual(ok, false, 'استلام بتاريخ فاضي مرفوض');
assert.strictEqual((savedData().stockReceipts || []).length, 0, 'ومااتسجلش استلام');
assert.ok(alerts.some(a => /التاريخ مش صالح/.test(a)), `ورسالة بتقول السبب — ${alerts.join(' | ').slice(0, 140)}`);

// ── ٢) تعديل استلام لتاريخ فاضي ⇒ مرفوض والاستلام زي ما هو ──
await app.act(async () => {
  ok = store.addStockReceipt({ representativeId: 'rp1', representativeName: 'مندوب', date: '2026-12-10',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitCost: 60 }], paidAmount: 0, notes: '' });
});
assert.strictEqual(ok, true, 'استلام بتاريخ صحيح اتسجل');
const id = savedData().stockReceipts[0].id;
alerts.length = 0;
await app.act(async () => {
  ok = store.updateStockReceipt(id, { representativeId: 'rp1', representativeName: 'مندوب', date: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 3, unitCost: 60 }], paidAmount: 0, notes: '' });
});
assert.strictEqual(ok, false, 'تعديل لتاريخ فاضي مرفوض');
assert.strictEqual(savedData().stockReceipts[0].date, '2026-12-10', 'والتاريخ القديم زي ما هو');
assert.strictEqual(Number(savedData().stockReceipts[0].items[0].quantity), 5, 'والكمية مااتغيّرتش');
await app.unmount();

// ── ٣) طبقة قديمة تاريخها فاضي مابتتسحبش قبل طبقة بتاريخ معروف ──
{
  const layers: any[] = [
    { id: 'empty', productId: 'p1', quantity: 10, unitCost: 10, receiptId: 'old', date: '' },
    { id: 'dated', productId: 'p1', quantity: 10, unitCost: 60, receiptId: 'r1', date: '2026-11-01' }
  ];
  const sorted = sortLayersFifo(layers.map(l => ({ ...l })));
  assert.strictEqual(sorted[0].id, 'dated', `الأقدم الحقيقي (بتاريخ) بيتسحب الأول — طلع ${sorted[0].id}`);
  assert.strictEqual(sorted[1].id, 'empty', 'والطبقة المجهولة التاريخ بتمشي آخره');
}
console.log('PASS E292: الاستلام بتاريخ فاضي مرفوض (إضافة وتعديل)، وطبقة التاريخ الفاضي مايتقدّمش على تاريخ معروف في FIFO');
