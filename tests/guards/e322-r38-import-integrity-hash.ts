/** E322 (R38b / D-16): الاستيراد بيتحقق من بصمة الملف (integrityHash). */
import assert from 'node:assert';
import { setupDom, makeData } from './lib/harness';
import { withIntegrity } from '../../src/lib/dataIntegrity';

const now = '2026-12-14T00:00:00.000Z';
setupDom({ storage: {} });
const storage = await import('../../src/db/storage');

const base = () => {
  const d: any = makeData({
    customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
    products: [{ id: 'p1', name: 'صنف', unit: 'عبوة', category: 'insecticide', barcode: '',
      minStock: 0, currentStock: 1, purchasePrice: 200, salePrice: 300, createdAt: now, updatedAt: now }],
    invoices: [{ id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'عميل', date: '2026-12-01',
      items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 300, total: 300 }],
      subtotal: 300, discount: 0, total: 300, paid: 0, createdAt: now, updatedAt: now }]
  });
  delete d.integrityHash; delete d.savedAt;
  return d;
};

{
  const signed = withIntegrity(JSON.parse(JSON.stringify(base())));
  const r = await storage.importFromJSON(JSON.stringify(signed), { allowEmpty: true, acknowledgeMissing: true });
  assert.strictEqual(r.success, true, `ملف صحيح بيعدّي — ${r.message}`);
  assert.ok(!/بلا بصمة/.test(r.message), `ومن غير تحذير بصمة — ${r.message}`);
}
{
  const signed: any = withIntegrity(JSON.parse(JSON.stringify(base())));
  signed.invoices[0].total = 30;
  const r = await storage.importFromJSON(JSON.stringify(signed), { allowEmpty: true, acknowledgeMissing: true });
  assert.strictEqual(r.success, false, `الملف المعدَّل مرفوض — ${r.message}`);
  // قواعد الاستيراد الحسابية بترفضه في المعاينة قبل فحص البصمة، وبتسمّي
  // الفاتورة والرقمين — رفض أوضح، مش أضعف.
  // Band B: فحص البصمة في المعاينة قبل الحساب — رفض مسمى بالبصمة
  // (أو بالفاتورة لو الحساب سبق)؛ الاتنين رفض واضح مش قبول.
  assert.ok(/اتعدّل بعد ما اتصدّر/.test(r.message)
    || (/INV-1/.test(r.message) && /الإجمالي المكتوب \(30\)/.test(r.message)),
    `رسالة عربية واضحة بالرفض — ${r.message}`);
}
{
  // تعديل لا يكسر الحساب (اسم العميل) لازم يقع في بصمة السلامة نفسها
  const signed: any = withIntegrity(JSON.parse(JSON.stringify(base())));
  signed.customers[0].name = 'عميل معدَّل';
  signed.invoices[0].customerName = 'عميل معدَّل';
  const r = await storage.importFromJSON(JSON.stringify(signed), { allowEmpty: true, acknowledgeMissing: true });
  assert.strictEqual(r.success, false, `تعديل الاسم بعد التصدير مرفوض بالبصمة — ${r.message}`);
  assert.ok(/اتعدّل بعد ما اتصدّر/.test(r.message), `رسالة البصمة العربية — ${r.message}`);
}
{
  const r = await storage.importFromJSON(JSON.stringify(base()), { allowEmpty: true, acknowledgeMissing: true });
  assert.strictEqual(r.success, true, `ملف بلا بصمة بيعدّي — ${r.message}`);
  assert.ok(/بلا بصمة تحقق/.test(r.message), `وبتحذير — ${r.message}`);
}
console.log('PASS E322: الاستيراد بيتحقق من بصمة الملف — المعدَّل مرفوض، وبلا بصمة بيعدّي بتحذير');
