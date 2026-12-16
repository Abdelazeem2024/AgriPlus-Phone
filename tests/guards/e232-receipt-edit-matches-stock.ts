/** E232 (R16): تعديل الاستلام بعد تعديل الفاتورة ما بيسيبش طبقات أكبر من الرصيد (+1800). */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
const now = '2026-12-14T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  representatives: [{ id: 'r1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();
const store = app.ctx() as any;
await app.act(async () => {
  store.addStockReceipt({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-01', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 180, unitCost: 60 }] });
});
const receiptId = savedData().stockReceipts[0].id;
await app.act(async () => {
  store.addInvoice({ customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 60, unitPrice: 100, total: 6000 }],
    subtotal: 6000, discount: 0, total: 6000, notes: '', date: '2026-12-02' });
});
const invoiceId = savedData().invoices[0].id;
// تعديل الفاتورة 60 → 90 (بيرجّع طبقة للـ30 الزيادة)
await app.act(async () => {
  store.updateInvoice(invoiceId, {
    items: [{ productId: 'p1', productName: 'صنف', quantity: 90, unitPrice: 100, total: 9000 }],
    subtotal: 9000, discount: 0, total: 9000
  } as any);
});
// تعديل الاستلام 180 → 120
await app.act(async () => {
  store.updateStockReceipt(receiptId, { representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-01', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 120, unitCost: 60 }] } as any);
});
const d = savedData();
const stock = d.products[0].currentStock;
const layerQty = (d.inventoryLayers || []).filter((l: any) => l.productId === 'p1' && l.quantity > 0).reduce((s: number, l: any) => s + l.quantity, 0);
const value = (d.inventoryLayers || []).filter((l: any) => l.productId === 'p1' && l.quantity > 0).reduce((s: number, l: any) => s + l.quantity * l.unitCost, 0);
assert.strictEqual(stock, 30, `الرصيد 30 — طلع ${stock}`);
assert.strictEqual(layerQty, 30, `الطبقات لازم تساوي الرصيد 30 — فيها ${layerQty}`);
assert.strictEqual(value, 1800, `التقييم 30×60 = 1800 — طلع ${value}`);
console.log('PASS E232: بعد تعديل الفاتورة وتعديل الاستلام الطبقات = الرصيد 30 والتقييم 1800 (مش 3600)');
