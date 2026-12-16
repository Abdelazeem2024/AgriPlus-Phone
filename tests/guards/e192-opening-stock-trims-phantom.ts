/**
 * E192: اعتماد بضاعة أول المدة **والدفعة الإضافية** بيظبطوا الطبقات على الرصيد.
 * بيع 5 من غير رصيد ⇒ -5 · اعتماد 5@60 ⇒ الرصيد 0 والطبقات لازم تكون 0 (كانت 5 وتقييم 300).
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
const now = '2026-12-13T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  representatives: [{ id: 'r1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();
const store = app.ctx() as any;
const layerQty = (d: any) => (d.inventoryLayers || []).reduce((s: number, l: any) => s + l.quantity, 0);
const layerValue = (d: any) => (d.inventoryLayers || []).reduce((s: number, l: any) => s + l.quantity * l.unitCost, 0);

await app.act(async () => {
  store.addInvoice({ customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitPrice: 100, total: 500 }],
    subtotal: 500, discount: 0, total: 500, notes: '', date: '2026-12-01' });
});
assert.strictEqual(savedData().products[0].currentStock, -5, 'رصيد -5 بعد بيع 5 من غير رصيد');

// اعتماد بضاعة أول المدة 5@60
let docId = '';
await app.act(async () => { docId = store.createOpeningDoc({ date: '2026-12-02' }).id; });
await app.act(async () => {
  store.updateOpeningDoc(docId, { lines: [{ id: 'k', productId: 'p1', productName: 'صنف', unit: 'عبوة', quantity: 5, unitCost: 60, costKnown: true, supplierCompany: '', representativeId: '', representativeName: '', batchNumber: '', expiryDate: '', notes: '', sourceGroup: 'يدوي' }] });
});
await app.act(async () => { assert.strictEqual(store.approveOpeningDoc(docId).ok, true, 'الاعتماد نجح'); });
let d = savedData();
assert.strictEqual(d.products[0].currentStock, 0, `الرصيد بعد الاعتماد = 0، طلع ${d.products[0].currentStock}`);
assert.strictEqual(layerQty(d), 0, `الطبقات = 0 (مفيش شبح)، طلعت ${layerQty(d)}`);
assert.strictEqual(layerValue(d), 0, `التقييم = 0، طلع ${layerValue(d)}`);

// والدفعة الإضافية: بيع تاني 3 ⇒ -3، ثم دفعة إضافية 3@60 ⇒ 0 وطبقات 0
await app.act(async () => {
  store.addInvoice({ customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 3, unitPrice: 100, total: 300 }],
    subtotal: 300, discount: 0, total: 300, notes: '', date: '2026-12-03' });
});
assert.strictEqual(savedData().products[0].currentStock, -3, 'رصيد -3 بعد البيع التاني');
await app.act(async () => {
  store.addOpeningExtraLot(docId, [{ id: 'x', productId: 'p1', productName: 'صنف', unit: 'عبوة', quantity: 3, unitCost: 60, costKnown: true, supplierCompany: '', representativeId: '', representativeName: '', batchNumber: '', expiryDate: '', notes: '', sourceGroup: 'يدوي' }] as any);
});
d = savedData();
assert.strictEqual(d.products[0].currentStock, 0, `الرصيد بعد الدفعة الإضافية = 0، طلع ${d.products[0].currentStock}`);
assert.strictEqual(layerQty(d), 0, `الطبقات بعد الدفعة الإضافية = 0، طلعت ${layerQty(d)}`);
assert.strictEqual(layerValue(d), 0, `التقييم بعد الدفعة الإضافية = 0، طلع ${layerValue(d)}`);
console.log('PASS E192: اعتماد أول المدة والدفعة الإضافية على رصيد سالب — الرصيد 0 والطبقات 0 والتقييم 0');
