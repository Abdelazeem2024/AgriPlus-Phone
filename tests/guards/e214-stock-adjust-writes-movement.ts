/** E214: تعديل رصيد الصنف بيكتب حركة مخزون نوع `adjust` بالفرق. */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
const now = '2026-12-14T00:00:00.000Z';
const seeded = makeData({
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 50, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }],
  inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 50, unitCost: 60, date: '2026-12-01', receiptId: 'r0' }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();
const store = app.ctx() as any;
await app.act(async () => { store.updateProduct('p1', { currentStock: 45 }); });
const d = savedData();
assert.strictEqual(d.products[0].currentStock, 45, 'الرصيد بقى 45');
const mv = (d.stockMovements || []).filter((m: any) => m.productId === 'p1' && m.type === 'adjust');
assert.strictEqual(mv.length, 1, `حركة تسوية واحدة — طلع ${mv.length}`);
assert.strictEqual(mv[0].quantity, 5, `الفرق 5 — طلع ${mv[0].quantity}`);
assert.ok(/50\s*←\s*45/.test(String(mv[0].notes || '')), 'السبب مكتوب في الحركة: ' + mv[0].notes);
console.log('PASS E214: تسوية 50→45 كتبت حركة adjust بفرق 5 وسبب واضح');
