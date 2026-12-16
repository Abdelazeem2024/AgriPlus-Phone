/**
 * E67: التحصيل الحر اللي في ملاحظته رقم الفاتورة مش مرتبط بالفاتورة —
 * الربط بمعرّف الفاتورة، مش بمطابقة نص (نفس عيب E29).
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-12T00:00:00.000Z';
const seeded = makeData({
  // AGP-101: التحصيل بقى يتطلب عميلًا موجودًا (كان بيقبل معرّف وهمي ويتخزن يتيمًا)
  // — الفيكستشر ده كان بيستخدم 'c9' بلا عميل مسجّل.
  customers: [
    { id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now },
    { id: 'c9', name: 'عميل بلا فواتير', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }
  ],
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
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 20, total: 20 }],
    subtotal: 20, discount: 0, total: 20, notes: '', date: '2026-12-12'
  });
});
// R27 (A-01): التحصيل من الشاشة بقى بيتوزّع على فواتير العميل **الأقدم أولاً**،
// والربط بالمعرّف مش بنص الملاحظة. فاتورة تانية (الأحدث) رقمها مكتوب في الملاحظة:
// لو الربط كان بالنص كان هيتعلّق بيها — الصح إنه يتعلّق بالأقدم.
await app.act(async () => {
  app.ctx().addInvoice({
    customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 25, total: 50 }],
    subtotal: 50, discount: 0, total: 50, notes: '', date: '2026-12-13'
  });
});
const [invOld, invNew] = savedData().invoices;
await app.act(async () => {
  app.ctx().addCollection({
    customerId: 'c1', customerName: 'عميل', amount: 15, date: '2026-12-12',
    notes: 'دفعة نقدية — ' + invNew.number
  });
});
let d = savedData();
assert.strictEqual((d.collections[0] as any).invoiceId, invOld.id,
  'التحصيل اتربط بالأقدم (معرّف) مش بالفاتورة اللي رقمها في الملاحظة');

// الفاتورة اللي رقمها في الملاحظة مش عليها تحصيل ⇒ تتحذف
await app.act(async () => { app.ctx().deleteInvoice(invNew.id); });
d = savedData();
assert.strictEqual(d.invoices.length, 1, 'الفاتورة اللي رقمها في الملاحظة مش مرتبطة ⇒ بتتحذف');
assert.strictEqual(d.invoices[0].id, invOld.id, 'واللي عليها التحصيل فضلت');
assert.strictEqual(d.collections.length, 1, 'والتحصيل فضل على العميل');
// R28: العميل يقدر يدفع من غير ربط بفاتورة في الحالة الوحيدة الباقية — عميل بلا فواتير
await app.act(async () => {
  app.ctx().addCollection({ customerId: 'c9', customerName: 'عميل بلا فواتير', amount: 120, date: '2026-12-12', notes: 'دفعة مقدمة' }, { asAdvance: true });
});
const dFree = savedData();
const free = dFree.collections.filter((c: any) => c.customerId === 'c9');
assert.strictEqual(free.length, 1, 'تحصيل حر لعميل بلا فواتير اتسجّل');
assert.ok(!(free[0] as any).invoiceId, 'وغير مربوط بفاتورة (دفعة مقدمة)');
console.log('PASS E67: الربط بمعرّف الفاتورة الأقدم، مش بنص الملاحظة — والفاتورة اللي رقمها في الملاحظة بتتحذف، والعميل بلا فواتير بيدفع حر');

await app.unmount();
