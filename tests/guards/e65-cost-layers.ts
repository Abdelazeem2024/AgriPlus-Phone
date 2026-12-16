/**
 * E65: حذف/تعديل الفاتورة والمرتجع يرجّع طبقات التكلفة الأصلية، فلا تتغيّر
 * الأرباح بعد أي تعديل.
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
const sumQty = (d: any) => (d.inventoryLayers || []).reduce((s: number, l: any) => s + l.quantity, 0);
const sumValue = (d: any) => (d.inventoryLayers || []).reduce((s: number, l: any) => s + l.quantity * l.unitCost, 0);

let invId = '';
await app.act(async () => {
  app.ctx().addInvoice({
    customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 4, unitPrice: 200, total: 800 }],
    subtotal: 800, discount: 0, total: 800, notes: '', date: '2026-03-01'
  });
});
let d = savedData();
invId = d.invoices[0].id;
assert.strictEqual(d.invoices[0].items[0].costAtSale, 10, 'تكلفة البيع من أقدم طبقة = 10');
assert.strictEqual(sumQty(d), 6, 'بعد بيع 4 من 10 يبقى 6 في الطبقات');

await app.act(async () => { app.ctx().deleteInvoice(invId); });
d = savedData();
assert.strictEqual(sumQty(d), 10, 'حذف الفاتورة يجب أن يرجّع 4 وحدات للطبقات');
assert.strictEqual(sumValue(d), 5 * 10 + 5 * 20, 'الطبقات الراجعة بتكلفتها الأصلية لا بسعر اليوم');

// مرتجع عميل: البضاعة الراجعة تعود بطبقة تكلفتها
let retInvoiceId = '';
await app.act(async () => {
  app.ctx().addInvoice({
    customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 4, unitPrice: 200, total: 800 }],
    subtotal: 800, discount: 0, total: 800, notes: '', date: '2026-03-02'
  });
});
retInvoiceId = savedData().invoices[0].id;
const retInvoiceCost = savedData().invoices[0].items[0].costAtSale;
assert.ok(typeof retInvoiceCost === 'number' && retInvoiceCost > 0, 'تكلفة الفاتورة يجب أن تكون مسجَّلة');
await app.act(async () => {
  app.ctx().addReturn({
    invoiceId: retInvoiceId, customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 200, total: 400 }],
    total: 400, date: '2026-03-03', notes: ''
  });
});
d = savedData();
assert.strictEqual(sumQty(d), 8, 'مرتجع 2 بعد بيع 4 يجب أن يرجّع الطبقات إلى 8');
assert.strictEqual(d.returns[0].items[0].costAtSale, retInvoiceCost, 'المرتجع يحمل تكلفة الفاتورة الأصلية نفسها');
console.log('PASS E65: الطبقات ترجع بتكلفتها الأصلية بعد الحذف والمرتجع');
await app.unmount();
