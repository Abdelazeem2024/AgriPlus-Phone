/**
 * E68: تعديل الفاتورة يسعّر البنود الجديدة من طبقات FIFO ويحفظ الطبقات.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-12T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{
    id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 100, salePrice: 200, minStock: 0, currentStock: 10, category: 'insecticide', notes: '', createdAt: now, updatedAt: now
  }],
  inventoryLayers: [
    { id: 'l1', productId: 'p1', quantity: 5, unitCost: 10, receiptId: 'r1', date: '2026-01-01' },
    { id: 'l2', productId: 'p1', quantity: 5, unitCost: 20, receiptId: 'r2', date: '2026-02-01' }
  ]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();
await app.act(async () => {
  app.ctx().addInvoice({
    customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 200, total: 400 }],
    subtotal: 400, discount: 0, total: 400, notes: '', date: '2026-12-01'
  });
});
const inv = savedData().invoices[0];
await app.act(async () => {
  app.ctx().updateInvoice(inv.id, {
    items: [{ productId: 'p1', productName: 'صنف', quantity: 4, unitPrice: 200, total: 800 }]
  });
});
const d = savedData();
// B4/U-059: الاستعادة بتاريخ المصدر (يناير) لا تاريخ الفاتورة، فالتعديل ٢→٤ يستهلك ٤×١٠ FIFO.
assert.strictEqual(d.invoices[0].items[0].costAtSale, 10, 'التكلفة FIFO بالشرائح (4×10) لا من سعر الشراء 100');
assert.notStrictEqual(d.invoices[0].items[0].costAtSale, 100, 'ممنوع الرجوع لسعر الشراء');
const layerQty = d.inventoryLayers.reduce((s: number, l: any) => s + l.quantity, 0);
assert.strictEqual(layerQty, 6, 'الطبقات المحفوظة تطابق المخزون بعد التعديل');
assert.strictEqual(d.products[0].currentStock, 6);
console.log('PASS E68: تعديل الفاتورة يسعّر FIFO بالشرائح ويحفظها');
await app.unmount();
