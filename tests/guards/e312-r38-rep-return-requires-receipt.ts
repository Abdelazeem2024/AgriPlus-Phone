/** E312 (R38b / B-03): مرتجع من مندوب ماستلمش الصنف مايتقبلش. */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-14T00:00:00.000Z';
setupDom({ storage: { 'agri-plus-data': JSON.stringify(makeData({
  representatives: [
    { id: 'r1', name: 'مندوب بلا استلام', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now },
    { id: 'r2', name: 'مندوب مستلم', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }
  ],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 10, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }],
  inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 10, unitCost: 60, createdAt: now, date: '2026-12-01' }],
  stockReceipts: [{
    id: 'sr1', representativeId: 'r2', representativeName: 'مندوب مستلم', date: '2026-12-02', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitCost: 60 }], totalValue: 300, paidAmount: 0, createdAt: now
  }]
})) } });
const alerts: string[] = [];
(globalThis as any).window.alert = (m: string) => { alerts.push(String(m)); };
(globalThis as any).window.confirm = () => true;

const storage = await import('../../src/db/storage');
storage.restoreMemoryCache(null as any);
const app = await renderApp();
const store = app.ctx() as any;
const ret = (repId: string, qty: number) => ({
  representativeId: repId, representativeName: repId === 'r1' ? 'مندوب بلا استلام' : 'مندوب مستلم',
  date: '2026-12-10', notes: '',
  items: [{ productId: 'p1', productName: 'صنف', quantity: qty, unitCost: 60 }],
  totalValue: qty * 60
});

let res: any = 'not-called';
await app.act(async () => { res = store.addRepresentativeReturn(ret('r1', 3)); });
assert.strictEqual(res, false, `مرتجع من مندوب بلا استلام مرفوض — رجع ${res}`);
let d: any = savedData();
assert.strictEqual((d.representativeReturns || []).length, 0, 'مفيش مرتجع مندوب اتسجل');
assert.strictEqual(Number(d.products[0].currentStock), 10, `والمخزون ما اتغيّرش — طلع ${d.products[0].currentStock}`);

await app.act(async () => { res = store.addRepresentativeReturn(ret('r2', 6)); });
assert.strictEqual(res, false, `أكتر من اللي استلمه مرفوض — رجع ${res}`);

await app.act(async () => { res = store.addRepresentativeReturn(ret('r2', 3)); });
assert.strictEqual(res, true, `في حدود اللي استلمه مقبول — رجع ${res} · ${alerts.join(' | ').slice(0, 120)}`);
d = savedData();
assert.strictEqual((d.representativeReturns || []).length, 1, 'المرتجع اتسجل');

await app.unmount();
console.log('PASS E312: مرتجع المندوب محدود باللي استلمه فعلاً — مندوب بلا استلام مرفوض');
