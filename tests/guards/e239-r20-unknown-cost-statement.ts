/** E239 (R20): استلام بتكلفة غير معروفة + دفع ⇒ الكشف ما يقولش «المندوب مدين»، والملخص ما يوصفش إلغاء مرتجع كأنه حذف فاتورة. */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { repBalance } from '../../src/lib/repBalance';
import { stripSecretsForExport } from '../../src/db/storage';

const now = '2026-12-14T00:00:00.000Z';
const data: any = {
  representatives: [{ id: 'r1', name: 'مندوب' }],
  stockReceipts: [{ id: 's1', representativeId: 'r1', date: '2026-12-01', totalValue: 0, items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: null }] }],
  representativeReturns: [],
  payments: [{ id: 'pay1', representativeId: 'r1', date: '2026-12-02', amount: 200 }]
};
const bal = repBalance(data, 'r1');
assert.strictEqual(bal.unknownCostQty, 10, `١٠ وحدات بلا تكلفة — طلع ${bal.unknownCostQty}`);
assert.strictEqual(bal.balanceKnown, false, 'الرصيد «مش محسوب» لما فيه تكلفة مجهولة');
assert.strictEqual(bal.receivedValue, 0, 'القيمة المعروفة صفر (مش بيتحسب صفر كأنه مجاني)');

// استلام بتكلفة معروفة يفضل يحكم عادي
// U-29: الإجمالي المعلن لازم يطابق مجموع البنود (10×50=500) — إعداد قديم
// كان معلنًا 0 مع بنود 500، وده بقى فرقًا مسمّى يمنع الحكم (تحت).
const known: any = { ...data, stockReceipts: [{ id: 's2', representativeId: 'r1', date: '2026-12-01', totalValue: 500, items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 50 }] }] };
const kb = repBalance(known, 'r1');
assert.strictEqual(kb.balanceKnown, true, 'التكلفة المعروفة ⇒ الرصيد محسوب');
assert.strictEqual(kb.balance, 300, `500 − 200 = 300 — طلع ${kb.balance}`);
// U-29 صريح: معلن 0 وبنود معروفة 500 ⇒ فرق −500 مسمّى والرصيد مش محسوب
const mismatch: any = { ...data, stockReceipts: [{ id: 's3', representativeId: 'r1', date: '2026-12-01', totalValue: 0, items: [{ productId: 'p1', productName: 'صنف', quantity: 10, unitCost: 50 }] }] };
const mmb = repBalance(mismatch, 'r1');
assert.strictEqual(mmb.balanceKnown, false, 'فرق إجمالي/بنود ⇒ الرصيد مش محسوب');
assert.strictEqual(mmb.receiptMismatches.length, 1, 'والفرق مسمّى بمستند واحد');
assert.strictEqual(mmb.receiptMismatches[0].diff, -500, `الفرق معلن−بنود = −500 — طلع ${mmb.receiptMismatches[0].diff}`);

