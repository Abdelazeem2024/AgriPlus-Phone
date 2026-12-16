/**
 * E66: حذف الفاتورة يضيف قيوداً عكسية ولا يمسح حركة البيع الأصلية.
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
    items: [{ productId: 'p1', productName: 'صنف', quantity: 3, unitPrice: 20, total: 60 }],
    subtotal: 60, discount: 0, total: 60, notes: '', date: '2026-12-12'
  });
});
const inv = savedData().invoices[0];
await app.act(async () => { app.ctx().deleteInvoice(inv.id); });
const movements = savedData().stockMovements;
const out = movements.filter((m: any) => m.type === 'out');
const back = movements.filter((m: any) => m.type === 'in' && String(m.reference).endsWith('-REV'));
assert.strictEqual(out.length, 1, 'حركة البيع الأصلية يجب أن تبقى في الدفتر');
assert.strictEqual(back.length, 1, 'يجب إضافة قيد عكسي بمرجع مختلف');
assert.strictEqual(savedData().products[0].currentStock, 10, 'المخزون يجب أن يرجع كاملاً');
console.log('PASS E66: البيع الأصلي باقٍ + قيد عكسي');
await app.unmount();
