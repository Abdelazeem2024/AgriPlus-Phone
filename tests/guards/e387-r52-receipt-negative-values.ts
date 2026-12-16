/**
 * E387 (r52 / AGP-110): استلام بكمية أو تكلفة سالبة/NaN.
 * المقاس على r51: تكلفة −٥٠ ⇒ totalValue −٢٥٠ وطبقة ٥@−٥٠ · كمية −٥ ⇒ رصيد −٥
 * وطبقة −٥@٦٠ · تكلفة NaN ⇒ طبقة ٥@null.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, savedData } from './lib/harness';

const now = '2026-12-15T00:00:00.000Z';
const mk = (id: string, name: string) => ({ id, name, tradeName: '', activeIngredient: '', concentration: '', company: '',
  unit: 'عبوة', purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 0, category: 'pesticide', notes: '', createdAt: now, updatedAt: now });

setupDom({ storage: { 'agri-plus-data': JSON.stringify(makeData({
  products: [mk('p1', 'صنف ١'), mk('p2', 'صنف ٢'), mk('p3', 'صنف ٣')],
  representatives: [{ id: 'rep1', name: 'مندوب', phone: '', region: '', commissionRate: 0, active: true, createdAt: now, updatedAt: now }]
})) } });
const W = () => (globalThis as any).window;
const alerts: string[] = [];
W().alert = (m: string) => { alerts.push(String(m)); };
W().confirm = () => true;
const app = await renderApp();
const ctx: any = app.ctx();
const stock = (id: string) => Number((savedData()?.products || []).find((p: any) => p.id === id)?.currentStock) || 0;
const layers = () => savedData()?.inventoryLayers || [];
const tryReceipt = async (productId: string, quantity: any, unitCost: any) => {
  alerts.length = 0;
  let ok: any = 'not-called';
  await app.act(async () => {
    ok = ctx.addStockReceipt({ representativeId: 'rep1', representativeName: 'مندوب', date: '2026-12-10', notes: '',
      items: [{ productId, productName: 'صنف', quantity, unitCost }] } as any);
    await new Promise(r => setTimeout(r, 30));
  });
  return { ok, alerts: [...alerts] };
};

let r = await tryReceipt('p1', 5, -50);
assert.strictEqual(r.ok, false, `استلام بتكلفة −٥٠ مرفوض — طلع ${JSON.stringify(r.ok)}`);
assert.ok(r.alerts.length > 0, 'وفيه رسالة بتقول السبب');
assert.strictEqual((savedData()?.stockReceipts || []).length, 0, 'ومفيش استلام اتحفظ');

r = await tryReceipt('p2', -5, 60);
assert.strictEqual(r.ok, false, `استلام بكمية −٥ مرفوض — طلع ${JSON.stringify(r.ok)}`);
assert.strictEqual(stock('p2'), 0, `رصيد الصنف فضل صفر — طلع ${stock('p2')}`);
assert.strictEqual(layers().filter((l: any) => l.productId === 'p2').length, 0, 'ومفيش طبقة سالبة');

r = await tryReceipt('p3', 5, NaN);
assert.strictEqual(r.ok, false, `استلام بتكلفة NaN مرفوض — طلع ${JSON.stringify(r.ok)}`);
assert.strictEqual(layers().filter((l: any) => l.productId === 'p3').length, 0, 'ومفيش طبقة بتكلفة null');

// تحكّم إيجابي: نفس الباب بعملية سليمة بيمشي
r = await tryReceipt('p1', 5, 60);
assert.strictEqual(r.ok, true, `استلام سليم ٥@٦٠ لازم ينجح — طلع ${JSON.stringify(r.ok)} / ${r.alerts.join(' | ')}`);
assert.strictEqual(stock('p1'), 5, 'والرصيد بقى ٥');
console.log('PASS e387: تكلفة سالبة وكمية سالبة وNaN مرفوضة من المتجر، والاستلام السليم بيمشي');
