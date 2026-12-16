/**
 * E34: ما ينفعش نقل فاتورة عليها تحصيل أو مرتجع لعميل آخر.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-12T00:00:00.000Z';
const seeded = makeData({
  customers: [
    { id: 'c1', name: 'عميل أول', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now },
    { id: 'c2', name: 'عميل تاني', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }
  ],
  products: [{
    id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 10, salePrice: 20, minStock: 0, currentStock: 10, category: 'insecticide', notes: '', createdAt: now, updatedAt: now
  }],
  inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 10, unitCost: 10, receiptId: 'r1', date: '2026-01-01' }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();
await app.act(async () => {
  app.ctx().addInvoice({
    customerId: 'c1', customerName: 'عميل أول',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 20, total: 20 }],
    subtotal: 20, discount: 0, total: 20, notes: '', date: '2026-12-01'
  }, 10);
});
const inv = savedData().invoices[0];
await app.act(async () => {
  app.ctx().updateInvoice(inv.id, { customerId: 'c2', customerName: 'عميل تاني' });
});
assert.strictEqual(savedData().invoices[0].customerId, 'c1', 'الفاتورة عليها تحصيل: النقل مرفوض');
assert.strictEqual(savedData().collections[0].customerId, 'c1', 'التحصيل يبقى على عميله');

// فاتورة بدون تحصيل: النقل مسموح
await app.act(async () => {
  app.ctx().addInvoice({
    customerId: 'c1', customerName: 'عميل أول',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 20, total: 20 }],
    subtotal: 20, discount: 0, total: 20, notes: '', date: '2026-12-02'
  });
});
const free = savedData().invoices.find((i: any) => i.id !== inv.id);
await app.act(async () => {
  app.ctx().updateInvoice(free.id, { customerId: 'c2', customerName: 'عميل تاني' });
});
assert.strictEqual(savedData().invoices.find((i: any) => i.id === free.id).customerId, 'c2', 'بدون تحصيل: النقل مسموح');
// صف قديم بلا invoiceId، مربوط برقم الفاتورة في ملاحظته (بمسافات زيادة)
const legacy = savedData();
const withLegacy = {
  ...legacy,
  collections: [...legacy.collections, {
    id: 'col-legacy', customerId: 'c1', customerName: 'عميل أول', amount: 5,
    date: '2026-12-01', notes: 'تحصيل   مع فاتورة البيع  ' + legacy.invoices[0].number + ' ', createdAt: now
  }]
};
setupDom({ storage: { 'agri-plus-data': JSON.stringify(withLegacy) } });
const app2 = await renderApp();
await app2.act(async () => {
  app2.ctx().updateInvoice(legacy.invoices[0].id, { customerId: 'c2', customerName: 'عميل تاني' });
});
assert.strictEqual(savedData().invoices.find((i: any) => i.id === legacy.invoices[0].id).customerId, 'c1',
  'تحصيل قديم بلا معرّف: النقل مرفوض برضه');
await app2.unmount();
console.log('PASS E34: نقل الفاتورة مرفوض مع وجود تحصيل، مسموح بدونه');
await app.unmount();
