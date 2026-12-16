/**
 * E422 (AGP-182 · D-NEW-08 · P-009): ثغرات تحقق استيراد باقية.
 * المقاس على r56: **دفعة سالبة** بتتقبل، **كمية طبقة مخزون سالبة** بتتقبل،
 * **طبقة على صنف مش موجود** بتتقبل. النتيجة: ملف
 * بيسمّم فلوس المندوب وتقييم المخزون من أول فتح، والبرنامج بيقول «تم الاستيراد بنجاح».
 *
 * الحارس بيمر على نفس المسار اللي الشاشة بتمشي عليه (`validateImportData` ثم
 * `importFromJSON`) وبيقيس الرفض **قبل** أي كتابة، مع تحكّم إن الملف السليم بيعدّي.
 */
import assert from 'node:assert';
import { setupDom, makeData, STORAGE_KEY, savedData } from './lib/harness';

const now = '2026-12-15T00:00:00.000Z';
const cust = { id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now };
const prod = { id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 10, salePrice: 20, minStock: 0, currentStock: 0, category: 'insecticide', notes: '', createdAt: now, updatedAt: now };
const rep = { id: 'r1', name: 'مندوب', phone: '', region: '', active: true, openingBalance: 0, createdAt: now, updatedAt: now };
const base = () => makeData({ customers: [cust], products: [prod], representatives: [rep] });

setupDom({ storage: { [STORAGE_KEY]: JSON.stringify(base()) } });
const storage: any = await import('../../src/db/storage');
const v: any = await import('../../src/db/importValidation');

const cases: Array<[string, any]> = [
  ['دفعة سالبة', { ...base(), payments: [{ id: 'pay1', representativeId: 'r1', representativeName: 'مندوب', amount: -500, date: '2026-01-01', createdAt: now }] }],
  ['كمية طبقة مخزون سالبة', { ...base(), inventoryLayers: [{ id: 'L1', productId: 'p1', quantity: -5, unitCost: 10, receiptId: '', date: '2026-01-01' }] }],
  ['طبقة على صنف مش موجود', { ...base(), inventoryLayers: [{ id: 'L2', productId: 'ghost', quantity: 5, unitCost: 10, receiptId: '', date: '2026-01-01' }] }]
  // E976: رصيد صنف سالب اتشال من حالات الرفض — البيع فوق المخزون بتحذير
  // قرار مالك معتمد، ورفضه كان بيمنع استرجاع تصدير البرنامج نفسه (e976).
];

for (const [name, data] of cases) {
  const problems = v.validateImportData(data);
  assert.ok(problems.length > 0, `${name}: لازم تترفض قبل الكتابة — عدّت كأنها سليمة`);
  const res = await storage.importFromJSON(JSON.stringify(data), { acknowledgeMissing: true });
  assert.strictEqual(res.success, false, `${name}: والاستيراد نفسه لازم يرفض — رجع success`);
  const after = savedData() || {};
  assert.strictEqual((after.payments || []).length, 0, `${name}: ومفيش كتابة حصلت`);
  assert.ok((after.inventoryLayers || []).length === 0, `${name}: ومفيش طبقات اتكتبت`);
}

// ── تحكّم: نفس الملف سليم الأرقام بيعدّي ──
const okData: any = { ...base(), payments: [{ id: 'pay9', representativeId: 'r1', representativeName: 'مندوب', amount: 500, date: '2026-01-01', createdAt: now }], inventoryLayers: [{ id: 'L9', productId: 'p1', quantity: 5, unitCost: 10, receiptId: '', date: '2026-01-01' }] };
assert.deepStrictEqual(v.validateImportData(okData), [], 'الملف السليم مالوش مشاكل');
const okRes = await storage.importFromJSON(JSON.stringify(okData), { acknowledgeMissing: true });
assert.strictEqual(okRes.success, true, 'والسليم بيتستورد: ' + okRes.message);

console.log('PASS e422: دفعة سالبة وطبقة سالبة/يتيمة مرفوضين قبل الكتابة، والسليم بيعدّي (رصيد سالب معتمد — e976)');
