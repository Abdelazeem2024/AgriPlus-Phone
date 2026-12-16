/**
 * E952 (AGP-116 / P-065 / U-068): تعديل الاستلام كان بيلمّ سطور الصنف في **طبقة
 * واحدة** بمتوسط مرجح وبتاريخ التعديل (٦@٧٠ + ٦@٦٠ ⇒ ١٢@٦٥ بتاريخ التعديل)،
 * فترتيب FIFO بيتغيّر لوحده والتواريخ الأصلية بتضيع.
 *
 * المقاس على r59d: بعد تعديل ملاحظات بس، الطبقات بقت سطر واحد ١٢@٦٥ بتاريخ اليوم.
 * الصح: سطر لكل بند بتكلفته وتاريخ الاستلام زي ما هو.
 *
 * تحكّم إيجابي: تعديل كمية/تكلفة سطر واحد لازم يغيّر سطره هو بس.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, savedData } from './lib/harness';
const storeMod: any = await import('../../src/db/storage');

const now = '2026-12-15T00:00:00.000Z';
const prod = { id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
  purchasePrice: 65, salePrice: 100, minStock: 0, currentStock: 12, category: 'insecticide', notes: '', createdAt: now, updatedAt: now };
const rep = { id: 'rp1', name: 'مندوب', phone: '', address: '', notes: '', active: true, createdAt: now, updatedAt: now };
const receipt = { id: 'rcpt-1', representativeId: 'rp1', representativeName: 'مندوب', date: '2026-12-01',
  items: [{ productId: 'p1', productName: 'صنف', quantity: 6, unitCost: 70 },
          { productId: 'p1', productName: 'صنف', quantity: 6, unitCost: 60 }],
  total: 780, totalValue: 780, paidAmount: 0, overpaidGap: 0, notes: '', createdAt: now, updatedAt: now };
const layerA = { id: 'LA', productId: 'p1', quantity: 6, unitCost: 70, receiptId: 'rcpt-1', date: '2026-12-01' };
const layerB = { id: 'LB', productId: 'p1', quantity: 6, unitCost: 60, receiptId: 'rcpt-1', date: '2026-12-01' };

async function boot() {
  const seed: any = makeData({ products: [{ ...prod }], representatives: [{ ...rep }],
    stockReceipts: [{ ...receipt, items: receipt.items.map(i => ({ ...i })) }],
    inventoryLayers: [{ ...layerA }, { ...layerB }] });
  setupDom({ storage: { 'agri-plus-data': JSON.stringify(seed) } });
  storeMod.restoreMemoryCache(JSON.parse(JSON.stringify(seed)));
  const alerts: string[] = [];
  (globalThis as any).window.alert = (m: string) => { alerts.push(String(m)); };
  (globalThis as any).window.confirm = () => true;
  const app = await renderApp();
  return { app, store: app.ctx() as any, alerts };
}

const layersOf = (d: any) => (d.inventoryLayers || []).filter((l: any) => l.productId === 'p1' && Number(l.quantity) > 0.00001);

// ── ١) تعديل ملاحظات بس: سطرين بتكلفتهم وتاريخهم ──
{
  const { app, store, alerts } = await boot();
  let ok: any;
  await app.act(async () => {
    ok = store.updateStockReceipt('rcpt-1', {
      representativeId: 'rp1', representativeName: 'مندوب', date: '2026-12-01',
      items: [{ productId: 'p1', productName: 'صنف', quantity: 6, unitCost: 70 },
              { productId: 'p1', productName: 'صنف', quantity: 6, unitCost: 60 }],
      total: 780, paidAmount: 0, overpaidGap: 0, notes: 'ملاحظة', updatedAt: now
    } as any);
  });
  assert.strictEqual(ok, true, `تعديل الملاحظات لازم ينجح — ${alerts.join(' | ').slice(0, 140)}`);
  const ls = layersOf(savedData());
  assert.strictEqual(ls.length, 2, `لازم يفضل سطرين طبقة (مش متوسط واحد) — طلع ${ls.length}`);
  const costs = ls.map((l: any) => Number(l.unitCost)).sort((a: number, b: number) => a - b);
  assert.deepStrictEqual(costs, [60, 70], `والتكلفتين ٦٠ و٧٠ زي الأصل — طلع ${costs.join(' , ')}`);
  assert.ok(ls.every((l: any) => String(l.date) === '2026-12-01'),
    `وتواريخهم الأصلية ١ ديسمبر — طلع ${ls.map((l: any) => l.date).join(' , ')}`);
  const qty = ls.reduce((s: number, l: any) => s + Number(l.quantity), 0);
  assert.strictEqual(qty, 12, `والمجموع ١٢ — طلع ${qty}`);
  await app.unmount();
}

// ── تحكّم إيجابي: تعديل تكلفة سطر واحد يغيّر سطره هو بس ──
{
  const { app, store, alerts } = await boot();
  let ok: any;
  await app.act(async () => {
    ok = store.updateStockReceipt('rcpt-1', {
      representativeId: 'rp1', representativeName: 'مندوب', date: '2026-12-01',
      items: [{ productId: 'p1', productName: 'صنف', quantity: 6, unitCost: 70 },
              { productId: 'p1', productName: 'صنف', quantity: 6, unitCost: 80 }],
      total: 900, paidAmount: 0, overpaidGap: 0, notes: '', updatedAt: now
    } as any);
  });
  assert.strictEqual(ok, true, `تعديل تكلفة سطر لازم ينجح — ${alerts.join(' | ').slice(0, 140)}`);
  const ls = layersOf(savedData());
  assert.strictEqual(ls.length, 2, `لسه سطرين — طلع ${ls.length}`);
  const costs = ls.map((l: any) => Number(l.unitCost)).sort((a: number, b: number) => a - b);
  assert.deepStrictEqual(costs, [70, 80], `والسطر المعدَّل بقى ٨٠ والتاني ٧٠ — طلع ${costs.join(' , ')}`);
  await app.unmount();
}

console.log('PASS E952: تعديل الاستلام بيحافظ على سطور الطبقات وتكاليفها وتواريخها');
