/**
 * E1038 (مراجعة خارجية 1.7.56 — قاعدة اليقين أو التأكد): عيوب مقاسة
 * قبل الإصلاح بنفس الأرقام: D1 مرتجع ملغي بكاش مستحق 300 كان يرفض
 * أرشفة المحل كله (الرصيد 300←0)؛ D2 ملف الأرشيف يتحذف على أساسه
 * بلا قراءة راجعة؛ D3 مصروفات الفترة تفضل فربح السنة المؤرشفة يبان
 * خسارة؛ D4 مكرر واحد يرفض الاسترجاع كله؛ D5 snapshot أرصدة ميتة؛
 * D6 فاتورة صفر ما تتأرشفش أبدًا. كل بند سلوكي بأرقام + إغلاق/فتح
 * (JSON roundtrip) + تصدير/استيراد الأرشيف نفسه. قلب أي إصلاح
 * يوقّع الحارس (negative control اتقاس على نسخة قبل الإصلاح).
 */
import assert from 'node:assert';
let n = 0;
const ok = (v: any, l: string) => { n++; assert.ok(v, l); };
const eq = (a: any, b: any, l: string) => { n++; assert.strictEqual(a, b, `${l}: ${a} !== ${b}`); };
const ar: any = await import('../../src/lib/archiveData');
const st: any = await import('../../src/lib/statement');
const integ: any = await import('../../src/lib/dataIntegrity');
const CUT = '2025-12-31';
const base = (over: any = {}) => ({
  customers: [{ id: 'c1', name: 'عميل', openingBalance: 0 }],
  invoices: [
    { id: 'i1', number: 'N1', customerId: 'c1', date: '2022-01-01', total: 1000, items: [] },
    { id: 'i2', number: 'N2', customerId: 'c1', date: '2022-02-01', total: 500, items: [] }],
  collections: [
    { id: 'p1', customerId: 'c1', invoiceId: 'i1', amount: 1000, date: '2022-01-02' },
    { id: 'p2', customerId: 'c1', invoiceId: 'i2', amount: 500, date: '2022-02-02' }],
  returns: [], customerSettlements: [], stockMovements: [], expenses: [], auditLogs: [],
  settings: {}, ...over
});
const roundtrip = (v: any) => JSON.parse(JSON.stringify(v));

// ── D1: مرتجع ملغي بكاش مستحق يمنع فاتورته بس، والباقي يتأرشف ──
const d1 = base({ returns: [{ id: 'r1', customerId: 'c1', invoiceId: 'i1', total: 300,
  date: '2022-03-01', cancelledAt: '2022-03-02', cashRefundOutstanding: 300 }] });
eq(st.customerBalance('c1', d1), 300, 'D1 balance before = cash owed 300');
const p1 = ar.planPaidInvoiceArchive(d1, CUT);
eq(p1.invoiceIds.join(','), 'i2', 'D1 only clean invoice archives');
eq(st.customerBalance('c1', p1.remaining), 300, 'D1 balance after still 300');
eq(p1.remaining.returns.length, 1, 'D1 cancelled return stays');
const d1b = base({ returns: [{ id: 'r1', customerId: 'c1', invoiceId: 'i1', total: 300,
  date: '2022-03-01', cancelledAt: '2022-03-02', cashRefundReviewNeeded: true, refundAmount: 300 }] });
eq(ar.planPaidInvoiceArchive(d1b, CUT).invoiceIds.join(','), 'i2',
  'D1 review-needed cancelled return also blocks its invoice');
// تحكم: مرتجع ملغي بلا كاش ولا مراجعة ما يمنعش
const d1c = base({ returns: [{ id: 'r1', customerId: 'c1', invoiceId: 'i1', total: 300,
  date: '2022-03-01', cancelledAt: '2022-03-02', cashRefundOutstanding: 0 }] });
eq(ar.planPaidInvoiceArchive(d1c, CUT).invoiceIds.length, 2, 'D1 settled cancelled return archives');

