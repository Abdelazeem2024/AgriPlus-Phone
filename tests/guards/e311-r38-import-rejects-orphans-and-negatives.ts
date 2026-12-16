/** E311 (R38b / D-06): الاستيراد بيرفض المعرّفات المكررة والروابط اليتيمة والمبالغ السالبة. */
import assert from 'node:assert';
import { setupDom, makeData, savedData } from './lib/harness';

const now = '2026-12-14T00:00:00.000Z';
setupDom({ storage: {} });
const storage = await import('../../src/db/storage');

const base = () => {
  const d: any = makeData({
    customers: [
      { id: 'c1', name: 'عميل ١', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now },
      { id: 'c2', name: 'عميل ٢', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }
    ]
  });
  d.integrityHash = undefined; d.savedAt = undefined;
  return d;
};
async function attempt(mutate: (d: any) => void) {
  const d = base();
  mutate(d);
  return await storage.importFromJSON(JSON.stringify(d), { allowEmpty: true, acknowledgeMissing: true });
}

{
  const r = await attempt(d => { d.customers[1].id = 'c1'; });
  assert.strictEqual(r.success, false, `عميلين بنفس المعرّف مرفوض — ${r.message}`);
  assert.ok(/مكرر/.test(r.message), `الرسالة بتقول مكرر — ${r.message.slice(0, 120)}`);
}
{
  const r = await attempt(d => {
    d.invoices = [{ id: 'inv1', number: 'INV-1', customerId: 'ghost', customerName: 'مش موجود', date: '2026-12-01',
      items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100 }],
      subtotal: 100, discount: 0, total: 100, paid: 0, createdAt: now, updatedAt: now }];
  });
  assert.strictEqual(r.success, false, `فاتورة لعميل مش موجود مرفوضة — ${r.message}`);
  assert.ok(/مش موجود/.test(r.message), `الرسالة بتسمّي العميل — ${r.message.slice(0, 140)}`);
}
{
  const r = await attempt(d => {
    d.collections = [{ id: 'col1', invoiceId: '', customerId: 'c1', customerName: 'عميل ١', amount: -500, date: '2026-12-02', notes: '', createdAt: now }];
  });
  assert.strictEqual(r.success, false, `تحصيل بمبلغ سالب مرفوض — ${r.message}`);
  assert.ok(/سالب/.test(r.message), `الرسالة بتقول سالب — ${r.message.slice(0, 140)}`);
}
{
  const r = await attempt(d => {
    d.collections = [{ id: 'col1', invoiceId: 'inv-ghost', customerId: 'c1', customerName: 'عميل ١', amount: 100, date: '2026-12-02', notes: '', createdAt: now }];
  });
  assert.strictEqual(r.success, false, `تحصيل مربوط بفاتورة مش موجودة مرفوض — ${r.message}`);
}
{
  const r = await attempt(d => {
    // D-06e (r42): سطر فاتورة على صنف مش موجود بقى مرفوض — فالحالة «السليمة»
    // لازم يكون الصنف `p1` موجود فعلاً في الملف، وإلا الحالة بتقيس حاجة تانية.
    d.products = [{ id: 'p1', name: 'صنف', unit: 'عبوة', category: 'insecticide', barcode: '',
      minStock: 0, currentStock: 1, purchasePrice: 60, salePrice: 100, createdAt: now, updatedAt: now }];
    d.invoices = [{ id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'عميل ١', date: '2026-12-01',
      items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100 }],
      subtotal: 100, discount: 0, total: 100, paid: 0, createdAt: now, updatedAt: now }];
    d.collections = [{ id: 'col1', invoiceId: 'inv1', customerId: 'c1', customerName: 'عميل ١', amount: 100, date: '2026-12-02', notes: '', createdAt: now }];
  });
  assert.strictEqual(r.success, true, `ملف سليم بيعدّي — ${r.message}`);
  assert.strictEqual((savedData().customers || []).length, 2, 'والاستيراد اتنفّذ');
}
console.log('PASS E311: الاستيراد بيرفض المعرّفات المكررة والروابط اليتيمة والمبالغ السالبة — والملف السليم بيعدّي');
