/**
 * E321 (R38b / D-16): الاستيراد بيرفض المبالغ السالبة، ورسالة الملف التالف عربية.
 * العيب على r38: فاتورة بمبلغ −٣٠٠ ⇒ «تم الاستيراد بنجاح» واتخزنت؛ وملف مش JSON
 * ⇒ رسالة إنجليزية خام («Expected property name or '}' in JSON…»).
 */
import assert from 'node:assert';
import { setupDom, makeData, savedData } from './lib/harness';

const now = '2026-12-14T00:00:00.000Z';
setupDom({ storage: {} });
const storage = await import('../../src/db/storage');

const base = () => {
  const d: any = makeData({
    customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }]
  });
  d.integrityHash = undefined; d.savedAt = undefined;
  return d;
};

// ── ١) فاتورة بمبلغ سالب ⇒ مرفوضة ──
{
  const d = base();
  d.invoices = [{ id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'عميل', date: '2026-12-01',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: -300, total: -300 }],
    subtotal: -300, discount: 0, total: -300, paid: 0, createdAt: now, updatedAt: now }];
  const r = await storage.importFromJSON(JSON.stringify(d), { allowEmpty: true, acknowledgeMissing: true });
  assert.strictEqual(r.success, false, `فاتورة بمبلغ سالب مرفوضة — ${r.message}`);
  assert.ok(/سالب/.test(r.message), `الرسالة بتقول سالب — ${r.message.slice(0, 140)}`);
  assert.strictEqual(((savedData() || {}) as any).invoices?.length || 0, 0, 'ومااتخزنتش');
}
// ── ٢) تحصيل بمبلغ سالب ⇒ مرفوض ──
{
  const d = base();
  d.collections = [{ id: 'col1', invoiceId: '', customerId: 'c1', customerName: 'عميل', amount: -500, date: '2026-12-02', notes: '', createdAt: now }];
  const r = await storage.importFromJSON(JSON.stringify(d), { allowEmpty: true, acknowledgeMissing: true });
  assert.strictEqual(r.success, false, `تحصيل سالب مرفوض — ${r.message}`);
}
// ── ٣) ملف مش JSON ⇒ رسالة عربية ──
{
  const r = await storage.importFromJSON('{ ده مش JSON', { allowEmpty: true, acknowledgeMissing: true });
  assert.strictEqual(r.success, false, 'ملف تالف مرفوض');
  assert.ok(/ملف نسخة صالح/.test(r.message), `رسالة عربية — ${r.message}`);
  assert.ok(!/Expected property|JSON at position|Unexpected token/i.test(r.message), `مفيش نص إنجليزي خام — ${r.message}`);
}
// ── ٤) ملف سليم بيعدّي ──
{
  const d = base();
  // D-06e: الصنف لازم يكون موجود في الملف — الحالة «سليمة» ما تكونش فيها مرجع يتيم
  d.products = [{ id: 'p1', name: 'صنف', unit: 'عبوة', category: 'insecticide', barcode: '',
    minStock: 0, currentStock: 1, purchasePrice: 200, salePrice: 300, createdAt: now, updatedAt: now }];
  d.invoices = [{ id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'عميل', date: '2026-12-01',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 300, total: 300 }],
    subtotal: 300, discount: 0, total: 300, paid: 0, createdAt: now, updatedAt: now }];
  const r = await storage.importFromJSON(JSON.stringify(d), { allowEmpty: true, acknowledgeMissing: true });
  assert.strictEqual(r.success, true, `ملف سليم بيعدّي — ${r.message}`);
}
console.log('PASS E321: الاستيراد بيرفض المبالغ السالبة، ورسالة الملف التالف عربية');
