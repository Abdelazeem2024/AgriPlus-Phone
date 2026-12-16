/**
 * E33: المسدد لا يتجاوز صافي الفاتورة.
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
  items: [{ productId: 'p1', productName: 'صنف', quantity: 8, unitPrice: 100, total: 800 }],
  subtotal: 800, discount: 0, total: 800, notes: '', date: '2026-12-12'
};
let ok = true;
await app.act(async () => { ok = app.ctx().addInvoice({ ...inv }, 5000); });
assert.strictEqual(ok, false, 'مسدد أكبر من الصافي مرفوض');
assert.strictEqual(savedData().invoices.length, 0);
assert.strictEqual(savedData().collections.length, 0);

await app.act(async () => { ok = app.ctx().addInvoice({ ...inv }, 800); });
assert.strictEqual(ok, true);
assert.strictEqual(savedData().collections[0].amount, 800, 'المسدد المساوي للصافي مقبول');
console.log('PASS E33: المسدد لا يتجاوز الصافي');
await app.unmount();
