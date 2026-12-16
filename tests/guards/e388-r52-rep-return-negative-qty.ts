/**
 * E388 (r52 / AGP-120): مرتجع مندوب بكمية سالبة.
 * المقاس على r51: كمية −٥ اتقبلت، الرصيد طلع من ١٠ لـ١٥، وقيمة المرتجع صفر.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, savedData } from './lib/harness';
console.log('E388 · AGP-120 · كمية سالبة في مرتجع المندوب مرفوضة');

const now = '2026-12-15T00:00:00.000Z';
setupDom({ storage: { 'agri-plus-data': JSON.stringify(makeData({
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 0, category: 'pesticide', notes: '', createdAt: now, updatedAt: now }],
  representatives: [{ id: 'rep1', name: 'مندوب', phone: '', region: '', commissionRate: 0, active: true, createdAt: now, updatedAt: now }]
})) } });
const W = () => (globalThis as any).window;
const alerts: string[] = [];
W().alert = (m: string) => { alerts.push(String(m)); };
W().confirm = () => true;
const app = await renderApp();
const ctx: any = app.ctx();
const stock = () => Number((savedData()?.products || []).find((p: any) => p.id === 'p1')?.currentStock) || 0;

await app.act(async () => {
  ctx.addStockReceipt({ representativeId: 'rep1', representativeName: 'مندوب', date: '2026-12-10', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 60 }] } as any);
  await new Promise(r => setTimeout(r, 30));
});
assert.strictEqual(stock(), 10, 'المخزون بعد الاستلام ١٠ — طلع ' + stock());

alerts.length = 0;
let ok: any = 'not-called';
await app.act(async () => {
  ok = ctx.addRepresentativeReturn({ representativeId: 'rep1', representativeName: 'مندوب', date: '2026-12-12',
    items: [{ productId: 'p1', productName: 'صنف', quantity: -5, unitPrice: 100, total: -500 }], total: -500, notes: '' } as any);
  await new Promise(r => setTimeout(r, 30));
});
assert.strictEqual(ok, false, `مرتجع مندوب بكمية −٥ مرفوض — طلع ${JSON.stringify(ok)}`);
assert.ok(alerts.length > 0, 'وفيه رسالة بتقول السبب');
assert.strictEqual(stock(), 10, `الرصيد فضل ١٠ — طلع ${stock()}`);
assert.strictEqual((savedData()?.representativeReturns || []).length, 0, 'ومفيش مرتجع اتحفظ');

// تحكّم إيجابي
alerts.length = 0;
await app.act(async () => {
  ok = ctx.addRepresentativeReturn({ representativeId: 'rep1', representativeName: 'مندوب', date: '2026-12-12',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 3, unitPrice: 100, total: 300 }], total: 300, notes: '' } as any);
  await new Promise(r => setTimeout(r, 30));
});
assert.strictEqual(ok, true, `مرتجع سليم ٣ لازم ينجح — طلع ${JSON.stringify(ok)} / ${alerts.join(' | ')}`);
assert.strictEqual(stock(), 7, 'والرصيد بقى ٧');
console.log('PASS e388: كمية سالبة في مرتجع المندوب مرفوضة، والسليم بيمشي');
