/**
 * E298 (R38): التسوية لتحت (جرد) لازم تخصم الطبقات **مجهولة التكلفة الأول**،
 * وممنوع وحدة معروفة التكلفة تتحوّل لصفر.
 *
 * القاعدة (قرار المالك ١٤ ديسمبر): المحل دافع فلوس فعلية في الطبقة المعروفة.
 * لو الجرد نزّل الكمية وخصم الطبقة المعروفة الأول (ترتيب FIFO بالتاريخ)، يبقى
 * المخزون الباقي «تكلفته صفر» والربح يطلع أكبر من الحقيقة.
 *
 * الحالات المقاسة (كلها من المتجر الحقيقي، مع تصفير ذاكرة التحميل بينها):
 *   A) 5@60 ⇒ ٥→٢            ⇒ 2@60            (بدون مجهولة: مفيش تغيير)
 *   B) 5@60 + 3@0 ⇒ ٨→٢      ⇒ 2@60            (تتشال الـ٣ المجهولة + ٣ من المعروفة)
 *   C) 2@60 + 6@0 ⇒ ٨→٤      ⇒ 2@60 + 2@0
 *   D) من −٥ ⇒ ٣             ⇒ 3@0             (مفيش معروفة أصلاً)
 *   E) مجهولة اتولدت من تسوية لفوق (٥→٨) ثم ٨→٢ ⇒ 2@60
 * التسوية لفوق لوحدها مايخصمش من المعروفة: ٥→٨ على 5@60 ⇒ 5@60 + 3@0.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData } from './lib/harness';
import { restoreMemoryCache } from '../../src/db/storage';

const now = '2026-12-13T00:00:00.000Z';
const D = (s: string) => '2026-12-' + s;
const prod = (id: string, name: string, purchasePrice: number, salePrice: number, currentStock = 0) => ({
  id, name, tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
  purchasePrice, salePrice, minStock: 0, currentStock, category: 'insecticide' as const,
  notes: '', createdAt: now, updatedAt: now
});
const layer = (id: string, productId: string, quantity: number, unitCost: number, date: string) =>
  ({ id, productId, quantity, unitCost, receiptId: 'seed', date });

/** يشغّل المتجر على حالة نضيفة ويرجّع طبقات المنتج بعد التسوية */
async function adjust(layers: any[], from: number, to: number) {
  const seed: any = makeData({ products: [prod('p1', 'مانع', 60, 100, from)], inventoryLayers: layers });
  setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed) } });
  // ذاكرة التحميل موديول-ليڤل: بلا التصفير ده الحالة بتقرا بيانات الحالة اللي قبلها
  restoreMemoryCache(seed as any);
  const app = await renderApp();
  const store = app.ctx() as any;
  await app.act(async () => { store.updateProduct('p1', { currentStock: to }); });
  const saved: any = JSON.parse((globalThis as any).localStorage.getItem('agri-plus-data') || '{}');
  const mine = (saved.inventoryLayers || []).filter((l: any) => l.productId === 'p1');
  const shape = mine.map((l: any) => `${l.quantity}@${l.unitCost}`).sort();
  const knownQty = mine.filter((l: any) => Number(l.unitCost) > 0).reduce((s: number, l: any) => s + Number(l.quantity || 0), 0);
  await app.unmount();
  return { shape, knownQty };
}

(async () => {
  // A) معروفة بس
  {
    const r = await adjust([layer('l1', 'p1', 5, 60, D('01'))], 5, 2);
    assert.deepStrictEqual(r.shape, ['2@60'], `A: 5@60 ثم ٥→٢ لازم تفضل 2@60 — طلع ${JSON.stringify(r.shape)}`);
  }
  // B) معروفة + مجهولة
  {
    const r = await adjust([layer('l1', 'p1', 5, 60, D('01')), layer('l2', 'p1', 3, 0, D('02'))], 8, 2);
    assert.deepStrictEqual(r.shape, ['2@60'], `B: ٥@٦٠ + ٣@٠ ثم ٨→٢ لازم تطلع 2@60 (المجهولة تتشال الأول) — طلع ${JSON.stringify(r.shape)}`);
  }
  // C) معروفة أقدم + مجهولة أحدث
  {
    const r = await adjust([layer('l1', 'p1', 2, 60, D('01')), layer('l2', 'p1', 6, 0, D('02'))], 8, 4);
    assert.deepStrictEqual(r.shape, ['2@0', '2@60'], `C: ٢@٦٠ + ٦@٠ ثم ٨→٤ لازم تطلع 2@0 + 2@60 — طلع ${JSON.stringify(r.shape)}`);
  }
  // D) من سالب — مفيش معروفة
  {
    const r = await adjust([], -5, 3);
    assert.deepStrictEqual(r.shape, ['3@0'], `D: من −٥ لـ٣ لازم 3@0 — طلع ${JSON.stringify(r.shape)}`);
  }
  // E) مجهولة اتولدت من تسوية لفوق في نفس الجلسة
  {
    const seed: any = makeData({ products: [prod('p1', 'مانع', 60, 100, 5)], inventoryLayers: [layer('l1', 'p1', 5, 60, D('01'))] });
    setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed) } });
    restoreMemoryCache(seed as any);
    const app = await renderApp();
    const store = app.ctx() as any;
    await app.act(async () => { store.updateProduct('p1', { currentStock: 8 }); });
    const mid = JSON.parse((globalThis as any).localStorage.getItem('agri-plus-data') || '{}').inventoryLayers || [];
    assert.deepStrictEqual(mid.map((l: any) => `${l.quantity}@${l.unitCost}`).sort(), ['3@0', '5@60'],
      `E: تسوية لفوق ٥→٨ على 5@60 مايخصمش من المعروفة — طلعت ${JSON.stringify(mid.map((l: any) => `${l.quantity}@${l.unitCost}`))}`);
    await app.act(async () => { store.updateProduct('p1', { currentStock: 2 }); });
    const after = JSON.parse((globalThis as any).localStorage.getItem('agri-plus-data') || '{}').inventoryLayers || [];
    assert.deepStrictEqual(after.map((l: any) => `${l.quantity}@${l.unitCost}`).sort(), ['2@60'],
      `E: وبعدها ٨→٢ لازم 2@60 — طلعت ${JSON.stringify(after.map((l: any) => `${l.quantity}@${l.unitCost}`))}`);
    await app.unmount();
  }
  console.log('PASS E298: التسوية لتحت بتخصم المجهولة الأول، ومفيش وحدة معروفة التكلفة بتتحوّل لصفر');
})().then(() => process.exit(0)).catch(e => { console.error('FAIL e298: ' + (e && e.message)); process.exit(1); });
