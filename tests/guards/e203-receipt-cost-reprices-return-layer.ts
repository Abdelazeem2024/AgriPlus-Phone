/** E203: تصحيح تكلفة الاستلام لازم يلمس طبقة المرتجع كمان، مش بند المرتجع بس. */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';
const now = '2026-12-14T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  representatives: [{ id: 'r1', name: 'مندوب', phone: '', company: '', region: '', notes: '', createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 70, salePrice: 100, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();
const store = app.ctx() as any;
await app.act(async () => {
  store.addStockReceipt({ representativeId: 'r1', representativeName: 'مندوب', date: '2026-12-01', notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 70 }] });
});
await app.act(async () => {
  store.addInvoice({ customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitPrice: 100, total: 500 }],
    subtotal: 500, discount: 0, total: 500, notes: '', date: '2026-12-02' });
});
const invoiceId = savedData().invoices[0].id;
await app.act(async () => {
  store.addReturn({ invoiceId, customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100 }],
    total: 100, refundAmount: 0, date: '2026-12-03', notes: '' });
});
let d = savedData();
const receipt = d.stockReceipts[0];
// تصحيح تكلفة الاستلام من 70 لـ90
await app.act(async () => {
  store.updateStockReceipt(receipt.id, { representativeId: 'r1', representativeName: 'مندوب', date: receipt.date, notes: '',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 90 }] } as any);
});
d = savedData();
assert.strictEqual(d.returns[0].items[0].costAtSale, 90, `بند المرتجع لازم 90 — طلع ${d.returns[0].items[0].costAtSale}`);
const retLayer = (d.inventoryLayers || []).find((l: any) => l.receiptId === 'ret-' + d.returns[0].id && l.productId === 'p1');
assert.ok(retLayer, 'طبقة المرتجع موجودة');
assert.strictEqual(retLayer.unitCost, 90, `طبقة المرتجع لازم 90 — فضلت ${retLayer.unitCost}`);
const value = (d.inventoryLayers || []).filter((l: any) => l.productId === 'p1' && l.quantity > 0).reduce((s: number, l: any) => s + l.quantity * l.unitCost, 0);
assert.strictEqual(Math.round(value * 100) / 100, 540, `تقييم المخزون 6×90 = 540 — طلع ${value}`);
// R9: totalCost المحفوظ على المرتجع لازم يتبع التصحيح كمان
assert.strictEqual(d.returns[0].totalCost, 90, `totalCost للمرتجع 1×90 = 90 — فضل ${d.returns[0].totalCost}`);
console.log('PASS E203: تصحيح الاستلام لـ90 عدّل طبقة المرتجع كمان (540 مش 520)');
