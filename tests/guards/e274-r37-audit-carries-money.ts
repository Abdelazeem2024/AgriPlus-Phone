/**
 * E274 (R37 / A-21): سطر التدقيق بيحمل الفلوس — المبلغ والطرف والاتجاه.
 * العيب المقاس: بعد بيعة ٢٠٠ وتحصيل ٥٠، كل صفوف السجل `details` = رقم المستند بس
 * و`amount = null` ⇒ السجل ما ينفعش مطابقة فلوس.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-14T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', notes: '', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 50, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }],
  inventoryLayers: [{ id: 'l1', productId: 'p1', quantity: 50, unitCost: 60, receiptId: 'r1', date: '2026-11-01' }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
(globalThis as any).window.alert = () => {};
(globalThis as any).window.confirm = () => true;
const app = await renderApp();
const store = app.ctx() as any;

await app.act(async () => {
  store.addInvoice({ customerId: 'c1', customerName: 'عميل', date: '2026-12-01', paymentMethod: 'cash',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100, total: 200 }],
    subtotal: 200, discount: 0, total: 200 } as any);
});
const invId = savedData().invoices[0].id;
await app.act(async () => {
  store.addCollection({ customerId: 'c1', customerName: 'عميل', amount: 50, date: '2026-12-02', notes: '', invoiceId: invId } as any);
});

const logs = savedData().auditLogs || [];
const invLog = logs.find((l: any) => l.entity === 'invoice' && l.action === 'create');
const collLog = logs.find((l: any) => l.entity === 'collection' && l.action === 'create');
assert.ok(invLog, 'سطر تدقيق لإنشاء الفاتورة');
assert.strictEqual(Number(invLog.amount), 200, `مبلغ الفاتورة ٢٠٠ في السجل — طلع ${invLog.amount}`);
assert.strictEqual(invLog.party, 'عميل', `والطرف اسم العميل — طلع ${invLog.party}`);
assert.strictEqual(invLog.direction, 'in', 'واتجاه الفلوس داخل للمحل');
assert.ok(collLog, 'سطر تدقيق للتحصيل');
assert.strictEqual(Number(collLog.amount), 50, `مبلغ التحصيل ٥٠ في السجل — طلع ${collLog.amount}`);
assert.strictEqual(collLog.party, 'عميل', 'والطرف اسم العميل');
assert.strictEqual(collLog.direction, 'in', 'واتجاه الفلوس داخل');

// مرتجع عميل: سطر تدقيق بمبلغ واتجاه خارج
await app.act(async () => {
  store.addReturn({ customerId: 'c1', customerName: 'عميل', invoiceId: invId, date: '2026-12-03',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100 }],
    total: 100, refundAmount: 0, notes: '' } as any);  // r53: الفاتورة غير محصَّلة ⇒ مفيش كاش مسترد
});
const retLog = (savedData().auditLogs || []).find((l: any) => l.entity === 'return' && l.action === 'create');
assert.ok(retLog, 'سطر تدقيق لإنشاء المرتجع');
assert.strictEqual(Number(retLog.amount), 100, `مبلغ المرتجع ١٠٠ — طلع ${retLog.amount}`);
assert.strictEqual(retLog.direction, 'out', 'والفلوس خارجة من المحل');
await app.unmount();
console.log('PASS E274: سطور التدقيق بتحمل المبلغ والطرف والاتجاه (فاتورة ٢٠٠ · تحصيل ٥٠ · مرتجع ١٠٠ خارج)');
