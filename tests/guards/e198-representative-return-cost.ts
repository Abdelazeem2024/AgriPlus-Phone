/**
 * E198: مرتجع المندوب بيتقيّم بتكلفة الطبقات اللي اتخصمت فعلاً، وحذفه يرجّع نفس التكلفة.
 *
 * العيب اللي اتقاس: استلام 5@60 + 5@70 (تقييم 650) · مرتجع مندوب 6 ⇒ المندوب
 * اتخصم 420 (6×سعر النهاردة 70) والمخزون نزل 370 ⇒ فرق 50 بين الكشف والتقييم.
 * وحذف المرتجع كان بيرجّع الطبقة بسعر النهاردة ⇒ التقييم 700 بدل 650.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
const now = '2026-12-13T00:00:00.000Z';
const seeded = makeData({
  representatives: [{ id: 'r1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 70, salePrice: 100, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();
const store = app.ctx() as any;
const lv = (d: any) => Math.round((d.inventoryLayers || []).reduce((t: number, l: any) => t + l.quantity * l.unitCost, 0) * 100) / 100;
await app.act(async () => {
  store.addStockReceipt({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-01', notes: '', items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitCost: 60 }] });
});
await app.act(async () => {
  store.addStockReceipt({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-02', notes: '', items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitCost: 70 }] });
});
assert.strictEqual(lv(savedData()), 650, 'التقييم قبل المرتجع = 5×60 + 5×70 = 650');
await app.act(async () => {
  store.addRepresentativeReturn({ representativeId: 'r1', representativeName: 'مندوب',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 6, unitPrice: 70 }], totalValue: 420, date: '2026-12-03', notes: '' });
});
let d = savedData();
const ret = d.representativeReturns[0];
assert.strictEqual(Math.round(ret.totalValue * 100) / 100, 370, `قيمة مرتجع المندوب = 5×60 + 1×70 = 370 (مش 420)، طلعت ${ret.totalValue}`);
assert.strictEqual(lv(d), 280, `تقييم المخزون بعد المرتجع = 4×70 = 280، طلع ${lv(d)}`);
assert.strictEqual(Math.round((ret.totalValue - (650 - lv(d))) * 100) / 100, 0,
  `الفرق بين كشف المندوب ونزول المخزون لازم يكون صفر، طلع ${Math.round((ret.totalValue - (650 - lv(d))) * 100) / 100}`);
store.deleteRepresentativeReturn(ret.id);
d = savedData();
assert.strictEqual(lv(d), 650, `بعد الحذف التقييم يرجع 650 بالظبط، طلع ${lv(d)}`);
console.log(`PASS E198: مرتجع مندوب 6 وحدات = 370 (مش 420) والمخزون نزل 370، والحذف رجّع التقييم 650`);
