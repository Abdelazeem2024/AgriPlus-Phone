/** E241 (R21): الحقول المخزَّنة معلَنة ومفحوصة في الاستيراد · `remaining` مصدر واحد على التحصيلات مش على حقل `paid` · الـPDF بتحذير. */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { validateImportData } from '../../src/db/importValidation';
import { stripSecretsForExport } from '../../src/db/storage';
import { setupDom } from './lib/harness';

const read = (p: string) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');

// ── ١) الحقول اللي كانت بتتكتب `as any` بقت معلَنة ──
const types = read('src/types/index.ts');
for (const f of ['costUnknownQty?: number', 'overpaidGap?: number', 'overpaidNote?: string']) {
  assert.ok(types.includes(f), `الحقل ${f} معلَن في الأنواع (مش as any)`);
}
// ── ٢) وفحص الاستيراد بيفحصهم كأرقام ──
const iv = read('src/db/importValidation.ts');
assert.ok(/'paidAmount', 'costUnknownQty', 'overpaidGap'/.test(iv), 'costUnknownQty وoverpaidGap في فحص مبالغ الاستلام');
assert.ok(/'totalValue', 'totalCost'/.test(iv), 'وتكلفة مرتجع المندوب مفحوصة كمان');
// مبلغ نصّي في الحقل المخزَّن بيترفض (مش بيعدّي بصامت)
const bad: any = {
  customers: [], products: [], invoices: [], returns: [], collections: [], payments: [],
  stockReceipts: [{ id: 's1', representativeId: 'r1', representativeName: 'م', date: '2026-12-01',
    items: [{ productId: 'p1', productName: 'صنف', quantity: 1, unitCost: 10 }],
    totalValue: 10, paidAmount: 0, costUnknownQty: 'خمسة' }],
  representativeReturns: [], stockMovements: [], inventoryLayers: [], auditLogs: [], openingStockDocs: []
};
const problems: any[] = validateImportData(bad) as any;
assert.ok(problems.some((p: any) => String(p?.path || '').includes('costUnknownQty')),
  'قيمة غير رقمية في costUnknownQty بتترفض في الاستيراد — المشاكل: ' + JSON.stringify(problems.slice(0, 3)));

// ── ٣) `remaining` مصدر واحد: من التحصيلات، مش من حقل `paid` الممسوح ──
const exp = stripSecretsForExport({
  invoices: [{ id: 'i1', total: 500, paid: 0 }],
  collections: [{ id: 'c1', invoiceId: 'i1', amount: 300 }],
  returns: [{ id: 'r1', invoiceId: 'i1', total: 100 }],
  settings: {}
} as any);
assert.strictEqual(Number((exp.invoices[0] as any).remaining), 100,
  'المتبقي = 500 − تحصيل 300 − مرتجع 100 = 100 (مش 400 من الحقل الممسوح)');
const storage = read('src/db/storage.ts');
assert.ok(/buildInvoicePaymentIndex\(\(data as any\)\.collections, \(data as any\)\.returns, \(data as any\)\.customerSettlements\)/.test(storage) && /invoiceRemainingFromIndex\(inv as any, index\)/.test(storage), 'Band B: التزامن بياخد المدفوع من التحصيلات عبر فهرس واحد (خطي مش تربيعي)');
assert.ok(!/const paid = Number\(inv\.paid\) \|\| 0;/.test(storage), 'ومبقاش بياخده من الحقل');
// R31: الترحيل بقى جوّه `normalizeLegacyDates` (تطبيع تواريخ السلاش) — نفس النية:
// المزامنة بتحصل عند التحميل، والصف القديم مايفضلش شايل رقم قديم.
assert.ok(/syncInvoiceRemaining\(migrateLegacyReceiptPayments\(migrateLegacyPaidField\(normalizeLegacyDates\(migrateCancelledReturnNotes\(merged\)\)\)\)\)/.test(storage),
  'وبيتزامن عند التحميل كمان (ملف قديم مايفضلش برقم قديم)');
const ai2 = readFileSync(new URL('../../src/lib/aiEngine.ts', import.meta.url), 'utf8');
assert.ok(!/unknownNote/.test(ai2), 'والمساعد مابيكررش نفس الشرط مرتين في الرد');

