/**
 * E961 (AGP-237): ترتيب كشف الحساب في نفس اليوم، والخصم المستورد الأكبر من البنود.
 *
 * البند: «ترتيب كشف الحساب في نفس اليوم وخصم مستورد أكبر من البنود».
 * المقاس على r52 (قياس ٦، ١١:٢٢) حكم «مش عيب»: الترتيب بيتبني من `sort` =
 * التاريخ + وقت الإنشاء (statement.ts)، والاستيراد بيرفض الإجمالي السالب اللي
 * بينتج من خصم أكبر من البنود (importValidation: needNonNegative على
 * subtotal/discount/total/paid). الحارس بيثبّت الحقيقتين:
 *
 *   ١) صفوف نفس اليوم بتترتب بوقت الإنشاء، وسطر الخصم بيلزق في فاتورته.
 *   ٢) فاتورة مستوردة بخصم أكبر من البنود (إجمالي سالب) مرفوضة برسالة بتسمّي
 *      الفاتورة — مش بتنستورد «بنجاح» ورقمها سالب.
 */
import assert from 'node:assert';
import { buildCustomerStatement } from '../../src/lib/statement';
import { validateImportData } from '../../src/db/importValidation';

console.log('E961 · AGP-237 · ترتيب الكشف في نفس اليوم + رفض خصم مستورد أكبر من البنود');

const now = '2026-12-15T00:00:00.000Z';
const customer = { id: 'c1', name: 'عميل', phone: '', address: '', region: '', notes: '', status: 'active', openingBalance: 0, createdAt: now, updatedAt: now } as any;

// ── ١) نفس اليوم: الترتيب بوقت الإنشاء ────────────────────────────────
const day = '2026-12-01';
const data: any = {
  customers: [customer],
  invoices: [
    { id: 'inv1', number: 'INV-1', customerId: 'c1', customerName: 'عميل', date: day,
      items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 110, total: 220 }],
      subtotal: 220, discount: 20, total: 200, paid: 0, remaining: 200, notes: '',
      createdAt: day + 'T10:00:00.000Z', updatedAt: now },
    { id: 'inv2', number: 'INV-2', customerId: 'c1', customerName: 'عميل', date: day,
      items: [{ productId: 'p1', productName: 'صنف', quantity: 3, unitPrice: 100, total: 300 }],
      subtotal: 300, discount: 0, total: 300, paid: 0, remaining: 300, notes: '',
      createdAt: day + 'T12:00:00.000Z', updatedAt: now }
  ],
  collections: [
    { id: 'col1', customerId: 'c1', customerName: 'عميل', invoiceId: 'inv1', amount: 100, date: day,
      notes: '', createdAt: day + 'T11:00:00.000Z' }
  ],
  returns: [], payments: [], representativeReturns: [], stockReceipts: [], inventoryLayers: []
};
const st: any = buildCustomerStatement(customer, data, 'detailed');
const kinds = (st.rows || []).map((r: any) => r.kind);
assert.deepStrictEqual(kinds, ['invoice', 'discount', 'collection', 'invoice'],
  `ترتيب صفوف نفس اليوم: فاتورة ١٠:٠٠ ← خصمها ← تحصيل ١١:٠٠ ← فاتورة ١٢:٠٠ — طلع ${kinds.join(' , ')}`);
assert.ok((st.rows || []).every((r: any) => String(r.date).slice(0, 10) === day),
  'كل الصفوف بتاريخ اليوم نفسه — ' + (st.rows || []).map((r: any) => r.date).join(' , '));
assert.strictEqual(Number(st.balance), 220 - 20 + 300 - 100,
  `والرصيد ٤٠٠ (٢٢٠ − ٢٠ + ٣٠٠ − ١٠٠) — طلع ${st.balance}`);

// سطر الخصم لازم يبقى بعد فاتورته مباشرةً، مش قبلها
const inv1At = kinds.indexOf('invoice');
assert.strictEqual(kinds[inv1At + 1], 'discount', 'سطر خصم الفاتورة بعدها مباشرةً — ' + kinds.join(' , '));

// ── ٢) خصم مستورد أكبر من البنود: مرفوض بالاسم ───────────────────────
const imported: any = {
  customers: [customer],
  products: [{ id: 'p1', name: 'صنف', purchasePrice: 60, salePrice: 100, currentStock: 10, unit: 'عبوة' }],
  invoices: [{
    id: 'imp1', number: 'IMP-9', customerId: 'c1', customerName: 'عميل', date: '2026-12-02',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitPrice: 100, total: 100 }],
    subtotal: 100, discount: 150, total: -50, paid: 0
  }]
};
const problems = validateImportData(imported);
const hit = problems.find(p => /IMP-9/.test(p.message) && /سالب/.test(p.message));
assert.ok(hit, 'فاتورة بخصم ١٥٠ على بنود ١٠٠ (إجمالي −٥٠) مرفوضة برسالة بتسمّي الفاتورة — المشاكل: '
  + problems.map(p => p.message).join(' | '));
assert.ok(problems.some(p => /invoices\[0\]/.test(p.path)), 'والرسالة بتشاور على صف الفاتورة — ' + problems.map(p => p.path).join(' , '));

// تحكّم إيجابي: نفس الفاتورة بخصم ٤٠ (أقل من البنود) بتعدي
const okImport: any = JSON.parse(JSON.stringify(imported));
okImport.invoices[0].discount = 40;
okImport.invoices[0].total = 60;
const okProblems = validateImportData(okImport);
assert.ok(!okProblems.some(p => /invoices\[0\]/.test(p.path) && /سالب/.test(p.message)),
  'خصم ٤٠ على بنود ١٠٠ بيعدي — اللي ظهر: ' + okProblems.map(p => p.message).join(' | '));

console.log('PASS E961: صفوف نفس اليوم بترتيب وقت الإنشاء والخصم بعد فاتورته، والخصم المستورد الأكبر من البنود مرفوض بالاسم');
