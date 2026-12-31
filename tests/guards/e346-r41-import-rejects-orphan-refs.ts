/**
 * E346 (r41 / D-06c+d): الاستيراد بيرفض المراجع اليتيمة الجديدة.
 * العيب على r40: بند استلام بيشاور على صنف مش موجود كان بيعدّي، ومرتجع مندوب
 * مربوط باستلام مش موجود كان بيعدّي — فالبضاعة بتتسجل باسم بلا صنف، والرصيد
 * بيتحسب على مستند وهمي، والرسالة بتقول «تم الاستيراد بنجاح».
 * نفس هارنس D-06 (e321/e343).
 */
import assert from 'node:assert';
import { setupDom, makeData, savedData } from './lib/harness';

const now = '2026-12-14T00:00:00.000Z';
setupDom({ storage: {} });
const storage = await import('../../src/db/storage');

const base = () => {
  const d: any = makeData({
    customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
    products: [{ id: 'p1', name: 'مبيد', unit: 'لتر', category: 'مبيدات', barcode: '', minStock: 0, currentStock: 5, purchasePrice: 100, salePrice: 150, createdAt: now, updatedAt: now }],
    representatives: [{ id: 'rep1', name: 'مندوب', phone: '', company: '', createdAt: now, updatedAt: now }]
  });
  d.integrityHash = undefined; d.savedAt = undefined;
  return d;
};
const receipt = (items: any[]) => ({ id: 'sr1', number: 'SR-1', representativeId: 'rep1', date: '2026-12-01',
  items, totalValue: items.reduce((s, i) => s + i.quantity * i.unitCost, 0), paidAmount: 0, createdAt: now, updatedAt: now });

// ── ١) بند استلام على صنف محذوف باسم لقطة ⇒ E1040: يتصلّح متوقفًا
// ويتعلن بالاسم، بدل رفض الملف كله (صورة المالك 2026-12-31) ──
{
  const d = base();
  d.stockReceipts = [receipt([{ productId: 'pX', productName: 'صنف وهمي', quantity: 3, unitCost: 50 }])];
  const r = await storage.importFromJSON(JSON.stringify(d), { allowEmpty: true, acknowledgeMissing: true });
  assert.strictEqual(r.success, true, `بند بصنف محذوف يُصلَح — ${r.message}`);
  assert.ok(r.message.includes('صنف وهمي'), `والإعلان بالاسم — ${r.message.slice(0, 200)}`);
  const back = (savedData().products || []).find((p: any) => p.id === 'pX');
  assert.ok(back && back.active === false && back.currentStock === 3,
    'والصنف رجع متوقفًا برصيد استلامه 3');
}
// ── ٢) مرتجع مندوب مربوط باستلام مش موجود ⇒ مرفوض ──
{
  const d = base();
  d.representativeReturns = [{ id: 'rr1', number: 'RR-1', representativeId: 'rep1', representativeName: 'مندوب',
    receiptId: 'srX', date: '2026-12-02', items: [{ productId: 'p1', productName: 'مبيد', quantity: 1, unitPrice: 150 }],
    totalValue: 150, totalCost: 0, createdAt: now }];
  const r = await storage.importFromJSON(JSON.stringify(d), { allowEmpty: true, acknowledgeMissing: true });
  assert.strictEqual(r.success, false, `مرتجع باستلام مش موجود مرفوض — ${r.message}`);
  assert.ok(/srX/.test(r.message), `الرسالة بتسمّي الاستلام — ${r.message.slice(0, 160)}`);
}
// ── ٣) مرتجع مندوب لمندوب مش موجود ⇒ مرفوض ──
{
  const d = base();
  d.representativeReturns = [{ id: 'rr1', number: 'RR-1', representativeId: 'repX', representativeName: 'وهمي',
    date: '2026-12-02', items: [{ productId: 'p1', productName: 'مبيد', quantity: 1, unitPrice: 150 }],
    totalValue: 150, totalCost: 0, createdAt: now }];
  const r = await storage.importFromJSON(JSON.stringify(d), { allowEmpty: true, acknowledgeMissing: true });
  assert.strictEqual(r.success, false, `مرتجع لمندوب مش موجود مرفوض — ${r.message}`);
  assert.ok(/repX/.test(r.message), `الرسالة بتسمّي المندوب — ${r.message.slice(0, 160)}`);
}
// ── ٤) ملف سليم بمراجع موجودة ⇒ بيعدّي ──
{
  const d = base();
  d.stockReceipts = [receipt([{ productId: 'p1', productName: 'مبيد', quantity: 3, unitCost: 50 }])];
  d.representativeReturns = [{ id: 'rr1', number: 'RR-1', representativeId: 'rep1', representativeName: 'مندوب',
    receiptId: 'sr1', date: '2026-12-02', items: [{ productId: 'p1', productName: 'مبيد', quantity: 1, unitPrice: 150 }],
    totalValue: 150, totalCost: 50, createdAt: now }];
  const r = await storage.importFromJSON(JSON.stringify(d), { allowEmpty: true, acknowledgeMissing: true });
  assert.strictEqual(r.success, true, `ملف سليم بيعدّي — ${r.message}`);
}
console.log('PASS E346: صنف محذوف باسم لقطة يُصلَح متوقفًا (E1040)، ومرتجع باستلام/مندوب مش موجود مرفوض');
