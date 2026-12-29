/**
 * E1010 (1.7.51، طلب المالك): «تسوية عميل» — خصم صريح من مديونية العميل
 * بلا كاش. مش تحصيل (الخزنة وإجمالي التحصيلات ثابتين)، ومش بيع/مرتجع/
 * مصروف (المخزون وربح الفواتير القديمة ثابتين).
 * الأرقام: رصيد 1000 − تسوية 250 = 750، تعديلها 300 ⇒ 700، حذفها ⇒ 1000.
 * المصدر الواحد صف دائن في كشف العميل (statement.ts): منه الرصيد
 * والمديونون عند المساعد والطباعة/الـPDF والفترة.
 * التصدير الشامل يحمل القسم بالحرف، وملف قديم بلا القسم يفتح فاضيًا،
 * والاستيراد يرفض صفر/سالب/يتيم/بلا تاريخ/معرّف مكرر.
 */
import assert from 'node:assert';
import { buildCustomerStatement, customerBalance, customerLedger, customerPeriodStatement } from '../../src/lib/statement';
import { validateImportData } from '../../src/db/importValidation';
import { normalizeData, buildCompleteBackup, getDefaultData } from '../../src/db/storage';
import { planArchive } from '../../src/lib/archiveData';
import { computeProfit } from '../../src/lib/profit';
import { understandAndExecute } from '../../src/lib/aiEngine';

console.log('E1010 · 1.7.51 · تسوية عميل بلا كاش من مصدر واحد');
const eq = (a: any, b: number, label: string) =>
  assert.ok(Math.abs(Number(a) - b) < 0.005, `${label}: طلع ${a} والمتوقع ${b}`);
const now = '2026-12-01T00:00:00.000Z';
const cust = { id: 'c1', name: 'أحمد سمير', phone: '0100', address: '', region: '', notes: '',
  status: 'active', openingBalance: 1000, openingBalanceDate: '2026-12-01', createdAt: now, updatedAt: now };
const inv = { id: 'i1', number: 'INV-1', customerId: 'c1', customerName: 'أحمد سمير',
  items: [{ productId: 'p1', productName: 'صنف', quantity: 2, unitPrice: 300, total: 600, costAtSale: 100 }],
  subtotal: 600, discount: 0, total: 600, notes: '', date: '2026-12-02', createdAt: now, updatedAt: now };
const col = { id: 'col1', customerId: 'c1', customerName: 'أحمد سمير', amount: 600,
  date: '2026-12-03', notes: '', createdAt: now };
const settle = (amount: number) => ({ id: 's1', customerId: 'c1', customerName: 'أحمد سمير',
  amount, date: '2026-12-05', notes: 'خصم متفق عليه', createdAt: now, requestId: 'req-1' });
const mk = (settlements: any[]): any => ({
  ...getDefaultData(), customers: [cust], invoices: [inv], collections: [col],
  customerSettlements: settlements,
  products: [{ id: 'p1', name: 'صنف', purchasePrice: 100, salePrice: 300, currentStock: 8, createdAt: now, updatedAt: now }]
});

// قبل: 1000 افتتاحي + 600 فاتورة − 600 تحصيل = 1000
eq(customerBalance('c1', mk([])), 1000, 'الرصيد قبل التسوية');
// تسوية 250 ⇒ 750، وصفها ظاهر في الكشف دائنًا باسمه
const d250 = mk([settle(250)]);
eq(customerBalance('c1', d250), 750, '1000 − 250');
const st = buildCustomerStatement(cust as any, d250, 'detailed');
const row = st.rows.find(r => r.kind === 'settlement');
assert.ok(row && row.credit === 250 && row.debit === 0 && row.desc.includes('تسوية عميل'),
  'صف التسوية في الكشف: ' + JSON.stringify(row));
