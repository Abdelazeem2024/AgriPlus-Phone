/**
 * E109: قسم مش موجود في ملف الاستيراد لازم يتقال بالاسم والعدد وحكمه الصح.
 * (r53 / AGP-087: الحكم بقى «هيفضل زي ما هو» لأن الاستيراد فعلاً بيحتفظ بالقسم
 *  — كان النص بيقول «هيتمسح» والكود بيحتفظ، فالتأكيد كان بيكدب.)
 *
 * اللي كان بيحصل: التأكيد كان بيسرد الأقسام اللي في الملف بس. ملف فيه عملاء
 * وبس كان بيتعرض عليه تأكيد نضيف، وبعد الموافقة الأصناف والفواتير والتحصيلات
 * تتمسح من غير ما حد يشوف اسمها في أي رسالة.
 *
 * الحارس ده: ملف فيه عملاء بس فوق محل عنده أصناف وفواتير وتحصيلات — التأكيد
 * لازم يسمّي التلاتة بأعدادهم وبحكمهم الصحيح، والاستيراد مايتنفذش غير بإقرار
 * صريح.
 */
import assert from 'node:assert';
import { setupDom, STORAGE_KEY } from './lib/harness';
import { previewImportFromJSON, importFromJSON, describeImportPreview } from '../../src/db/storage';

const now = '2026-12-12T00:00:00.000Z';
const shop = {
  customers: [{ id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now }],
  products: [{ id: 'p1', name: 'صنف', tradeName: '', activeIngredient: '', concentration: '', company: '', unit: 'عبوة', purchasePrice: 10, salePrice: 20, minStock: 0, currentStock: 5, category: 'insecticide', notes: '', createdAt: now, updatedAt: now }],
  invoices: [{ id: 'i1', number: 'INV-1', customerId: 'c1', customerName: 'عميل', items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 20, total: 20 }], subtotal: 20, discount: 0, total: 20, notes: '', date: '2026-12-01', createdAt: now, updatedAt: now }],
  collections: [{ id: 'col1', customerId: 'c1', customerName: 'عميل', amount: 20, date: '2026-12-02', notes: '', createdAt: now }],
  returns: [], stockReceipts: [], payments: [], stockMovements: [], inventoryLayers: [], representativeReturns: [], auditLogs: [],
  settings: { name: 'شركة', phone: '', address: '', currency: 'ج.م', profitPassword: '1234' },
  license: { activated: false, type: 'trial', machineId: '' }, trialStart: now
};
// ملف فيه عملاء وبس
const file = { customers: [{ ...shop.customers[0], id: 'c2', name: 'عميل الملف' }] };

setupDom({ storage: { [STORAGE_KEY]: JSON.stringify(shop) } });
const json = JSON.stringify(file);
const preview = previewImportFromJSON(json);
assert.strictEqual(preview.success, true, 'الملف نفسه صالح: ' + preview.message);

// 1) نص التأكيد بيسمّي الأقسام الناقصة بأعدادها
const text = describeImportPreview(preview.incoming!, preview.current!, preview.present!);
for (const [label, n] of [['أصناف', 1], ['فواتير', 1], ['تحصيلات', 1]] as const) {
  const re = new RegExp(`${label}: غير موجود في الملف — هيفضل زي ما هو عندك \\(${n}\\)، مش هيتمسح`);
  assert.match(text, re, `التأكيد بيسمّي «${label}» وعددها ${n} وحكمها الصح (هيفضل): ` + text);
}
assert.match(text, /ℹ️ 3 قسم مش موجود في الملف/, 'وبيقول عدد الأقسام اللي هتفضل زي ما هي: ' + text);
assert.match(text, /عملاء: في الملف 1/, 'وبيعرض القسم الموجود بأرقامه: ' + text);

// 2) الاستيراد مايتنفذش غير بإقرار
const blocked = await importFromJSON(json);
assert.strictEqual(blocked.success, false, 'بدون إقرار: الاستيراد مرفوض');
assert.strictEqual((blocked as any).needsAcknowledgement, true, 'وبيرجّع إنه محتاج إقرار');
// R11: الرسالة بتطبع الاسم العربي مش مفتاح الكود (كانت «products»)
assert.match(blocked.message, /أصناف/, 'والرسالة بتسمّي الأقسام بالعربي: ' + blocked.message);
assert.ok(!/\bproducts\b/.test(blocked.message), 'ممنوع مفتاح إنجليزي في رسالة المستخدم: ' + blocked.message);
const after = JSON.parse((globalThis as any).localStorage.getItem(STORAGE_KEY) || 'null');
assert.strictEqual(after.products.length, 1, 'والأصناف لسه موجودة (مااتمسحتش)');

// 3) بإقرار صريح: بيتنفذ
const ok = await importFromJSON(json, { acknowledgeMissing: true });
assert.strictEqual(ok.success, true, 'بإقرار: الاستيراد بينجح: ' + ok.message);
const done = JSON.parse((globalThis as any).localStorage.getItem(STORAGE_KEY) || 'null');
// D-05 (r40): حتى بعد الإقرار، الأقسام الغايبة في الملف بتفضل — الإقرار معناه
// «كمّل والناقص هيفضل زي ما هو»، مش «امسحه». والرسالة بتعدّدهم.
assert.strictEqual(done.products.length, 1, `الأصناف بتفضل بعد الإقرار — طلع ${done.products.length}`);
assert.match(ok.message || '', /سابت زي ما هي/, 'والرسالة بتقول إن الأقسام الناقصة سابت: ' + ok.message);

console.log('PASS E109: التأكيد بيسمّي كل قسم ناقص بعدده وبحكمه الصحيح (هيفضل مش هيتمسح)، والاستيراد مايتنفذش غير بإقرار');
