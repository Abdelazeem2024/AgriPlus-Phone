/**
 * E67: لا تُحذف فاتورة لها مرتجعات أو تحصيل مرتبط، فلا يبقى مرتجع بلا فاتورة
 * ولا دفعة مقابل لا شيء.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-12T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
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
    customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 20, total: 40 }],
    subtotal: 40, discount: 0, total: 40, notes: '', date: '2026-12-12'
  }, 20);
});
const inv = savedData().invoices[0];
await app.act(async () => {
  app.ctx().addReturn({
    invoiceId: inv.id, customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 20, total: 20 }],
    total: 20, date: '2026-12-12', notes: ''
  });
});
assert.strictEqual(savedData().collections.length, 1);
assert.strictEqual(savedData().returns.length, 1);

await app.act(async () => { app.ctx().deleteInvoice(inv.id); });
const d = savedData();
assert.strictEqual(d.invoices.length, 1, 'الفاتورة لا تُحذف قبل مرتجعاتها وتحصيلها');
assert.strictEqual(d.collections.length, 1, 'التحصيل المرتبط يجب أن يبقى');
assert.strictEqual(d.returns.length, 1, 'المرتجع المرتبط يجب أن يبقى');
console.log('PASS E67: الحذف مرفوض ما دام فيه مرتجع أو تحصيل مرتبط');
await app.unmount();
