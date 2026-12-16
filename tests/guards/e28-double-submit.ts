/**
 * E28: نفس نموذج البيع لو وصل مرتين (دوسة مزدوجة) يُحفظ مرة واحدة فقط.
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
const inv = {
  customerId: 'c1', customerName: 'عميل',
  items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 20, total: 40 }],
  subtotal: 40, discount: 0, total: 40, notes: '', date: '2026-12-12'
};
// دوسة أولى ثم دوسة ثانية بعد إعادة رسم الشاشة — كما يحدث فعلاً
await app.act(async () => { app.ctx().addInvoice({ ...inv }, 0, { requestId: 'req-1' }); });
await app.act(async () => { app.ctx().addInvoice({ ...inv }, 0, { requestId: 'req-1' }); });
assert.strictEqual(savedData().invoices.length, 1, 'يجب حفظ فاتورة واحدة فقط');
assert.strictEqual(savedData().products[0].currentStock, 8, 'المخزون يجب أن يُخصم مرة واحدة');

// مفتاح التكرار لا يُستهلك إذا رُفضت المحاولة — وإلا صارت المحاولة الصحيحة
// التالية «مكررة» وضاعت الفاتورة.
// (كان الرفض هنا «مخزون غير كافٍ». بعد قرار المالك ١١ ديسمبر ومنقوله للهاتف
//  ١٣ ديسمبر: البيع أكتر من المخزون مسموح بعد تأكيد، فالحالة المرفوضة بقت سطراً
//  غير صالح — كمية صفر — وده رفض حقيقي مش بيسأل.)
await app.act(async () => {
  app.ctx().addInvoice({
    customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 0, unitPrice: 20, total: 0 }],
    subtotal: 0, discount: 0, total: 0, notes: '', date: '2026-12-12'
  }, 0, { requestId: 'req-2' });
});
await app.act(async () => {
  app.ctx().addInvoice({
    customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 20, total: 20 }],
    subtotal: 20, discount: 0, total: 20, notes: '', date: '2026-12-12'
  }, 0, { requestId: 'req-2' });
});
assert.strictEqual(savedData().invoices.length, 2, 'المحاولة الصحيحة بعد الرفض يجب أن تُحفظ');
assert.strictEqual(savedData().products[0].currentStock, 7, 'المخزون يجب أن يُخصم للفاتورة الصحيحة فقط');
console.log('PASS E28: دوسة مزدوجة = فاتورة واحدة');
await app.unmount();
