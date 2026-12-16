/** E252 (R31 / B-04): مرتجع مندوب أكبر من اللي استلمه منه ⇒ مرفوض (مفيش مخزون بلا أصل). */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-14T00:00:00.000Z';
const seeded = makeData({
  representatives: [
    { id: 'r1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now },
    { id: 'r2', name: 'مندوب تاني', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }
  ],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();
const store = app.ctx() as any;

// استلام ٥ من المندوب
await app.act(async () => {
  store.addStockReceipt({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-01', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitCost: 60 }], paidAmount: 0 } as any);
});
// استلام ٥ كمان من مندوب تاني ⇒ المخزون ١٠ (فالفحص القديم «المخزون كافٍ» مش هيمنع)
await app.act(async () => {
  store.addStockReceipt({ representativeId: 'r2', representativeName: 'مندوب تاني', date: '2026-12-01', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitCost: 60 }], paidAmount: 0 } as any);
});
let d = savedData();
assert.strictEqual(Number(d.products[0].currentStock), 10, 'المخزون ١٠ (٥ من كل مندوب)');

// مرتجع ٨ (أكبر من المستلم) ⇒ مرفوض
await app.act(async () => {
  store.addRepresentativeReturn({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-02', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 8, unitCost: 60, unitPrice: 60 }], totalValue: 480 } as any);
});
d = savedData();
assert.strictEqual((d.representativeReturns || []).length, 0, 'المرتجع الزيادة اترفض');
assert.strictEqual(Number(d.products[0].currentStock), 10, 'والمخزون ما اتغيّرش (١٠)');

// مرتجع ٣ ⇒ مقبول
await app.act(async () => {
  store.addRepresentativeReturn({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-03', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 3, unitCost: 60, unitPrice: 60 }], totalValue: 180 } as any);
});
d = savedData();
assert.strictEqual((d.representativeReturns || []).length, 1, 'مرتجع ٣ اتقبل');
assert.strictEqual(Number(d.products[0].currentStock), 7, 'والمخزون بقى ٧');

// مرتجع تاني ٣ (المتبقي المسموح ٢) ⇒ مرفوض
await app.act(async () => {
  store.addRepresentativeReturn({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-04', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 3, unitCost: 60, unitPrice: 60 }], totalValue: 180 } as any);
});
d = savedData();
assert.strictEqual((d.representativeReturns || []).length, 1, 'المرتجع التالت اترفض (٥ − ٣ = ٢ بس)');

// مرتجع ١ (داخل المتبقي ٢) ⇒ مقبول
await app.act(async () => {
  store.addRepresentativeReturn({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-05', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitCost: 60, unitPrice: 60 }], totalValue: 60 } as any);
});
d = savedData();
assert.strictEqual((d.representativeReturns || []).length, 2, 'مرتجع ١ اتقبل (داخل المتبقي ٢)');
assert.strictEqual(Number(d.products[0].currentStock), 6, 'والمخزون بقى ٦');

// صنف المندوب ما استلموش منه أصلًا ⇒ مرفوض
await app.act(async () => {
  store.addProduct({ name: 'صنف تاني', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 10, salePrice: 20, minStock: 0, currentStock: 5, category: 'insecticide', notes: '' } as any);
});
const p2 = savedData().products.slice(-1)[0];
await app.act(async () => {
  store.addRepresentativeReturn({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-06', notes: '',
    items: [{ productId: p2.id, productName: p2.name, quantity: 1, unitCost: 10, unitPrice: 10 }], totalValue: 10 } as any);
});
d = savedData();
assert.strictEqual((d.representativeReturns || []).length, 2, 'مرتجع صنف مش مستلم منه اترفض');
console.log('PASS E252: مرتجع مندوب أكبر من المستلم مرفوض، والمقبول بيسجل، والمتبقي محسوب (٥ − ٣ = ٢)');
