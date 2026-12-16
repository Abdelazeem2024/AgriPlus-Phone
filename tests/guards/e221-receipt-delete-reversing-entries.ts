/** E221: حذف الاستلام بيسيب الحركات الأصلية ويكتب قيد عكسي — مش بيمسح الأثر. */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
const now = '2026-12-14T00:00:00.000Z';
const seeded = makeData({
  representatives: [{ id: 'r1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();
const store = app.ctx() as any;
await app.act(async () => {
  store.addStockReceipt({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-01', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitCost: 60 }] });
});
const receiptId = savedData().stockReceipts[0].id;
await app.act(async () => { store.deleteStockReceipt(receiptId, { silent: true }); });
const d = savedData();
const inMoves = (d.stockMovements || []).filter((m: any) => m.reference === receiptId && m.type === 'in');
const revMoves = (d.stockMovements || []).filter((m: any) => m.reference === receiptId + '-REV');
assert.strictEqual(inMoves.length, 1, `حركة الدخول الأصلية فضلت — طلعت ${inMoves.length}`);
assert.strictEqual(revMoves.length, 1, `قيد عكسي واحد — طلع ${revMoves.length}`);
assert.strictEqual(revMoves[0].type, 'out', 'القيد العكسي خروج');
assert.strictEqual(d.products[0].currentStock, 0, 'المخزون رجع صفر');
console.log('PASS E221: حذف الاستلام ساب حركة الدخول وكتب قيد عكسي -REV');
