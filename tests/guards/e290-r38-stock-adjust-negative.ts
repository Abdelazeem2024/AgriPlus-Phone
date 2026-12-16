/**
 * E290 (R38 / C-12): تسوية رصيد من **سالب** لموجب ما تسيبش طبقات شبحية.
 *
 * العيب المقاس (المراجع): صنف رصيده −٥ اتسوّى لـ٣ ⇒ الطبقات بقت **٨** والرصيد
 * **٣**. السبب: التسوية بتضيف طبقة بقدر **الفرق** (٨)، والوحدات اللي اتباعت
 * والرصيد سالب مالهاش طبقة أصلاً ⇒ ٥ وحدات وهمية في التقييم، وأي بيع بعدها
 * بيسحب من طبقة مش موجودة.
 *
 * القاعدة: بعد أي تسوية، مجموع الطبقات = الرصيد النهائي (لو الرصيد موجب)،
 * ونفس `trimPhantomLayers` اللي الاستلام والجرد بيستخدموها.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
const storeMod: any = await import('../../src/db/storage');

const now = '2026-12-14T00:00:00.000Z';
const prod = (extra: any = {}) => ({ id: 'p1', name: 'مانكوزيب', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
  purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now, ...extra });

async function boot(seedObj: any) {
  const seed = makeData(seedObj);
  setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed) } });
  storeMod.restoreMemoryCache(JSON.parse(JSON.stringify(seed)));
  (globalThis as any).window.confirm = () => true;
  (globalThis as any).window.alert = () => {};
  const app = await renderApp();
  return { app, store: app.ctx() as any };
}
const layerQty = (d: any) => (d.inventoryLayers || []).reduce((s: number, l: any) => s + Number(l.quantity || 0), 0);

// ── ١) من −٥ لـ٣ (حالة المراجع) ──
{
  const { app, store } = await boot({ products: [prod({ currentStock: -5 })] });
  await app.act(async () => { store.updateProduct('p1', { currentStock: 3 }); });
  const d = savedData();
  assert.strictEqual(Number(d.products[0].currentStock), 3, 'الرصيد ٣');
  const qty = layerQty(d);
  assert.strictEqual(qty, 3, `مجموع الطبقات = الرصيد ٣ (مش ٨) — طلع ${qty}`);
  const valued = (d.inventoryLayers || []).reduce((s: number, l: any) => s + Number(l.quantity) * Number(l.unitCost), 0);
  assert.strictEqual(valued, 0, `وقيمة الطبقات صفر (تكلفة غير معروفة — مفيش سعر مخترع) — طلعت ${valued}`);
  const move = (d.stockMovements || []).find((m: any) => m.type === 'adjust');
  assert.ok(move, 'فيه حركة تسوية مسجَّلة');
  await app.unmount();
}

// ── ٢) تسوية عادية لرصيد موجب (٥ ← ٨) لسه بتزيد الطبقات ٣ ──
{
  const { app, store } = await boot({
    products: [prod({ currentStock: 5 })],
    inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 5, unitCost: 60, receiptId: 'r1', date: '2026-11-01' }]
  });
  await app.act(async () => { store.updateProduct('p1', { currentStock: 8 }); });
  const d = savedData();
  assert.strictEqual(Number(d.products[0].currentStock), 8, 'الرصيد ٨');
  assert.strictEqual(layerQty(d), 8, `والطبقات ٨ (٥@٦٠ + ٣ غير معروفة) — طلعت ${layerQty(d)}`);
  const known = (d.inventoryLayers || []).filter((l: any) => Number(l.unitCost) > 0).reduce((s: number, l: any) => s + Number(l.quantity), 0);
  assert.strictEqual(known, 5, 'والجزء المعروف فضل ٥ وحدات بتكلفتها');
  await app.unmount();
}

// ── ٣) تسوية لتحت (٥ ← ٢) بتخصم FIFO ──
{
  const { app, store } = await boot({
    products: [prod({ currentStock: 5 })],
    inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 5, unitCost: 60, receiptId: 'r1', date: '2026-11-01' }]
  });
  await app.act(async () => { store.updateProduct('p1', { currentStock: 2 }); });
  const d = savedData();
  assert.strictEqual(Number(d.products[0].currentStock), 2, 'الرصيد ٢');
  assert.strictEqual(layerQty(d), 2, `والطبقات ٢ — طلعت ${layerQty(d)}`);
  await app.unmount();
}
console.log('PASS E290: التسوية من −٥ لـ٣ بتسيب طبقات ٣ مش ٨، والزيادة العادية والنقصان لسه شغالين');
