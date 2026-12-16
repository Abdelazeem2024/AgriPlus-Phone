/** E223: مدفوع أكبر من إجمالي الاستلام مرفوض. */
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
let r: any;
await app.act(async () => {
  r = store.addStockReceipt({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-01', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitCost: 60 }], paidAmount: 400 } as any);
});
assert.strictEqual(r, false, 'الاستلام اترفض');
assert.strictEqual((savedData().stockReceipts || []).length, 0, 'مفيش استلام اتحفظ');
assert.strictEqual((savedData().payments || []).length, 0, 'مفيش دفعة اتحفظت');
// والصح بيمر
let r2: any;
await app.act(async () => {
  r2 = store.addStockReceipt({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-01', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitCost: 60 }], paidAmount: 300 } as any);
});
assert.notStrictEqual(r2, false, 'مدفوع 300 على إجمالي 300 عدّى');
assert.strictEqual((savedData().stockReceipts || []).length, 1, 'الاستلام اتحفظ');
console.log('PASS E223: مدفوع 400 على استلام 300 اترفض، و300 عدّى');
