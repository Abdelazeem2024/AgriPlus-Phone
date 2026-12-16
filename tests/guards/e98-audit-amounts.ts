/**
 * E98: سطر المراجعة لازم يقول الفلوس اللي اتغيّرت، مش رقم الفاتورة بس.
 *
 * اللي كان بيحصل: تعديل فاتورة بيسجّل «update / invoice / INV-...» — من غير
 * إجمالي قديم ولا جديد ولا المدفوع. يعني السطر موجود ومايقولش أي حاجة عن
 * اللي اتغيّر في الفلوس، واللي بيراجع بعد شهور مايعرفش يستعيد القيمة القديمة.
 *
 * الحارس ده بيمشي التعديل الحقيقي (updateInvoice) وبعدين يقرا سجل المراجعة
 * اللي اتخزن فعلاً، ويتحقق إن فيه القيمة قبل وبعد.
 */
import assert from 'node:assert';
import { setupDom, renderApp, savedData, makeData } from './lib/harness';

const now = '2026-12-12T00:00:00.000Z';
const seeded = makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 50, salePrice: 100, minStock: 0, currentStock: 20, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }],
  invoices: [{
    id: 'i1', number: 'INV-261201-0001', customerId: 'c1', customerName: 'عميل',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100, total: 200, costAtSale: 50 }],
    subtotal: 200, discount: 0, total: 200, paid: 100, notes: '', date: '2026-12-01', createdAt: now, updatedAt: now
  }]
});
setupDom({ storage: { 'agri-plus-data': JSON.stringify(seeded) } });
const app = await renderApp();

await app.act(async () => {
  app.ctx().updateInvoice('i1', {
    items: [{ productId: 'p1', productName: 'صنف', quantity: 3, unitPrice: 100, total: 300, costAtSale: 50 }] as any,
    discount: 10
  } as any, { paidNow: 50 });
});

const data: any = savedData();
const inv = data.invoices[0];
const entry = (data.auditLogs || []).find((a: any) => a.action === 'update' && a.entity === 'invoice');
assert.ok(entry, 'تعديل الفاتورة اتسجّل في سجل المراجعة');

const details: string = entry.details || '';
// قبل/بعد لكل رقم بيحرّك فلوس
assert.match(details, /الإجمالي\s+\d+(\.\d+)?\s*←\s*\d+/, 'السطر بيقول الإجمالي قبل وبعد: ' + details);
assert.ok(details.includes('200'), 'وفيه الإجمالي القديم (200): ' + details);
assert.ok(details.includes(String(inv.total)), `وفيه الإجمالي الجديد (${inv.total}): ` + details);
assert.match(details, /المدفوع\s+\d+(\.\d+)?\s*←\s*\d+/, 'والمدفوع قبل وبعد: ' + details);
assert.ok(details.includes('100'), 'والمدفوع القديم (100): ' + details);
assert.match(details, /الخصم\s+\d+(\.\d+)?\s*←\s*\d+/, 'والخصم قبل وبعد: ' + details);
assert.ok(details.includes('INV-261201-0001'), 'والسطر بيسمّي الفاتورة: ' + details);
assert.ok(details.length > 30, 'السطر مش مجرد رقم فاتورة: ' + details);

// والإجمالي الجديد نفسه صح (3 × 100 − 10 = 290) — يعني الأرقام في السجل هي الحقيقية
assert.strictEqual(inv.total, 290, 'الإجمالي الجديد 290: ' + inv.total);
assert.ok(details.includes('290'), 'والسطر بيقول 290 زي الفاتورة');

console.log('PASS E98: سجل المراجعة بيسجّل الإجمالي والمدفوع والخصم قبل وبعد، مش رقم الفاتورة بس');