const stmt = readFileSync(new URL('../../src/pages/RepresentativeStatement.tsx', import.meta.url), 'utf8');
assert.ok(/بتكلفة غير معروفة/.test(stmt), 'الكشف بيقول «بتكلفة غير معروفة» بدل 0.00');
assert.ok(/!statement\.balanceKnown/.test(stmt), 'والحكم مربوط بمعرفة الرصيد');
assert.ok(/الرصيد غير محسوب — قيمة غير معروفة/.test(stmt), 'B2+F-09: ولما ميعرفش يحكم بيقول كده صريح على الشاشة');
assert.ok(/الرصيد مش محسوب — قيمة غير معروفة \$\{statement\.periodLabel\}/.test(stmt), 'ونفس الحكم في فوتر الـPDF بفترة الكشف');
assert.ok(!/text-xl font-bold text-orange-600 mt-1">\{formatCurrency\(statement\.totalDebit\)\}/.test(stmt.split('بضاعة مستلمة')[1]?.slice(0, 400) || ''), 'القيمة ما بتتعرضش كرقم لما تكون مجهولة');

const mov = readFileSync(new URL('../../src/lib/movements.ts', import.meta.url), 'utf8');
// B4/U-035: أزواج REV ظاهرة وصافيها صفر، مش مخفية من الملخص
assert.ok(/حركة ملغاة بأزواجها العكسية — ظاهرة وصافيها صفر/.test(mov), 'نص الملخص بيوصف الأزواج العكسية الظاهرة صح');
assert.ok(!/حركة ملغاة — فواتير محذوفة — مش محسوبة/.test(mov), 'ومبقاش بيقول «فواتير محذوفة» بس');

// ── كسر ٢: `invoice.remaining` بيتزامن قبل كل كتابة وتصدير ──────────────
const storage = readFileSync(new URL('../../src/db/storage.ts', import.meta.url), 'utf8');
assert.ok(/function syncInvoiceRemaining/.test(storage), 'فيه مكان واحد بيزامن الحقل');
assert.ok(/syncInvoiceRemaining\(payload\);/.test(storage), 'وبيتنادى قبل كل كتابة');
assert.ok(/syncInvoiceRemaining\(\{ \.\.\.\(data as any\) \}\)/.test(storage), 'وعلى نسخة التصدير كمان');
// المسار اللي كسره المراجع: ٣٠٠ · تحصيل ٥٠ · مرتجع ١٠٠ ⇒ الحقيقة ١٥٠
const exp1 = stripSecretsForExport({
  invoices: [{ id: 'i1', total: 300, paid: 50, remaining: 250 }],
  returns: [{ id: 'r1', invoiceId: 'i1', total: 100 }],
  settings: {}
} as any);
assert.strictEqual(Number((exp1.invoices[0] as any).remaining), 150, 'المرتجع بينقص من المتبقي: 300 − 50 − 100 = 150');
// تعديل الإجمالي لـ٢٠٠ ⇒ الحقيقة ٥٠
const exp2 = stripSecretsForExport({
  invoices: [{ id: 'i2', total: 200, paid: 50, remaining: 250 }],
  returns: [{ id: 'r2', invoiceId: 'i2', total: 100 }],
  settings: {}
} as any);
assert.strictEqual(Number((exp2.invoices[0] as any).remaining), 50, 'تعديل الإجمالي بيتحدّث: 200 − 50 − 100 = 50');
// المرتجع الملغي مش بينقص
const exp3 = stripSecretsForExport({
  invoices: [{ id: 'i3', total: 300, paid: 50, remaining: 0 }],
  returns: [{ id: 'r3', invoiceId: 'i3', total: 100, cancelledAt: '2026-12-10' }],
  settings: {}
} as any);
assert.strictEqual(Number((exp3.invoices[0] as any).remaining), 250, 'المرتجع الملغي مش بينقص من المتبقي');

// ── كسر ٣: تكلفة المرتجع بتتعرض في قايمة المرتجعات ──────────────────────
const custRet = readFileSync(new URL('../../src/pages/CustomerReturns.tsx', import.meta.url), 'utf8');
assert.ok(/تكلفة المرتجع/.test(custRet), 'قايمة مرتجعات العملاء بتعرض تكلفة المرتجع');

// ── R20 (المراجعة التانية): السطر نفسه، اسم المستند، الجزء المعروف، والمساعد ──
// R21b: الجزء المعروف يفضل معروض والسطر شايل علامة المجهول
assert.ok(/debit: val,/.test(stmt), 'الجزء المعروف بيتعرض في السطر (debit: val) مش صفر');
assert.ok(!/debit: unknownQty > 0 \? 0 : val/.test(stmt), 'ومفيش تصفير للسطر لما يكون مختلط');
assert.ok(/\+ غير معروف \(\$\{r\.unknownQty\} وحدة\)/.test(stmt), 'والعلامة «+ غير معروف (N وحدة)» جنب المبلغ');
assert.ok(/unknownRef/.test(stmt), 'والسطر شايل مرجع المستند (تاريخ + رقم الاستلام)');
assert.ok(/\(المعروف\)/.test(stmt), 'الفوتر بيفصل الجزء المعروف: «X (المعروف)»');
assert.ok(/ناقص بضاعة بتكلفة غير معروفة/.test(stmt), 'والفوتر بيقول ناقص كام وحدة');
assert.ok(/unknownReceipts/.test(stmt), 'وبيسمّي المستندات المجهولة');
// الـPDF بياخد نفس الصفوف (المسار واحد): لازم يكون فيه نفس النص
assert.ok(/exportArabicTablePdf/.test(stmt) && /r\.debit\.toFixed\(2\) \+/.test(stmt), 'وعمود المدين في الـPDF بيطبع ٣٠٠ + علامة المجهول');

const ai = readFileSync(new URL('../../src/lib/aiEngine.ts', import.meta.url), 'utf8');
assert.ok(/import \{ repBalance \} from '\.\/repBalance'/.test(ai), 'المساعد بيستخدم دالة الرصيد المشتركة');
assert.ok(/repBal\.balanceKnown/.test(ai), 'والمساعد بيعرف إن الرصيد مش محسوب');
assert.ok(/الرصيد مش محسوب: فيه قيمة غير معروفة \(أول مدة/.test(ai), 'ومايقولش «لا يوجد مستحق للمندوب» على رقم ناقص (F-09: أول مدة ضمن المجهول)');
assert.ok(!/const received = data\.stockReceipts\.filter/.test(ai), 'ومبقاش يحسب بنفسه');

// ── R20b: الاستلام المختلط (٥@٦٠ معروف + ٥ بلا تكلفة، totalValue 300) ──
const mixed: any = {
  representatives: [{ id: 'r1', name: 'مندوب' }],
  stockReceipts: [{ id: 's9', representativeId: 'r1', date: '2026-12-01', totalValue: 300, costUnknownQty: 5,
    items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitCost: 60 }, { productId: 'p2', productName: 'صنف٢', quantity: 5, unitCost: null }] }],
  representativeReturns: [],
  payments: [{ id: 'pay9', representativeId: 'r1', date: '2026-12-02', amount: 200 }]
};
const mb = repBalance(mixed, 'r1');
assert.strictEqual(mb.unknownCostQty, 5, `المختلط: ٥ وحدات مجهولة — طلع ${mb.unknownCostQty}`);
assert.strictEqual(mb.balanceKnown, false, 'المختلط ⇒ الرصيد مش محسوب (مفيش حكم «مديون»)');
assert.strictEqual(mb.receivedValue, 300, `الجزء المعروف مايتخصمش: 300 — طلع ${mb.receivedValue}`);
assert.strictEqual(mb.balance, 100, `والرصيد 300 − 200 = 100 والاتنين متسقين — طلع ${mb.balance}`);
// حتى لو الحقل المخزَّن لوحده موجود والبنود مش موضّحة
const storedOnly: any = { ...mixed, stockReceipts: [{ ...mixed.stockReceipts[0], items: [{ productId: 'p1', productName: 'صنف', quantity: 5, unitCost: 60 }] }] };
assert.strictEqual(repBalance(storedOnly, 'r1').balanceKnown, false, 'الحقل المخزَّن costUnknownQty لوحده بيكفي لوقف الحكم');

// ── return.totalCost: على مرتجع العميل، ومش على مرتجع المندوب ──
const custReturns = readFileSync(new URL('../../src/pages/CustomerReturns.tsx', import.meta.url), 'utf8');
assert.ok(/تكلفة المرتجع/.test(custReturns), 'مرتجع العميل بيعرض تكلفة المرتجع');
assert.ok(/totalCost/.test(custReturns), 'وبيقرا totalCost الحقيقي');
const repReturns = readFileSync(new URL('../../src/pages/RepresentativeReturns.tsx', import.meta.url), 'utf8');
assert.ok(!/totalCost/.test(repReturns), 'ومرتجع المندوب مابيقراش حقل مش بتاعه');

console.log('PASS E239: تكلفة مجهولة ⇒ «الرصيد مش محسوب» ومفيش حكم «المندوب مدين»، ونص الملخص بيذكر المرتجعات الملغاة + remaining متزامن في التصدير + تكلفة المرتجع معروضة + المساعد والـPDF على نفس الحكم + الاستلام المختلط + تكلفة مرتجع العميل');
