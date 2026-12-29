/**
 * Band D (U-10,U-11,U-16,U-17,U-18,U-21,U-25,U-26,U-34,U-35,U-38,U-41)
 * سلوك حقيقي على المكتبات + أسلاك الشاشات. بلا علامات صح في الشيت.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setupDom } from './lib/harness';

process.env.NODE_ENV = 'test';
setupDom({});
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

// ── U-10/U-11: مسودة مشفّرة دائمة بنفس requestId ──────────────────
const draftLib: any = await import('../../src/lib/invoiceDraft');
const items6 = Array.from({ length: 6 }, (_, i) => ({
  productId: 'p' + i, productName: 'صنف ' + i, quantity: i + 1,
  unitPrice: 100 + i, total: (i + 1) * (100 + i), costPrice: 55
}));
const draft = {
  v: 1, requestId: 'req-band-d-1', savedAt: '', customerId: 'c1',
  customerName: 'عميل', customerSearch: 'عميل', date: '2026-12-29',
  discount: 10, paidNow: 200, paidDate: '2026-12-29', notes: 'ملاحظة',
  items: items6, productSearch: '', selectedProductId: '', qty: 1, unitPrice: 0
};
assert.strictEqual(await draftLib.saveInvoiceDraft(draft), true, 'U-10: حفظ مسودة');
const storedRaw = localStorage.getItem(draftLib.INVOICE_DRAFT_KEY) || '';
assert.ok(storedRaw && !storedRaw.includes('عميل') && !storedRaw.includes('req-band-d-1'),
  'U-10: المخزّن مشفّر مش صريح');
const restored = await draftLib.loadInvoiceDraft();
assert.strictEqual(restored.requestId, 'req-band-d-1', 'U-10: نفس requestId');
assert.strictEqual(restored.items.length, 6, 'U-10: ٦ سطور رجعت كاملة');
assert.strictEqual(restored.items[5].total, 6 * 105, 'U-10: إجمالي السطر معاد حسابه');
assert.ok(!('costPrice' in restored.items[0]), 'U-10: لا تكلفة في المسودة');
assert.strictEqual(draftLib.hasUnsavedInvoiceLines(restored), true, 'U-11: سطور = تأكيد');
assert.strictEqual(draftLib.hasUnsavedInvoiceLines({ items: [] }), false, 'U-11: فارغ = خروج مباشر');
assert.strictEqual(draftLib.hasUnsavedInvoiceLines(null), false, 'U-11: لا مسودة = خروج مباشر');
draftLib.clearInvoiceDraft();
assert.strictEqual(await draftLib.loadInvoiceDraft(), null, 'U-10: مسح صريح يمسح');
// مسودة فاضية ما تتخزنش
await draftLib.saveInvoiceDraft({ ...draft, items: [], customerId: '', paidNow: 0, discount: 0, notes: '' });
assert.strictEqual(localStorage.getItem(draftLib.INVOICE_DRAFT_KEY), null, 'U-10: فارغ لا يُخزّن');
// تالف/صريح ما يتقراش
localStorage.setItem(draftLib.INVOICE_DRAFT_KEY, JSON.stringify(draft));
assert.strictEqual(await draftLib.loadInvoiceDraft(), null, 'U-10: صريح مرفوض');
localStorage.removeItem(draftLib.INVOICE_DRAFT_KEY);

const newInv = read('src/pages/NewInvoice.tsx');
assert.ok(newInv.includes('loadInvoiceDraft') && newInv.includes('saveInvoiceDraft')
  && newInv.includes('invoice-draft-banner'), 'U-10: أسلاك المسودة والبانر');
assert.ok(newInv.includes('clearInvoiceDraft();\n      // استعادة التركيز'),
  'U-10: مسح عند الحفظ الناجح');
assert.ok(newInv.includes('installAndroidBackHandler') && newInv.includes('hasUnsavedInvoiceLines'),
  'U-11: مستمع رجوع أندرويد + تأكيد سطور بس');
assert.ok(read('android/app/src/main/java/com/agriplus/app/MainActivity.java').includes('__agriAndroidBack'),
  'U-11: MainActivity يعدّي على المعالج');
const backLib: any = await import('../../src/lib/androidBack');
let backCalls = 0;
const uninstall = backLib.installAndroidBackHandler(() => { backCalls++; return true; });
assert.strictEqual((globalThis as any).__agriAndroidBack(), true, 'U-11: معالج يتولّى');
uninstall();
assert.strictEqual((globalThis as any).__agriAndroidBack, undefined, 'U-11: فك المعالج نظيف');
assert.strictEqual(backCalls, 1);

// ── U-10/U-25: قفل طبقة تغطية + سكون ──────────────────────────────
const gate = read('src/components/BiometricGate.tsx');
assert.ok(gate.includes('everUnlocked') && gate.includes('<LockedChildren>')
  && gate.includes('{children}') && gate.includes('{lockScreen}'),
  'U-10/U-25: طبقة فوق شجرة حية لا فكّ');
for (const ev of ['pointerdown', 'wheel', 'scroll', 'touchmove', 'input', 'keydown']) {
  assert.ok(gate.includes(`'${ev}'`), `U-25: إدخال حقيقي يصفّر: ${ev}`);
}
assert.ok(gate.includes('idle-lock-warning') && gate.includes('IDLE_WARN_MS'),
  'U-25: تحذير قبل القفل');

// ── U-16: تحذير ساعة ثم قفل عدا تفعيل/تصدير/استرجاع ───────────────
const lic: any = await import('../../src/lib/licenseExpiry');
const expiry = Date.parse('2027-01-01T12:00:00Z');
assert.strictEqual(lic.licensePhase(expiry, expiry - 61 * 60000), 'open', 'U-16: قبل ساعة مفتوح');
assert.strictEqual(lic.licensePhase(expiry, expiry - 60 * 60000), 'warn', 'U-16: قبل ساعة تحذير');
assert.strictEqual(lic.licensePhase(expiry, expiry - 1000), 'warn', 'U-16: لسه تحذير');
assert.strictEqual(lic.licensePhase(expiry, expiry), 'expired', 'U-16: في الموعد قفل بلا تأجيل');
assert.strictEqual(lic.licenseExpiryMs({ license: { activated: true, type: 'permanent' } }), null,
  'U-16: دائم بلا موعد');
assert.strictEqual(
  lic.licenseExpiryMs({ license: { activated: false }, trialStart: '2026-12-01T00:00:00Z', trialPeriodDays: 30 }),
  Date.parse('2026-12-31T00:00:00Z'), 'U-16: موعد التجربة');
const app = read('src/App.tsx');
assert.ok(app.includes('license-expiry-warning') && app.includes('license-locked-overlay')
  && app.includes('<LockedChildren>'), 'U-16: تحذير + طبقة قفل لا فكّ');
const settings = read('src/pages/Settings.tsx');
assert.ok(settings.includes('licenseExpired') && settings.includes('settings-license-restricted'),
  'U-16: إعدادات مقيدة بعد الانتهاء');
assert.ok(settings.includes('نسخة احتياطية') && settings.includes('الترخيص')
  && settings.includes('restore-safety-backup'), 'U-16: تفعيل/تصدير/استرجاع متاحين');

// ── U-17: بحث عام للسجل ───────────────────────────────────────────
const target: any = await import('../../src/lib/globalSearchTarget');
assert.strictEqual(target.globalSearchTarget('customer', 'c 1'), '/customers/c%201/statement');
assert.strictEqual(target.globalSearchTarget('representative', 'r1'), '/representatives/r1/statement');
assert.strictEqual(target.globalSearchTarget('product', 'p1'), '/products?focus=p1');
assert.strictEqual(target.globalSearchTarget('invoice', 'i1'), '/invoices?focus=i1');
assert.ok(read('src/components/GlobalSearch.tsx').includes('globalSearchTarget'),
  'U-17: البحث العام موصّل');
assert.ok(read('src/pages/Products.tsx').includes('useFocusRecord')
  && read('src/pages/Invoices.tsx').includes('useFocusRecord'),
  'U-17: تركيز/تظليل صنف وفاتورة');

// ── U-18: صورة فوق نص + لمس كاملة ─────────────────────────────────
const bell = read('src/components/NotificationBell.tsx');
assert.ok(bell.indexOf('announcement-detail-image') < bell.indexOf('selected.title}</h2>'),
  'U-18: صورة التفاصيل فوق العنوان/النص');
assert.ok(bell.includes('announcement-list-image') && bell.includes('announcement-full-image')
  && bell.includes('setFullImage'), 'U-18: لمس يفتح كاملة في الموضعين');

// ── U-21: شاشة تحديث بنص المالك بس ────────────────────────────────
assert.ok(settings.includes('البحث عن تحديثات') && settings.includes('جاري البحث')
  && settings.includes('أنت على أحدث نسخة من البرنامج')
  && settings.includes('يوجد تحديث، هل تريد التحديث الآن؟')
  && settings.includes('>موافق') || settings.includes('موافق\n'), 'U-21: نصوص المالك');
assert.ok(settings.includes('لاحقًا'), 'U-21: لاحقًا');
assert.ok(!settings.includes('auto-update-check-toggle'), 'U-21: لا مفتاح تلقائي');
assert.ok(!settings.includes('بينزّل التحديث'), 'U-21: لا نسبة تنزيل');
assert.ok(!app.includes('pendingUpdateStuck'), 'U-21: لا بانر فوق الشاشات');
assert.ok(read('src/lib/appUpdate.ts').includes('autoUpdateCheckEnabled'),
  'U-21: حماية صامتة باقية في المكتبة');

// ── U-26: إقلاع مرة واحدة ─────────────────────────────────────────
const storage: any = await import('../../src/db/storage');
const a = { revision: 7, writeToken: 'tok-1', customers: [{ id: 'c1' }] };
const b = { revision: 7, writeToken: 'tok-1', customers: [{ id: 'different' }] };
assert.strictEqual(storage.sameContentIgnoringSecrets(a, b), true,
  'U-26: نفس revision/token = نفس كتابة بلا مقارنة كاملة');
assert.strictEqual(storage.sameContentIgnoringSecrets(a, { ...b, writeToken: 'tok-2' }), false,
  'U-26: توكن مختلف بمحتوى مختلف يبان');
const mirrorRaw = JSON.stringify({
  revision: 7, writeToken: 'tok-1', schemaVersion: 2,
  license: { activated: true, expiresAt: '2027-01-01' }
});
const winner = {
  revision: 7, writeToken: 'tok-1', schemaVersion: 2,
  license: { activated: true, expiresAt: '2027-01-01', licenseCode: 'secret' }
};
assert.strictEqual(storage.startupMirrorCurrent(mirrorRaw, winner), true,
  'U-26: مرآة حالية ما تتعادش كتابتها');
assert.strictEqual(storage.startupMirrorCurrent(mirrorRaw,
  { ...winner, license: { activated: false } }), false,
  'U-26: حالة ترخيص مختلفة تعيد الكتابة');
const storageSrc = read('src/db/storage.ts');
assert.ok(!storageSrc.includes('noteIntegrityIfTampered(JSON.parse(raw))'),
  'U-26: لا تحليل متكرر لحمولة الهاتف');
assert.ok(storageSrc.includes('parsedRaw') && storageSrc.includes('computeIntegrityHash(memoryCache)'),
  'U-26: تحليل/بصمة مرة للفائز');

// ── U-34/U-35/U-38: تقارير ────────────────────────────────────────
const reports = read('src/pages/Reports.tsx');
assert.ok(reports.includes('stock-pdf-export') && reports.includes('exportStockPdf')
  && reports.includes('stockHeaders'), 'U-34: PDF مخزون بنفس الأعمدة');
assert.ok((reports.match(/guardProfitExport\(\)/g) || []).length >= 3,
  'U-34: بوابة تكلفة على Excel وPDF');
const period: any = await import('../../src/lib/reportPeriod');
assert.strictEqual(period.periodInverted('2026-12-10', '2026-12-01'), true, 'U-35: مقلوبة');
assert.strictEqual(period.periodInverted('2026-12-01', '2026-12-10'), false, 'U-35: سليمة');
assert.strictEqual(period.balanceAsOfLabel('2026-12-01', (d: string) => d),
  'الرصيد حتى 2026-12-01', 'U-35: رصيد حتى تاريخ');
assert.strictEqual(period.balanceAsOfLabel('', (d: string) => d), 'الرصيد الحالي', 'U-35: بلا نهاية حالي');
const custStmt = read('src/pages/CustomerStatement.tsx');
assert.ok(custStmt.includes('disabled={exporting || invertedPeriod}')
  && custStmt.includes('balanceAsOfLabel'), 'U-35: كشف عميل مقلوب معطّل ومسمّى');
const repStmt = read('src/pages/RepresentativeStatement.tsx');
assert.ok(repStmt.includes('disabled={exporting || invertedPeriod}')
  && repStmt.includes('rep-statement-inverted'), 'U-35: كشف مندوب مقلوب معطّل');
assert.ok(!custStmt.includes('(إجمالي) — ${printSubtitle}')
  && !repStmt.includes('وقت الطباعة'), 'U-38: عنوان قصير بلا تكرار');
assert.strictEqual(period.shortReportTitle('كشف حساب', 'أحمد'), 'كشف حساب — أحمد', 'U-38: عنوان قصير');

// ── U-41: فاتورة بيع بلا تكلفة/ربح ────────────────────────────────
const docLib: any = await import('../../src/lib/invoiceDocument');
const doc = docLib.buildSaleInvoiceDocument({
  number: 'INV-9', customerName: 'أحمد', date: '2026-12-29',
  items: [
    { productName: 'مبيد', quantity: 5, unitPrice: 300, total: 1500, costPrice: 100, profit: 1000 },
    { productName: 'سماد', quantity: 2, unitPrice: 50, total: 100, unitCost: 20 }
  ],
  subtotal: 1600, discount: 100, total: 1500, notes: ''
}, { formatMoney: (n: number) => n.toFixed(2), formatDate: (d: string) => d, remaining: 500 });
const docText = JSON.stringify(doc);
assert.ok(!docText.includes('100.00') || doc.rows[1][3] === '100.00', 'U-41: أرقام بيع بس');
assert.ok(!/تكلفة|ربح|cost|profit/i.test(docText), 'U-41: لا تكلفة ولا ربح في المستند');
assert.deepStrictEqual(doc.headers, ['الصنف', 'العدد', 'سعر البيع', 'الإجمالي'], 'U-41: أعمدة بيع');
assert.ok(doc.rows.some((r: any[]) => r[0] === 'الصافي' && r[3] === '1500.00'), 'U-41: صافي صح');
assert.ok(doc.rows.some((r: any[]) => r[0] === 'المتبقي' && r[3] === '500.00'), 'U-41: متبقي');
assert.ok(read('src/pages/Invoices.tsx').includes('invoice-print-')
  && read('src/pages/Invoices.tsx').includes('buildSaleInvoiceDocument'),
  'U-41: زر طباعة/مشاركة في قائمة الفواتير');

console.log('e1005 band-d: all assertions passed');
