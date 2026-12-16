/**
 * E60: رقم غير صالح يمنع الحفظ برسالة، ولا يُخزَّن NaN.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-12T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 10, salePrice: 100, minStock: 0, currentStock: 10, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }],
  inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 10, unitCost: 10, receiptId: 'r1', date: '2026-01-01' }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();
const inv = {
  customerId: 'c1', customerName: 'عميل',
  items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100 }],
  subtotal: 100, discount: 0, total: 100, notes: '', date: '2026-12-12'
};
let ok = true;
await app.act(async () => { ok = app.ctx().addInvoice({ ...inv, items: [{ ...inv.items[0], quantity: NaN }] }); });
assert.strictEqual(ok, false, 'كمية غير رقمية مرفوضة');
await app.act(async () => { ok = app.ctx().addInvoice({ ...inv, items: [{ ...inv.items[0], unitPrice: NaN }] }); });
assert.strictEqual(ok, false, 'سعر غير رقمي مرفوض');
assert.strictEqual(savedData().invoices.length, 0, 'مافيش فاتورة اتخزنت بـNaN');
// كمية صفر: مرفوضة كمان — فاتورة بكمية صفر بتدخل مخزون وأرباح غلط
await app.act(async () => { ok = app.ctx().addInvoice({ ...inv, items: [{ ...inv.items[0], quantity: 0, total: 0 }] }); });
assert.strictEqual(ok, false, 'كمية صفر مرفوضة');
// (سعر صفر مسموح عن قصد: بند هدية أو عيّنة — الفحص هنا على الكمية الصفر بس)
assert.strictEqual(savedData().invoices.length, 0, 'ولا واحدة من الحالتين اتخزنت');
await app.act(async () => { ok = app.ctx().addInvoice({ ...inv }); });
assert.strictEqual(ok, true);
assert.ok(Number.isFinite(savedData().invoices[0].total));
console.log('PASS E60: المدخلات غير الرقمية مرفوضة');
await app.unmount();