// ── D3: مصروفات الفترة — مقفولة تتأرشف وترجع، مفتوحة تفضل بتحذير ──
const exp = [{ id: 'e1', category: 'إيجار', amount: 400, date: '2022-05-01', note: '', createdAt: '2022-05-01' }];
const p3 = ar.planPaidInvoiceArchive(base({ expenses: exp }), CUT);
eq(p3.expensesArchived, true, 'D3 closed period archives expenses');
eq(p3.remaining.expenses.length, 0, 'D3 old expense leaves remaining');
eq(p3.archive.expenses.length, 1, 'D3 expense inside archive file');
eq(p3.archive.totals.expenses, 400, 'D3 archive expense total 400');
const m3 = ar.mergePaidInvoiceArchive(roundtrip(p3.remaining), roundtrip(p3.archive));
eq(m3.counts.expenses, 1, 'D3 expense restored by merge');
eq(m3.data.expenses[0].amount, 400, 'D3 restored expense amount 400');
const m3b = ar.mergePaidInvoiceArchive(m3.data, roundtrip(p3.archive));
eq(m3b.counts.expenses, 0, 'D3 second restore adds no expense');
eq(m3b.data.expenses.length, 1, 'D3 expense not duplicated');
// فترة مفتوحة: فاتورة قديمة غير مسددة باقية ⇒ المصروف يفضل
const open = base({ expenses: exp, invoices: [
  ...base().invoices,
  { id: 'i3', number: 'N3', customerId: 'c1', date: '2022-03-01', total: 700, items: [] }] });
const p3o = ar.planPaidInvoiceArchive(open, CUT);
eq(p3o.invoiceIds.length, 2, 'D3 paid invoices still archive when period open');
eq(p3o.expensesArchived, false, 'D3 open period keeps expenses');
eq(p3o.oldExpensesKept, 1, 'D3 kept old expense counted for warning');
eq(p3o.remaining.expenses.length, 1, 'D3 expense stays in remaining');

// ── D4: المكرر يتخطى ويتحسب، والباقي يندمج ──
const plan = ar.planPaidInvoiceArchive(base(), CUT);
const dupData = { ...plan.remaining, invoices: [
  { id: 'new', number: 'N1', customerId: 'c1', date: '2026-01-01', total: 5, items: [] }] };
const m4 = ar.mergePaidInvoiceArchive(dupData, roundtrip(plan.archive));
eq(m4.counts.invoices, 1, 'D4 non-duplicate invoice merges');
eq(m4.data.invoices.length, 2, 'D4 current + restored, no duplicate number');
eq(m4.rejectedDuplicates, 2, 'D4 duplicate invoice + its collection counted');
eq(m4.skippedCounts.invoices, 1, 'D4 skipped breakdown invoices=1');
eq(m4.skippedCounts.collections, 1, 'D4 skipped breakdown collections=1');
// تحصيل مكرر البصمة بمعرّف مختلف يتخطى لوحده
const dupColl = { ...plan.remaining, collections: [
  { id: 'other', customerId: 'c1', invoiceId: 'i1', amount: 1000, date: '2022-01-02' }] };
const m4b = ar.mergePaidInvoiceArchive(dupColl, roundtrip(plan.archive));
eq(m4b.counts.invoices, 2, 'D4 invoices merge despite duplicate collection');
eq(m4b.counts.collections, 1, 'D4 only non-duplicate collection added');
eq(m4b.rejectedDuplicates, 1, 'D4 duplicate collection counted');
// نفس المعرّف بصورة مختلفة يتخطى بدل رفض الكل
const diffId = { ...plan.remaining, invoices: [
  { id: 'i1', number: 'N1', customerId: 'c1', date: '2022-01-01', total: 999, items: [] }] };
const m4c = ar.mergePaidInvoiceArchive(diffId, roundtrip(plan.archive));
eq(m4c.counts.invoices, 1, 'D4 same-id-different skipped, other merges');
eq(m4c.data.invoices.find((i: any) => i.id === 'i1').total, 999, 'D4 current row untouched');
// تلف بنيوي لسه رفض كامل: بصمة معدّلة
const tampered = roundtrip(plan.archive); tampered.invoices[0].total = 1;
let tamperRejected = false;
try { ar.mergePaidInvoiceArchive(plan.remaining, tampered); } catch { tamperRejected = true; }
ok(tamperRejected, 'D4 tampered archive still rejected whole');