eq(row!.balance, 750, 'الجارئ بعد صف التسوية');
assert.ok(String(row!.detail || '').includes('مش تحصيل نقدي'), 'التفصيلي يسمّيها مش تحصيل');
// تعديل 300 ⇒ 700، حذف ⇒ 1000 بالظبط
eq(customerBalance('c1', mk([settle(300)])), 700, 'تعديل التسوية 300');
eq(customerBalance('c1', mk([])), 1000, 'حذف التسوية يرجّع الرصيد');
// أكبر من الرصيد (بعد تأكيد المتجر الصريح) ⇒ دائن صريح مش قصّ صامت
eq(customerBalance('c1', mk([settle(1200)])), -200, 'تسوية أكبر من الرصيد');
// دفتر المساعد يجمع: settlements بند مستقل والبنود تجمع على الرصيد
const led = customerLedger(cust as any, d250);
eq(led.settlements, 250, 'بند التسويات في دفتر المساعد');
assert.ok(led.reconciles, 'بنود الدفتر تجمع على الرصيد');
// فترة الكشف: التسوية جوه الفترة دائن، وقبلها مُرحَّلة في الافتتاحي
const period = customerPeriodStatement(st, { fromDate: '2026-12-05', toDate: '2026-12-31' });
eq(period.balance, 750, 'رصيد الفترة');
eq(period.totalCredit, 250, 'دائن الفترة = التسوية');
// المساعد: المديونون من نفس الرصيد (750 مش 1000)
const ai = understandAndExecute('العملاء المديونين', d250);
assert.ok(JSON.stringify(ai).includes('٧٥٠'), 'المساعد يقول 750: ' + JSON.stringify(ai).slice(0, 300));
// مش تحصيل/ربح/مخزون: التحصيلات والربح والمخزون ثابتين قبل وبعد
eq(d250.collections.reduce((s: number, c: any) => s + c.amount, 0), 600, 'إجمالي التحصيلات ثابت');
const profitBefore = computeProfit([inv] as any, [] as any, mk([]).products);
const profitAfter = computeProfit(d250.invoices, [] as any, d250.products);
eq((profitAfter as any).netProfit ?? (profitAfter as any).grossProfit,
   (profitBefore as any).netProfit ?? (profitBefore as any).grossProfit, 'ربح الفاتورة القديمة ثابت');
eq(d250.products[0].currentStock, 8, 'المخزون ثابت');

// تصدير شامل بالحرف ⇒ استيراد: القسم يرجع زي ما هو والرصيد 750
const exported = JSON.parse(JSON.stringify(buildCompleteBackup(normalizeData(d250))));
assert.equal(exported.customerSettlements.length, 1, 'التصدير الشامل يحمل التسوية');
assert.equal(exported.customerSettlements[0].requestId, 'req-1', 'بالحرف: requestId');
assert.equal(validateImportData(exported).length, 0,
  'ملف التصدير نفسه صالح للاستيراد: ' + JSON.stringify(validateImportData(exported)));
const reimported = normalizeData(JSON.parse(JSON.stringify(exported)));
eq(customerBalance('c1', reimported), 750, 'الرصيد بعد دورة تصدير/استيراد');
assert.equal(reimported.customerSettlements[0].amount, 250, 'مبلغ التسوية بعد الدورة');
// ملف قديم بلا القسم: يفتح فاضيًا والرصيد 1000 (توافق خلفي)
const oldFile: any = JSON.parse(JSON.stringify(exported));
delete oldFile.customerSettlements;
assert.equal(validateImportData(oldFile).length, 0, 'ملف قديم بلا تسويات صالح');
const oldNorm = normalizeData(oldFile);
assert.deepEqual(oldNorm.customerSettlements, [], 'القسم الغائب = فاضي');
eq(customerBalance('c1', oldNorm), 1000, 'رصيد الملف القديم');
// استيراد فاسد مرفوض بالاسم: صفر/سالب/يتيم/بلا تاريخ/مكرر
for (const [label, mutate] of [
  ['صفر', (d: any) => { d.customerSettlements[0].amount = 0; }],
  ['سالب', (d: any) => { d.customerSettlements[0].amount = -5; }],
  ['يتيم', (d: any) => { d.customerSettlements[0].customerId = 'ghost'; d.customerSettlements[0].customerName = 'شبح'; }],
  ['بلا تاريخ', (d: any) => { d.customerSettlements[0].date = ''; }],
  ['مكرر', (d: any) => { d.customerSettlements.push({ ...d.customerSettlements[0] }); }],
] as Array<[string, (d: any) => void]>) {
  const bad: any = JSON.parse(JSON.stringify(exported));
  mutate(bad);
  const problems = validateImportData(bad);
  assert.ok(problems.some(p => p.path.startsWith('customerSettlements')),
    `استيراد تسوية ${label} مرفوض: ` + JSON.stringify(problems));
}
// أرشفة بعد التسوية: الصف يتشال وأثره يترحّل — الرصيد ما يتغيّرش
const plan = planArchive(normalizeData(d250), '2027-01-01');
eq(customerBalance('c1', plan.remaining), 750, 'الرصيد بعد الأرشفة');
assert.equal((plan.remaining.customerSettlements || []).length, 0, 'التسوية القديمة اتأرشفت');

console.log('E1010 OK · 1000−250=750 · تعديل 300=700 · حذف=1000 · تصدير/استيراد/أرشفة ثابتة');
