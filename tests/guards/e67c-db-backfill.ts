/**
 * E67: ترقية لمرة واحدة تربط التحصيلات القديمة بفاتورتها بالمعرّف، ولا
 * تخمّن في الحالة غير القاطعة. وبعد الترقية، حذف الفاتورة بيترفض.
 */
import assert from 'node:assert';
import { loadDb, emptyData } from './lib/dbload';
import { setupDom, renderApp, savedData } from './lib/harness';

const now = '2026-12-12T00:00:00.000Z';
const invoice = (id: string, number: string) => ({
  id, number, customerId: 'c1', customerName: 'عميل',
  items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 20, total: 20 }],
  subtotal: 20, discount: 0, total: 20, notes: '', date: '2026-12-01', createdAt: now, updatedAt: now
});
// صف قديم بالشكل اللي البرنامج القديم كان بيكتبه: بدون invoice_id
const oldCollection = (id: string, notes: string) => ({
  id, customerId: 'c1', customerName: 'عميل', amount: 20, date: '2026-12-01', notes, createdAt: now
});
const data = emptyData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  invoices: [invoice('inv1', 'INV-261201-0001'), invoice('inv2', 'INV-261201-0002'), invoice('inv3', 'INV-261201-0002')],
  collections: [
    oldCollection('col1', 'تحصيل مع فاتورة البيع INV-261201-0001'),
    oldCollection('col2', 'تحصيل مع فاتورة البيع INV-261201-0002') // رقم مكرر → غير قاطع
  ]
});
const { db } = loadDb();
assert.strictEqual(db.saveAllData(data).success, true);
db.closeDb();
db.initDatabase(); // يعيد الترقية والربط
const loaded = db.loadAllData();
const byId: Record<string, any> = {};
for (const c of loaded.collections) byId[c.id] = c;
assert.strictEqual(byId.col1.invoiceId, 'inv1', 'التحصيل القديم القاطع يجب أن يتربط بفاتورته');
assert.ok(!byId.col2.invoiceId, 'الحالة غير القاطعة (رقم مكرر) لا تُخمَّن');

// نفس البيانات بعد الترقية: حذف الفاتورة المرتبطة يترفض
setupDom({ storage: { 'agri-plus-data': JSON.stringify(loaded) } });
const app = await renderApp();
await app.act(async () => { app.ctx().deleteInvoice('inv1'); });
assert.strictEqual(savedData().invoices.some((i: any) => i.id === 'inv1'), true, 'الفاتورة المرتبطة بتحصيل قديم لا تُحذف');
console.log('PASS E67: ترقية التحصيلات القديمة بالمعرّف، والحذف مرفوض');
await app.unmount();