// ── D5: لا snapshot في الجديد، والقديم بيها بيندمج ──
eq('snapshot' in plan.archive, false, 'D5 new archive has no dead snapshot');
const oldFile = roundtrip(plan.archive);
oldFile.snapshot = { customers: [{ id: 'c1', balance: 0 }] };
delete oldFile.expenses; delete oldFile.counts.expenses; delete oldFile.totals.expenses;
oldFile.integrityHash = integ.computeIntegrityHash({ ...oldFile, integrityHash: '' });
eq(ar.mergePaidInvoiceArchive(roundtrip(plan.remaining), oldFile).counts.invoices, 2,
  'D5 old archive with snapshot and no expenses merges');

// ── D6: صفر يتأرشف ويرجع، والقطع شامل بثلاث سنوات كاملة ──
const d6 = base({ invoices: [
  { id: 'z1', number: 'Z1', customerId: 'c1', date: '2022-01-01', total: 0, items: [] },
  { id: 'x1', number: 'X1', customerId: 'c1', date: CUT, total: 100, items: [] }],
  collections: [{ id: 'p9', customerId: 'c1', invoiceId: 'x1', amount: 100, date: CUT }] });
const p6 = ar.planPaidInvoiceArchive(d6, CUT);
eq(p6.invoiceIds.sort().join(','), 'x1,z1', 'D6 zero-total and exactly-3-years both eligible');
const m6 = ar.mergePaidInvoiceArchive(roundtrip(p6.remaining), roundtrip(p6.archive));
eq(m6.counts.invoices, 2, 'D6 zero-total invoice restores');
// صفر عليه تحصيل (زيادة) ما يتأرشفش
const d6b = base({ invoices: [{ id: 'z1', number: 'Z1', customerId: 'c1', date: '2022-01-01', total: 0, items: [] }],
  collections: [{ id: 'p9', customerId: 'c1', invoiceId: 'z1', amount: 50, date: '2022-01-02' }] });
eq(ar.planPaidInvoiceArchive(d6b, CUT).invoiceIds.length, 0, 'D6 zero with overpayment blocked');

// ── تدقيق الأرشفة والاسترجاع (بند 11) + إغلاق/فتح ──
eq(plan.remaining.auditLogs.length, 1, 'audit entry in remaining after archive');
eq(plan.remaining.auditLogs[0].action, 'paid_invoice_archive', 'audit action named');
eq(plan.remaining.auditLogs[0].amount, 1500, 'audit amount = archived sales 1500');
const reopened = roundtrip(plan.remaining);
const sealed = integ.withIntegrity(reopened);
eq(integ.verifyIntegrity(roundtrip(sealed)), 'ok', 'close/reopen integrity ok');
const mAudit = ar.mergePaidInvoiceArchive(reopened, roundtrip(plan.archive));
eq(mAudit.data.auditLogs[0].action, 'paid_invoice_archive_restore', 'restore audit entry');
eq(mAudit.data.auditLogs[0].amount, 1500, 'restore audit amount 1500');
eq(st.customerBalance('c1', mAudit.data), 0, 'balance exact after archive+restore');

// ── D2: تحقق نص الملف + كتابة/قراءة راجعة على نظام ملفات محاكى ──
const text = JSON.stringify(plan.archive);
eq(ar.verifyPaidInvoiceArchiveText(text, plan.archive).ok, true, 'D2 sound archive text verifies');
eq(ar.verifyPaidInvoiceArchiveText(text.slice(0, -40), plan.archive).ok, false,
  'D2 truncated archive text rejected');
const wrongCount = roundtrip(plan.archive); wrongCount.invoices.pop();
wrongCount.integrityHash = integ.computeIntegrityHash({ ...wrongCount, integrityHash: '' });
eq(ar.verifyPaidInvoiceArchiveText(JSON.stringify(wrongCount), plan.archive).ok, false,
  'D2 count mismatch rejected even resealed');
