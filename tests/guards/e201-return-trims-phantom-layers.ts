/** E201: مرتجع العميل على رصيد سالب ينضّف الطبقات — بضاعة مش على الرف مايتقيّمش. */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
const now = '2026-12-14T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();
const store = app.ctx() as any;
// بيع 3 من صفر — مسموح، والرصيد -3 والتقييم صفر
await app.act(async () => {
  store.addInvoice({ customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 3, unitPrice: 100, total: 300 }],
    subtotal: 300, discount: 0, total: 300, notes: '', date: '2026-12-02' });
});
let d = savedData();
assert.strictEqual(d.products[0].currentStock, -3, 'رصيد -3 بعد بيع 3 من صفر');
const invoiceId = d.invoices[0].id;
// مرتجع العميل للـ3 ⇒ الرصيد صفر والطبقات لازم تكون صفر
await app.act(async () => {
  store.addReturn({ invoiceId, customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 3, unitPrice: 100, total: 300 }],
    total: 300, refundAmount: 0, date: '2026-12-03', notes: '' });
});
d = savedData();
assert.strictEqual(d.products[0].currentStock, 0, 'الرصيد رجع صفر');
const layerQty = (d.inventoryLayers || []).filter((l: any) => l.productId === 'p1' && l.quantity > 0).reduce((s: number, l: any) => s + l.quantity, 0);
const layerValue = (d.inventoryLayers || []).filter((l: any) => l.productId === 'p1' && l.quantity > 0).reduce((s: number, l: any) => s + l.quantity * l.unitCost, 0);
assert.strictEqual(layerQty, 0, `الطبقات لازم تكون صفر — فيها ${layerQty} وهمية`);
assert.strictEqual(layerValue, 0, `تقييم المخزون لازم صفر — فيه ${layerValue}`);
console.log('PASS E201: مرتجع 3 على رصيد -3 خلّى الرصيد 0 والطبقات 0 والتقييم 0');
