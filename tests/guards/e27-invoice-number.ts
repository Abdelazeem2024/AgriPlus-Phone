/**
 * E27: أرقام الفواتير متسلسلة وفريدة، وحذف فاتورة لا يمسح حركات فاتورة أخرى
 * تشترك معها في الرقم.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-12T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{
    id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 10, salePrice: 20, minStock: 0, currentStock: 100, category: 'insecticide', notes: '', createdAt: now, updatedAt: now
  }],
  inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 100, unitCost: 10, receiptId: 'r1', date: '2026-01-01' }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
// نثبّت العشوائي: قبل الإصلاح كل الأرقام تخرج متطابقة
const realRandom = Math.random;
Math.random = () => 0.5;
const app = await renderApp();
for (let i = 0; i < 3; i++) {
  await app.act(async () => {
    // E1037: ثلاث فواتير متطابقة مقصودة = ثلاثة نماذج بمفاتيح مختلفة
    app.ctx().addInvoice({
      customerId: 'c1', customerName: 'عميل',
      items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 20, total: 20 }],
      subtotal: 20, discount: 0, total: 20, notes: '', date: '2026-12-12'
    }, 0, { requestId: 'e27-inv-' + i });
  });
}
const invoices = savedData().invoices;
assert.strictEqual(invoices.length, 3);
const numbers = invoices.map((i: any) => i.number);
assert.strictEqual(new Set(numbers).size, 3, 'أرقام الفواتير يجب أن تكون فريدة: ' + numbers.join(', '));

const second = invoices[1];
const third = invoices[2];
await app.act(async () => { app.ctx().deleteInvoice(second.id); });
const movements = savedData().stockMovements;
assert.ok(movements.some((m: any) => m.reference === third.id && m.type === 'out'),
  'حركة الفاتورة الثالثة يجب أن تبقى بعد حذف فاتورة أخرى');
Math.random = realRandom;
console.log('PASS E27: أرقام فريدة', numbers.join(', '), 'وحذف لا يمسح حركات غيرها');
await app.unmount();