const me: any = await import('../../src/lib/mobileExport');
const shareIoMod: any = await import('../../src/lib/shareIo');
const files = new Map<string, string>();
let shareCalls = 0; let corruptRead = false;
shareIoMod.shareIo.writeFile = async (o: any) => { files.set(o.path, o.data); return { uri: 'file:///' + o.path }; };
shareIoMod.shareIo.appendFile = async (o: any) => { files.set(o.path, (files.get(o.path) || '') + o.data); };
shareIoMod.shareIo.deleteFile = async (o: any) => { files.delete(o.path); };
shareIoMod.shareIo.share = async () => { shareCalls++; };
shareIoMod.shareIo.readFile = async (o: any) => ({
  data: corruptRead ? (files.get(o.path) || '').slice(0, -40) : (files.get(o.path) || '') });
const parts = [text.slice(0, 100), text.slice(100)];
const good = await me.writeArchiveFileVerified(parts, 'archive.json',
  (t: string) => ar.verifyPaidInvoiceArchiveText(t, plan.archive));
eq(good.success, true, 'D2 verified write succeeds');
eq(good.verified, true, 'D2 read-back verified');
eq(shareCalls, 1, 'D2 share opened after verification');
corruptRead = true;
const bad = await me.writeArchiveFileVerified(parts, 'archive.json',
  (t: string) => ar.verifyPaidInvoiceArchiveText(t, plan.archive));
eq(bad.success, false, 'D2 corrupt read-back fails');
eq(bad.verified, false, 'D2 corrupt not verified');
ok(String(bad.message || '').includes('لم يتم حذف أي فاتورة'), 'D2 named no-deletion message');
eq(shareCalls, 1, 'D2 share not opened on verification failure');
eq(files.size, 0, 'D2 corrupt archive file deleted');


// ── E1038b بواقي المراجع العدائي ──
// 1) توأم تحصيلات 500+500: واحد أُعيد إدخاله بمعرّف مختلف ⇒
// يتخطى واحد بس والزايد يندمج والرصيد 0 مش 500
const twinData = base({ invoices: [base().invoices[0]], collections: [
  { id: 'p1', customerId: 'c1', invoiceId: 'i1', amount: 500, date: '2022-01-02' },
  { id: 'p2', customerId: 'c1', invoiceId: 'i1', amount: 500, date: '2022-01-02' }] });
const twinPlan = ar.planPaidInvoiceArchive(twinData, CUT);
const twinCur = { ...roundtrip(twinPlan.remaining), collections: [
  { id: 'px', customerId: 'c1', invoiceId: 'i1', amount: 500, date: '2022-01-02' }] };
const twinMerge = ar.mergePaidInvoiceArchive(twinCur, roundtrip(twinPlan.archive));
eq(twinMerge.counts.collections, 1, 'twin collections: excess one merges');
eq(twinMerge.rejectedDuplicates, 1, 'twin collections: only one skipped');
eq(st.customerBalance('c1', twinMerge.data), 0, 'twin collections balance 0 not 500');
// توأم تسويات بنفس المنطق
const twinSettle = base({ invoices: [base().invoices[0]], collections: [],
  customerSettlements: [
    { id: 's1', customerId: 'c1', invoiceId: 'i1', amount: 500, date: '2022-01-02' },
    { id: 's2', customerId: 'c1', invoiceId: 'i1', amount: 500, date: '2022-01-02' }] });
const tsPlan = ar.planPaidInvoiceArchive(twinSettle, CUT);
const tsMerge = ar.mergePaidInvoiceArchive(
  { ...roundtrip(tsPlan.remaining), customerSettlements: [
    { id: 'sx', customerId: 'c1', invoiceId: 'i1', amount: 500, date: '2022-01-02' }] },
  roundtrip(tsPlan.archive));
eq(tsMerge.counts.customerSettlements, 1, 'twin settlements: excess one merges');
eq(st.customerBalance('c1', tsMerge.data), 0, 'twin settlements balance 0');
// فاتورتان توأم بلا رقم: واحدة موجودة بمعرّف مختلف ⇒ التانية تندمج
const twinInv = base({ invoices: [
  { id: 'i1', customerId: 'c1', date: '2022-01-01', total: 1000, items: [] },
  { id: 'i2', customerId: 'c1', date: '2022-01-01', total: 1000, items: [] }],
  collections: [
    { id: 'p1', customerId: 'c1', invoiceId: 'i1', amount: 1000, date: '2022-01-02' },
    { id: 'p2', customerId: 'c1', invoiceId: 'i2', amount: 1000, date: '2022-01-02' }] });
