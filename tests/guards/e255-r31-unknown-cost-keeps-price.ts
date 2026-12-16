/** E255 (R31 / C-08): استلام بتكلفة مجهولة ما بيمسحش آخر سعر شراء معروف. */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-14T00:00:00.000Z';
const seeded = makeData({
  representatives: [{ id: 'r1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
(globalThis as any).window.alert = () => {};
const app = await renderApp();
const store = app.ctx() as any;

// استلام بتكلفة غير معروفة
await app.act(async () => {
  store.addStockReceipt({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-01', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitCost: null }], paidAmount: 0 } as any);
});
let d = savedData();
assert.strictEqual(Number(d.products[0].purchasePrice), 60, `سعر الشراء فضل ٦٠ — طلع ${d.products[0].purchasePrice}`);
const rec: any = d.stockReceipts[0];
assert.strictEqual(Number(rec.costUnknownQty || 0), 5, `والاستلام متعلّم ٥ وحدات مجهولة — طلع ${rec.costUnknownQty}`);

// استلام بتكلفة معروفة يحدّث السعر
await app.act(async () => {
  store.addStockReceipt({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-02', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitCost: 75 }], paidAmount: 0 } as any);
});
d = savedData();
assert.strictEqual(Number(d.products[0].purchasePrice), 75, `التكلفة المعروفة تحدّث السعر لـ٧٥ — طلع ${d.products[0].purchasePrice}`);
console.log('PASS E255: استلام مجهول ⇒ سعر الشراء زي ما هو (٦٠) والوحدات متعلّمة مجهولة؛ ومعروف ⇒ يتحدّث لـ٧٥');
