/**
 * E400 (r52 / AGP-234): سطور التدقيق في الحذف والإلغاء بلا مبلغ/طرف/اتجاه.
 * المقاس على r51: حذف فاتورة ٢٠٠ ⇒ amount=null وparty=undefined · إلغاء مرتجع
 * ١٠٠ ⇒ amount=null. سطور الإنشاء سليمة (e274) فالعيب في مساري الحذف والإلغاء.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, savedData } from './lib/harness';
console.log('E400 · AGP-234 · سجل التدقيق: الفلوس في التعديل والحذف والإلغاء');

const now = '2026-12-15T00:00:00.000Z';
setupDom({ storage: { 'agri-plus-data': JSON.stringify(makeData({
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة',
    purchasePrice: 60, salePrice: 100, minStock: 0, currentStock: 50, category: 'pesticide', notes: '', createdAt: now, updatedAt: now }],
  invoices: [{ id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'عميل', date: '2026-12-01',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100, total: 200 }],
    subtotal: 200, discount: 0, total: 200, paid: 200, remaining: 0, notes: '', createdAt: now, updatedAt: now },
    { id: 'inv2', number: 'INV-2', customerId: 'c1', customerName: 'عميل', date: '2026-12-02',
      items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 100, total: 200 }],
      subtotal: 200, discount: 0, total: 200, paid: 0, remaining: 200, notes: '', createdAt: now, updatedAt: now }],
  collections: [{ id: 'col1', customerId: 'c1', customerName: 'عميل', invoiceId: 'inv1', amount: 200, date: '2026-12-01', createdAt: now }],
  returns: [{ id: 'ret1', invoiceId: 'inv1', customerId: 'c1', customerName: 'عميل', date: '2026-12-03',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100 }],
    subtotal: 100, total: 100, refundAmount: 0, notes: '', createdAt: now }]
})) } });
const W = () => (globalThis as any).window;
W().alert = () => {};
W().confirm = () => true;
const app = await renderApp();
const ctx: any = app.ctx();

// إلغاء مرتجع ١٠٠
await app.act(async () => {
  ctx.cancelReturn('ret1', { reason: 'اختبار', cashReturned: false } as any);
  await new Promise(r => setTimeout(r, 30));
});
const cancelRow = (savedData()?.auditLogs || []).filter((l: any) => l.action === 'cancel' && l.entity === 'return').slice(-1)[0];
assert.ok(cancelRow, 'فيه سطر تدقيق لإلغاء المرتجع');
assert.strictEqual(Number(cancelRow.amount), 100, `إلغاء مرتجع ١٠٠ لازم يسجّل المبلغ ١٠٠ — طلع ${JSON.stringify(cancelRow.amount)}`);
assert.strictEqual(cancelRow.party, 'عميل', `والطرف — طلع ${JSON.stringify(cancelRow.party)}`);
assert.strictEqual(cancelRow.direction, 'in', `والاتجاه — طلع ${JSON.stringify(cancelRow.direction)}`);

// حذف فاتورة ٢٠٠
await app.act(async () => {
  ctx.deleteInvoice('inv2');
  await new Promise(r => setTimeout(r, 30));
});
const delRow = (savedData()?.auditLogs || []).filter((l: any) => l.action === 'delete' && l.entity === 'invoice').slice(-1)[0];
assert.ok(delRow, 'فيه سطر تدقيق لحذف الفاتورة');
assert.strictEqual(Number(delRow.amount), 200, `حذف فاتورة ٢٠٠ لازم يسجّل المبلغ ٢٠٠ — طلع ${JSON.stringify(delRow.amount)}`);
assert.strictEqual(delRow.party, 'عميل', `والطرف — طلع ${JSON.stringify(delRow.party)}`);
assert.strictEqual(delRow.direction, 'out', `والاتجاه — طلع ${JSON.stringify(delRow.direction)}`);
// ── تعديل الفاتورة: السطر لازم يحمل المبلغ والطرف والاتجاه ──────────
// البند بيقول «في التعديل والحذف والإلغاء». الحذف والإلغاء فوق؛ التعديل كان
// بيسجّل نص «الإجمالي ٢٠٠ ← ١٠٠» وبس، فخانة `amount` فاضية والسجل ما ينفعش
// مطابقة فلوس بنفس قاعدة A-21 اللي الحذف والإلغاء اتصلحوا بيها.
await app.act(async () => {
  ctx.updateInvoice('inv1', { items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100 }],
    subtotal: 100, discount: 0, total: 100 } as any);
  await new Promise(r => setTimeout(r, 40));
});
const editRow = (savedData()?.auditLogs || []).filter((l: any) => l.action === 'update' && l.entity === 'invoice').slice(-1)[0];
assert.ok(editRow, 'فيه سطر تدقيق لتعديل الفاتورة');
assert.strictEqual(Number(editRow.amount), 100,
  `تعديل فاتورة لإجمالي ١٠٠ لازم يسجّل المبلغ ١٠٠ — طلع ${JSON.stringify(editRow.amount)}`);
assert.strictEqual(editRow.party, 'عميل', `والطرف — طلع ${JSON.stringify(editRow.party)}`);
assert.strictEqual(editRow.direction, 'in', `والاتجاه — طلع ${JSON.stringify(editRow.direction)}`);

// ── تعديل الخصم وحده: نفس المسار التاني (itemsUnchanged + فرع الخصم) ──
await app.act(async () => {
  ctx.updateInvoice('inv1', { discount: 10 } as any);
  await new Promise(r => setTimeout(r, 40));
});
const discRow = (savedData()?.auditLogs || [])
  .filter((l: any) => l.action === 'update' && l.entity === 'invoice' && /الخصم \d+ ← 10/.test(String(l.details))).slice(-1)[0];
assert.ok(discRow, 'فيه سطر تدقيق لتعديل الخصم');
assert.strictEqual(Number(discRow.amount), 90,
  `تعديل الخصم لإجمالي ٩٠ (١٠٠ − ١٠) لازم يسجّل المبلغ ٩٠ — طلع ${JSON.stringify(discRow.amount)}`);
assert.strictEqual(discRow.party, 'عميل', `والطرف — طلع ${JSON.stringify(discRow.party)}`);
assert.strictEqual(discRow.direction, 'in', `والاتجاه — طلع ${JSON.stringify(discRow.direction)}`);

console.log('PASS e400: سطور التعديل والحذف والإلغاء بتحمل المبلغ والطرف والاتجاه');