const tiPlan = ar.planPaidInvoiceArchive(twinInv, CUT);
const tiMerge = ar.mergePaidInvoiceArchive(
  { ...roundtrip(tiPlan.remaining), invoices: [
    { id: 'ix', customerId: 'c1', date: '2022-01-01', total: 1000, items: [] }] },
  roundtrip(tiPlan.archive));
eq(tiMerge.counts.invoices, 1, 'twin no-number invoices: excess one merges');
eq(tiMerge.data.invoices.length, 2, 'twin invoices total 2 not 3');
// استرجاع كامل ثم تانٍ: التوأم ما يتكررش ولا يضيع
const twinFull = ar.mergePaidInvoiceArchive(roundtrip(twinPlan.remaining), roundtrip(twinPlan.archive));
eq(twinFull.counts.collections, 2, 'both twins restore');
const twinAgain = ar.mergePaidInvoiceArchive(twinFull.data, roundtrip(twinPlan.archive));
eq(twinAgain.counts.collections, 0, 'twins not duplicated on second restore');
eq(twinAgain.data.collections.length, 2, 'still exactly 2 twin collections');
// 5) لا سطر تدقيق لاسترجاع بيضيف صفر
eq(twinAgain.data.auditLogs.length, twinFull.data.auditLogs.length,
  'no audit line when second merge adds 0');
// 2) تحقق المصروفات: إجمالي/سالب/غير رقمي = رفض كامل
for (const [label, mut] of [
  ['totals mismatch', (a: any) => { a.totals.expenses = 999; }],
  ['negative', (a: any) => { a.expenses[0].amount = -400; a.totals.expenses = -400; }],
  ['non-numeric', (a: any) => { a.expenses[0].amount = 'abc'; a.totals.expenses = 0; }]
] as any[]) {
  const a = roundtrip(p3.archive); mut(a);
  a.integrityHash = integ.computeIntegrityHash({ ...a, integrityHash: '' });
  let rejected = false;
  try { ar.mergePaidInvoiceArchive(roundtrip(p3.remaining), a); } catch { rejected = true; }
  ok(rejected, 'expense ' + label + ' rejected whole');
}
// 2) customerId ناقص يتملى من الفاتورة ويتحسب
const noCust = roundtrip(plan.archive); delete noCust.collections[0].customerId;
noCust.integrityHash = integ.computeIntegrityHash({ ...noCust, integrityHash: '' });
const filled = ar.mergePaidInvoiceArchive(roundtrip(plan.remaining), noCust);
eq(filled.filledCustomerIds, 1, 'missing customerId filled and counted');
eq(filled.data.collections.find((c: any) => c.id === 'p1').customerId, 'c1',
  'filled from linked invoice customer');
// 4) مصروف بلا تاريخ يتحسب في تحذير اللي فضل
const noDatePlan = ar.planPaidInvoiceArchive(base({ expenses: [
  { id: 'e9', category: 'x', amount: 400, note: '', createdAt: '' }] }), CUT);
eq(noDatePlan.oldExpensesKept, 1, 'no-date expense counted in kept warning');
eq(noDatePlan.remaining.expenses.length, 1, 'no-date expense stays');
// 3) فشل القراءة الراجعة: رسالة مسمّاة وverified=false ولا مشاركة
corruptRead = false;
shareIoMod.shareIo.readFile = async () => { throw new Error('read boom'); };
const readFail = await me.writeArchiveFileVerified(parts, 'archive.json',
  (t: string) => ar.verifyPaidInvoiceArchiveText(t, plan.archive));
eq(readFail.success, false, 'read-back failure fails');
eq(readFail.verified, false, 'read-back failure verified=false');
ok(String(readFail.message || '').includes('لم يتم حذف أي فاتورة'),
  'read-back failure named no-deletion message');
eq(shareCalls, 1, 'share not opened on read-back failure');
eq(files.size, 0, 'unreadable archive file deleted both locations');

console.log(`e1038-archive-review-1756: ${n} checks PASS`);
process.exit(0);
