/** E257 (R31): زيادة المخزون اليدوية (جرد) بلا تكلفة مسجَّلة ⇒ طبقة غير معروفة، مش سعر الشاشة. */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-14T00:00:00.000Z';
const seeded = makeData({
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 90, salePrice: 100, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
(globalThis as any).window.alert = () => {};
(globalThis as any).window.confirm = () => true;
const app = await renderApp();
const store = app.ctx() as any;

await app.act(async () => {
  store.updateProduct('p1', { currentStock: 5 } as any);
});
const d = savedData();
assert.strictEqual(Number(d.products[0].currentStock), 5, 'الرصيد ٥');
const adj = (d.inventoryLayers || []).filter((l: any) => l.receiptId === 'stock-adjust');
assert.strictEqual(adj.length, 1, 'طبقة تسوية واحدة');
assert.strictEqual(Number(adj[0].quantity), 5, 'بكمية ٥');
assert.strictEqual(Number(adj[0].unitCost), 0, `بتكلفة غير معروفة (٠) مش سعر الشاشة ٩٠ — طلعت ${adj[0].unitCost}`);
console.log('PASS E257: زيادة الجرد ٥ ⇒ طبقة ٥@٠ (غير معروفة) مش ٥@٩٠ مخترعة');