// ── ٤) الـPDF: تحذير + عمود رصيد مش واثق ──
const stmt = read('src/pages/RepresentativeStatement.tsx');
assert.ok(/footerNote: statement\.balanceKnown/.test(stmt), 'الـPDF بياخد تحذير «الرصيد مش محسوب»');
assert.ok(/مش محسوب' : Number\(r\.balance\)\.toFixed\(2\)/.test(stmt), 'وعمود الرصيد ما بيطبعش رقم واثق لسطر ناقص');
const pdf = read('src/lib/pdf.ts');
assert.ok(/footerNote\?: string;/.test(pdf) && /footerNote: opts\.footerNote/.test(pdf), 'وخيار التحذير بيوصل لبناء الصفحة');
// ── R23: المسار السريع `loadData` بيزامن قبل أي حفظة ──
// R31: نفس المزامنة، بس بعد تطبيع تواريخ السلاش كمان (الترتيب: تطبيع ← ترحيل ← مزامنة)
assert.ok(/memoryCache = normalizeData\(parsed/.test(storage)  // M-037: الخام يروح للتطبيع/الحجر بلا تحويل مسبق
  && /syncInvoiceRemaining\(migrateLegacyReceiptPayments\(migrateLegacyPaidField\(normalizeLegacyDates\(migrateCancelledReturnNotes\(merged\)\)\)\)/.test(storage),
  'loadData بيزامن المتبقي بعد الترحيل مباشرة (الذاكرة = التصدير)');
// محاكاة ملف r19/r20: فاتورة ١٠٠٠ · paid ٣٠٠ · مرتجع ٢٠٠ · remaining قديم ٩٩٩
const legacy = { invoices: [{ id: 'i9', total: 1000, paid: 300, remaining: 999 }], collections: [], returns: [{ id: 'r9', invoiceId: 'i9', total: 200 }], settings: {} } as any;
const legacyOut = stripSecretsForExport(legacy);
assert.strictEqual(Number((legacyOut.invoices[0] as any).remaining), 500, 'الملف القديم ⇒ ١٠٠٠ − ٣٠٠ − ٢٠٠ = ٥٠٠ مش ٧٠٠ ولا ٩٩٩');

// ── R23 (قياس حقيقي): ملف قديم في التخزين ⇒ loadData نفسه يزامن قبل أي حفظة ──
setupDom({ storage: { 'agri-plus-data': JSON.stringify(legacy) } });
const { loadData } = await import('../../src/db/storage');
const loaded: any = loadData();
assert.strictEqual(Number(loaded.invoices[0].remaining), 500,
  `بعد التحميل مباشرة المتبقي = 500 (مش 700 ولا 999) — طلع ${loaded.invoices[0].remaining}`);
assert.strictEqual(Number(JSON.parse(stripSecretsForExport(loaded) && JSON.stringify(stripSecretsForExport(loaded))).invoices[0].remaining), 500,
  'والذاكرة = التصدير (مصدر واحد)');

// ── R25: `invoiceRemaining` بقت تخصم المرتجعات (مش دالة ميتة بتحسب غلط) ──
const { invoiceRemaining } = await import('../../src/lib/invoicePayments');
const r25 = invoiceRemaining(
  { id: 'i1', total: 1000, paid: 0 } as any,
  [{ id: 'c1', invoiceId: 'i1', amount: 300 }] as any,
  [{ id: 'r1', invoiceId: 'i1', total: 200 }, { id: 'r2', invoiceId: 'i1', total: 999, cancelledAt: '2026-12-10' }] as any
);
assert.strictEqual(r25, 500, `١٠٠٠ − ٣٠٠ − ٢٠٠ (والملغي مش بيتحسب) = ٥٠٠ — طلع ${r25}`);
assert.strictEqual(invoiceRemaining({ id: 'i1', total: 1000 } as any, [] as any, [] as any), 1000, 'وبدون مرتجعات زي الأول');
assert.ok(/invoiceRemainingFromIndex\(inv as any, index\)/.test(storage),
  'Band B: والتزامن بيستخدم فهرس المدفوع الواحد (مصدر واحد)');

// ── R25b: الرصيد الدائن (سالب) له لون وتسمية مختلفة عن الصفر ──
const reps = readFileSync(new URL('../../src/pages/Representatives.tsx', import.meta.url), 'utf8');
// R40 (B-05): التلوين والتسمية انتقلوا من JSX لدالة واحدة `repBalanceCell` في
// `src/lib/repBalance.ts` — القايمة كانت بتطبع «٠٫٠٠» لما الرصيد غير معروف،
// والدالة دي بقت بتقرر الرقم والوسم واللون مع بعض. الشرط نفسه ما اتغيّرش:
// سالب ⇒ أزرق + «المندوب مدين للمحل». اتغيّر مكانه بس، فالحارس بيتتبعه.
assert.ok(/cell\.tone === 'credit' \? 'text-blue-600'/.test(reps), 'الرصيد السالب ليه لون مختلف في قايمة المندوبين');
const repLib = readFileSync(new URL('../../src/lib/repBalance.ts', import.meta.url), 'utf8');
assert.ok(/tone: RepBalanceCell\['tone'\] = bal\.balance > 0 \? 'debit' : bal\.balance < 0 \? 'credit' : 'zero'/.test(repLib),
  'والاتجاه بيتحسب في repBalanceCell (سالب = credit)');
assert.ok(/المندوب مدين للمحل/.test(repLib), 'ومعه تسمية «المندوب مدين للمحل» — نفس اتجاه الكشف مش عكسه');
assert.ok(!/له عند المورد/.test(reps), 'ومفيش تسمية بتقول العكس (له عند المورد)');
const stmt2 = readFileSync(new URL('../../src/pages/RepresentativeStatement.tsx', import.meta.url), 'utf8');
// R38: الاتجاه كان مقلوب — السالب (دفع أكتر مما استلم) = المستحق للمندوب على المحل
assert.ok(/المستحق للمندوب على المحل/.test(stmt2), 'والكشف بيسمّي الحالة السالبة «المستحق للمندوب على المحل»');

console.log('PASS E241: الحقول معلَنة ومفحوصة، والمتبقي من التحصيلات (100 مش 400)، والـPDF بيحذّر + التحميل بيزامن');
