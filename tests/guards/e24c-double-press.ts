/**
 * E24: دوسة مزدوجة على «حفظ المرتجع» ما تعملش مرتجعين ولا ترجّع المخزون مرتين.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-12T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{
    id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 10, salePrice: 20, minStock: 0, currentStock: 5, category: 'insecticide', notes: '', createdAt: now, updatedAt: now
  }],
  inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 5, unitCost: 10, receiptId: 'r1', date: '2026-01-01' }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();
await app.act(async () => {
  app.ctx().addInvoice({
    customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 3, unitPrice: 20, total: 60 }],
    subtotal: 60, discount: 0, total: 60, notes: '', date: '2026-12-01'
  }, 0);
});
const inv = savedData().invoices[0];
const stockAfterSale = savedData().products[0].currentStock;
const requestId = 'req-return-1';

const payload = {
  invoiceId: inv.id, customerId: 'c1', customerName: 'عميل',
  items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 20, total: 40 }],
  total: 40, refundAmount: 0, date: '2026-12-02', notes: ''
} as any;
// دوسة مزدوجة حقيقية: كل ضغطة دورة React منفصلة، مش اتنين في نفس الدورة
await app.act(async () => { app.ctx().addReturn(payload, { requestId }); });
await app.act(async () => { app.ctx().addReturn(payload, { requestId }); });

assert.strictEqual(savedData().returns.length, 1, 'مرتجع واحد بس اتحفظ');
assert.strictEqual(savedData().products[0].currentStock, stockAfterSale + 2, 'المخزون رجع مرة واحدة');

// طلب جديد بمفتاح جديد: بيتحفظ عادي
await app.act(async () => {
  app.ctx().addReturn({
    invoiceId: inv.id, customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 20, total: 20 }],
    total: 20, refundAmount: 0, date: '2026-12-03', notes: ''
  } as any, { requestId: 'req-return-2' });
});
assert.strictEqual(savedData().returns.length, 2, 'الطلب الجديد بيتحفظ');
await app.unmount();
console.log('PASS E24: الدوسة المزدوجة ما بتعملش مرتجع مكرر ولا مخزون مكرر');
