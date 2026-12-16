/**
 * E343 (R40 / D-06b): الاستيراد بيرفض تكلفة أو سعر صنف سالب.
 * العيب على r39: ملف فيه صنف بـ purchasePrice = −5 أو salePrice = −10 كان
 * بيعدّي الاستيراد بصمت («تم الاستيراد بنجاح»)، فيدخل الملف ويسمّم تقييم
 * المخزون والأرباح من غير ما حد يعرف منين. نفس هارنس D-06 (e321) — بس على
 * مستوى الصنف، اللي كان خارج الفحص.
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
const product = (over: any) => ({
  id: 'p1', name: 'مبيد حشري', unit: 'لتر', category: 'مبيدات', barcode: '', minStock: 0,
  currentStock: 10, purchasePrice: 100, salePrice: 150, createdAt: now, updatedAt: now, ...over
});

// ── ١) تكلفة صنف سالبة ⇒ مرفوضة، والرسالة بتسمّي الصنف والرقم ──
{
  const d = base();
  d.products = [product({ purchasePrice: -5 })];
  const r = await storage.importFromJSON(JSON.stringify(d), { allowEmpty: true, acknowledgeMissing: true });
  assert.strictEqual(r.success, false, `تكلفة صنف سالبة مرفوضة — ${r.message}`);
  assert.ok(/سالب/.test(r.message), `الرسالة بتقول سالب — ${r.message.slice(0, 160)}`);
  assert.ok(/مبيد حشري/.test(r.message), `الرسالة بتسمّي الصنف — ${r.message.slice(0, 160)}`);
  assert.strictEqual(((savedData() || {}) as any).products?.length || 0, 0, 'ومااتخزنتش');
}
// ── ٢) سعر بيع صنف سالب ⇒ مرفوض ──
{
  const d = base();
  d.products = [product({ salePrice: -10 })];
  const r = await storage.importFromJSON(JSON.stringify(d), { allowEmpty: true, acknowledgeMissing: true });
  assert.strictEqual(r.success, false, `سعر صنف سالب مرفوض — ${r.message}`);
  assert.ok(/سالب/.test(r.message), `الرسالة بتقول سالب — ${r.message.slice(0, 160)}`);
}
// ── ٣) تكلفة سالبة في بند استلام ⇒ مرفوضة ──
{
  const d = base();
  d.products = [product({})];
  d.stockReceipts = [{ id: 'sr1', number: 'SR-1', representativeId: '', date: '2026-12-01',
    items: [{ productId: 'p1', productName: 'مبيد حشري', quantity: 2, unitCost: -20 }],
    totalValue: 0, paidAmount: 0, createdAt: now, updatedAt: now }];
  const r = await storage.importFromJSON(JSON.stringify(d), { allowEmpty: true, acknowledgeMissing: true });
  assert.strictEqual(r.success, false, `تكلفة بند استلام سالبة مرفوضة — ${r.message}`);
}
// ── ٤) صنف سليم (تكلفة وسعر موجبين) بيعدّي ──
{
  const d = base();
  d.products = [product({})];
  const r = await storage.importFromJSON(JSON.stringify(d), { allowEmpty: true, acknowledgeMissing: true });
  assert.strictEqual(r.success, true, `صنف سليم بيعدّي — ${r.message}`);
}
console.log('PASS E343: الاستيراد بيرفض تكلفة/سعر صنف سالب وبيسمّي الصنف');
