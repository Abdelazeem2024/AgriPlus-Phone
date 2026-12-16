/**
 * E394 (r52 / AGP-090): صنف مذكور في مستند أول مدة.
 * المقاس على r51: الصنف اتحذف والرسالة قالت «مفيش عليه مخزون ولا حركات ولا
 * مستندات» ⇒ سطر يتيم في مستند أول المدة.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, savedData } from './lib/harness';

const now = '2026-12-15T00:00:00.000Z';
setupDom({ storage: { 'agri-plus-data': JSON.stringify(makeData({
  products: [{ id: 'p1', name: 'صنف أول مدة', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 0, category: 'pesticide', notes: '', createdAt: now, updatedAt: now },
    { id: 'p2', name: 'صنف حر', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 0, category: 'pesticide', notes: '', createdAt: now, updatedAt: now }],
  openingStockDocs: [{ id: 'doc1', number: 'OP-1', date: '2026-12-01', status: 'open', createdAt: now, updatedAt: now,
    lines: [{ productId: 'p1', productName: 'صنف أول مدة', quantity: 5, unitCost: 60 }] }]
})) } });
const W = () => (globalThis as any).window;
const alerts: string[] = [];
W().alert = (m: string) => { alerts.push(String(m)); };
W().confirm = () => true;
const app = await renderApp();
const ctx: any = app.ctx();

const usage = ctx.productUsage ? ctx.productUsage('p1') : null;
let ok: any = 'not-called';
await app.act(async () => {
  ok = ctx.deleteProduct('p1');
  await new Promise(r => setTimeout(r, 30));
});
assert.strictEqual(ok, false, `صنف مذكور في مستند أول مدة مايتحذفش — طلع ${JSON.stringify(ok)}`);
assert.ok(alerts.some(a => /أول مدة/.test(a)), 'والرسالة بتقول السبب: ' + alerts.join(' | '));
assert.strictEqual((savedData()?.products || []).filter((p: any) => p.id === 'p1').length, 1, 'والصنف فضل موجود');

// تحكّم إيجابي: صنف مش مستخدم بيتحذف
alerts.length = 0;
await app.act(async () => {
  ok = ctx.deleteProduct('p2');
  await new Promise(r => setTimeout(r, 30));
});
assert.strictEqual(ok, true, `صنف مش مستخدم لازم يتحذف — طلع ${JSON.stringify(ok)} / ${alerts.join(' | ')}`);
console.log('PASS e394: الصنف المذكور في مستند أول مدة مايتحذفش، والمش مستخدم بيتحذف');
