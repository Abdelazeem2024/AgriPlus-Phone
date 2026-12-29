/**
 * E996 (Band B4): واجهة/تقارير — M-063..M-068, M-074..M-089.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setupDom, makeData } from './lib/harness';

process.env.NODE_ENV = 'test';
setupDom({});
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');
const pagesSrc = fs.readdirSync(path.join(root, 'src/pages'))
  .filter(f => f.endsWith('.tsx'))
  .map(f => read('src/pages/' + f)).join('\n');
const noComments = pagesSrc.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');

// ── M-064: بحث مطبّع ────────────────────────────────────────────────
const { matchesSearch, normalizeSearchText } = await import('../../src/lib/searchNormalize');
assert.ok(matchesSearch('احمد', 'أحمد محمود'), 'M-064: احمد يلاقي أحمد');
assert.ok(matchesSearch('مدرسه', 'مدرسة النور'), 'M-064: ة/ه');
assert.ok(matchesSearch('علي', 'على حسن'), 'M-064: ى/ي');
assert.ok(matchesSearch('عبدالله', 'عبد الله'), 'M-064: مسافات عبد الله');
assert.ok(matchesSearch('٠١٠٠', '0100 123 4567'), 'M-064: هاتف بأرقام عربية');
assert.ok(matchesSearch('١٢٣', 'INV-2026-123'), 'M-064: رقم فاتورة بأرقام عربية');
assert.ok(!matchesSearch('احمد', 'محمود'), 'M-064: لا مطابقة كاذبة');
assert.strictEqual(normalizeSearchText('أَحْمَد'), 'احمد', 'M-064: تشكيل يتشال');
assert.ok(!/\.includes\((search|productSearch|customerSearch)\)/.test(noComments),
  'M-064: مفيش بحث حرفي في الشاشات');
assert.ok(read('src/components/SearchSelect.tsx').includes('matchesSearch'), 'M-064: المنتقي مطبّع');
assert.ok(read('src/components/GlobalSearch.tsx').includes('matchesSearch'), 'M-064: البحث العام مطبّع');

// ── M-065: خطأ عربي + تاريخ فاسد موسوم ─────────────────────────────
const utils: any = await import('../../src/lib/utils');
assert.strictEqual(utils.formatDate('مش تاريخ'), 'تاريخ غير صالح', 'M-065: تاريخ فاسد ما يرميش');
assert.strictEqual(utils.formatDateTime(''), 'تاريخ غير صالح', 'M-065: وقت فاسد ما يرميش');
const appSrc = read('src/App.tsx');
assert.ok(!appSrc.includes('{this.state.error}'), 'M-065: نص الخطأ الإنجليزي مش على الشاشة');
assert.ok(appSrc.includes('بياناتك محفوظة'), 'M-065: رسالة عربية قصيرة');
assert.ok(appSrc.includes('logError'), 'M-065: التفاصيل في سجل الأخطاء');

// ── M-067: أهداف لمس ───────────────────────────────────────────────
assert.ok(!/className="[^"]*\bp-1\.5\b/.test(noComments), 'M-067: مفيش زر أيقونة ٢٨px');
assert.ok((noComments.match(/min-w-\[44px\] min-h-\[44px\]/g) || []).length >= 15,
  'M-067: أهداف لمس ٤٤px');
assert.ok((noComments.match(/ms-2 min-w-\[44px\]/g) || []).length >= 7,
  'M-067: الحذف منفصل عن التعديل');

// ── M-068: versionCode يطابق المعادلة ──────────────────────────────
const pkg = JSON.parse(read('package.json'));
const [maj, min, pat] = String(pkg.version).split('.').map(Number);
assert.strictEqual(pkg.build.android.versionCode, maj * 1000000 + min * 10000 + pat * 10,
  'M-068: package.json versionCode = معادلة build.gradle');
assert.strictEqual(pkg.build.android.versionName, pkg.version, 'M-068: versionName = version');

// ── M-063/M-066/M-074/M-075/M-076: PDF ─────────────────────────────
const pdf: any = await import('../../src/lib/pdf');
assert.ok(pdf.isMoneyCell('١٬٥٠٠٫٠٠ ج.م'), 'M-063: خلية فلوس تتعرف');
const widths = pdf.allocateColumnWidths([30, 90, 25, 25], [24, 13, 22, 22], 186);
assert.ok(widths[2] >= 22 && widths[3] >= 22, 'M-063: أعمدة الفلوس فوق حدها المحمي: ' + widths);
assert.ok(Math.abs(widths.reduce((a: number, b: number) => a + b, 0) - 186) < 0.01, 'M-063: مجموع العروض = المتاح');
const pdfSrc = read('src/lib/pdf.ts');
assert.ok(pdfSrc.includes('drawPageHeader(false)'), 'M-066: ترويسة في الصفحات التالية');
assert.ok(pdfSrc.includes('لا توجد بيانات') && pdfSrc.includes('drawCenteredRtlText(doc, \'لا توجد بيانات\''),
  'M-074: فارغ ممتد ومتوسط');
assert.ok(pdfSrc.includes("formatDate(new Date())"), 'M-075: تذييل بتاريخ عربي');
assert.ok(!pdfSrc.includes('Agri Plus — ${localDateString()}'), 'M-075: مفيش تذييل إنجليزي ISO');
assert.ok(fs.existsSync(path.join(root, 'src/assets/fonts/NotoNaskhArabic-Bold.ttf')), 'M-076: ملف خط عريض موجود');
assert.ok(pdfSrc.includes('NotoNaskhArabic-Bold.ttf'), 'M-076: العريض بيتسجل في PDF');

pdf.pdfFontIo.loadBase64 = async () =>
  fs.readFileSync(path.join(root, 'src/assets/fonts/NotoNaskhArabic-Regular.ttf')).toString('base64');
pdf.pdfFontIo.loadBoldBase64 = async () =>
  fs.readFileSync(path.join(root, 'src/assets/fonts/NotoNaskhArabic-Bold.ttf')).toString('base64');
const longDetail = 'صنف مبيد حشري عبوة كبيرة تفاصيل طويلة جدًا بتتكرر في كل سطر من الكشف التفصيلي للمحل';
const detailed = await pdf.buildArabicPdfBase64({
  title: 'كشف حساب تفصيلي — أحمد — الفترة: كل الفترات',
  companyName: 'محل النور', companyPhone: '01001234567',
  subtitle: 'الفترة: كل الفترات | هاتف العميل: 01001234567',
  headers: ['التاريخ', 'البيان', 'التفاصيل / الأصناف', 'مدين', 'دائن', 'الرصيد'],
  rows: Array.from({ length: 40 }, (_, i) => [
    '١٨ ديسمبر ٢٠٢٦', 'فاتورة بيع', longDetail,
    utils.formatCurrency(1500 + i), '', utils.formatCurrency(1500 + i) + ' مدين'])
});
assert.ok(detailed.pages >= 2, 'M-063/M-066: كشف تفصيلي طويل صفحات متعددة: ' + detailed.pages);
const pdfText = Buffer.from(detailed.base64, 'base64').toString('latin1');
assert.ok(pdfText.includes('NotoNaskhArabic'), 'M-076: الخط العربي مضمّن');
const empty = await pdf.buildArabicPdfBase64({
  title: 'تقرير المبيعات', companyName: 'محل النور',
  headers: ['العميل', 'الصافي'], rows: []
});
assert.strictEqual(empty.pages, 1, 'M-074: تقرير فاضي صفحة واحدة');

// ── M-077: شعار ────────────────────────────────────────────────────
const logo: any = await import('../../src/lib/logoImage');
assert.ok(logo.isSupportedLogoMime('image/webp'), 'M-077: webp مدعوم ويتحول');
assert.ok(!logo.isSupportedLogoMime('image/bmp'), 'M-077: bmp مش مدعوم');
assert.ok(read('src/pages/Settings.tsx').includes('convertLogoToPng'), 'M-077: تحويل عند الرفع');
assert.ok(read('src/pages/Settings.tsx').includes('LOGO_FORMAT_MESSAGE'), 'M-077: رسالة صيغة صريحة');

// ── M-078: Excel ───────────────────────────────────────────────────
const XLSX: any = await import('../../src/vendor/xlsx.mjs');
const { buildExcelWorkbook } = await import('../../src/lib/excelExport');
const wb = buildExcelWorkbook(XLSX, [
  ['العميل', 'المبلغ', 'الكمية'],
  ['أحمد', 1500.5, 3],
  ['محمود', 250, 2.5]
], 'المبيعات', { moneyCols: [1], qtyCols: [2] });
const b64 = XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
const back = XLSX.read(b64, { type: 'base64', cellStyles: true });
const ws = back.Sheets[back.SheetNames[0]];
assert.strictEqual(ws['B2'].v, 1500.5, 'M-078: القيمة رقم مش نص');
assert.strictEqual(ws['B2'].z, '#,##0.00', 'M-078: تنسيق فلوس رقمي');
assert.ok(ws['!cols']?.length >= 3, 'M-078: عروض أعمدة');
assert.strictEqual(back.Workbook?.Views?.[0]?.RTL, true, 'M-078: اتجاه RTL أول عمود يمين');

// ── M-079: أسماء عربية ─────────────────────────────────────────────
assert.ok(!/`(sales|stock|movements|expenses)-/.test(noComments), 'M-079: مفيش أسماء تصدير إنجليزية');
assert.ok(noComments.includes('تقرير-المبيعات-') && noComments.includes('تقرير-المصروفات-'),
  'M-079: أسماء عربية');

// ── M-080/M-081/M-082/M-083 ────────────────────────────────────────
const reports = read('src/pages/Reports.tsx');
assert.ok(reports.includes('expenses-report-table'), 'M-080: جدول مصروفات معروض');
assert.ok(reports.includes('expenses-report-inverted'), 'M-080: رسالة فلتر مقلوب');
assert.ok(reports.includes('disabled={!!exporting'), 'M-082: أزرار التصدير مقفولة أثناء التصدير');
assert.ok(read('src/pages/CustomerStatement.tsx').includes('disabled={exporting || invertedPeriod}'), 'M-082: كشف العميل مقفول');
assert.ok(read('src/pages/RepresentativeStatement.tsx').includes('disabled={exporting || invertedPeriod}'), 'M-082: كشف المندوب مقفول');
assert.ok(pdfSrc.includes('exportInFlight'), 'M-082: قفل مركزي في مسار PDF');
const custRet = read('src/pages/CustomerReturns.tsx');
assert.ok(custRet.includes("appAlert('اختر صنفاً من نتائج البحث')"), 'M-081: إضافة بلا صنف تنبه');
assert.ok(!custRet.includes('if (!product || qty <= 0) return;'), 'M-081: مفيش فشل صامت');
assert.ok(read('src/pages/NewInvoice.tsx').includes('prefillCollection'), 'M-083: تحويل معبأ للتحصيلات');
assert.ok(read('src/pages/Collections.tsx').includes('prefillCollection'), 'M-083: التحصيلات تستقبل المعبأ');
assert.ok(!read('src/pages/NewInvoice.tsx').includes('استخدم صفحة التحصيلات'), 'M-083: مفيش طريق مسدود');

// ── M-084/M-089: مساعد وعملة ───────────────────────────────────────
assert.strictEqual(utils.formatQuantity(1500.0001), '١٬٥٠٠٫٠٠٠١', 'M-084: كمية عربية بكسر صغير محفوظ');
utils.setDisplayCurrency('ر.س');
assert.ok(utils.formatCurrency(100).includes('ر.س'), 'M-089: عملة الإعدادات في العرض');
const ai: any = await import('../../src/lib/aiEngine');
const data: any = makeData({
  products: [{ id: 'p1', name: 'مبيد', tradeName: '', activeIngredient: '', concentration: '', company: '',
    unit: 'عبوة', purchasePrice: 10, salePrice: 25, minStock: 5, currentStock: 1500.5,
    category: 'insecticide', notes: '', createdAt: '', updatedAt: '' }],
  settings: { name: 'محل', phone: '', address: '', currency: 'ر.س', profitPassword: '' }
});
const stockAnswer = ai.understandAndExecute('كام مخزون صنف مبيد؟', data);
assert.ok(String(stockAnswer.summary).includes('١٬٥٠٠٫٥'), 'M-084: كمية المساعد عربية: ' + stockAnswer.summary);
assert.ok(JSON.stringify(stockAnswer.stats).includes('ر.س'), 'M-089: سعر المساعد بعملة الإعدادات');
utils.setDisplayCurrency('ج.م');
assert.ok(read('src/pages/Settings.tsx').includes('settings-currency'), 'M-089: خانة عملة في الإعدادات');
assert.ok(read('src/store/AppContext.tsx').includes('setDisplayCurrency'), 'M-089: العملة توصل مركزيًا');

// ── M-085/M-086/M-087: مصطلحات ─────────────────────────────────────
// شركة المورد/المندوب تفضل «شركة» — المحل بس اللي اتوحد
assert.ok(!read('src/pages/Settings.tsx').includes('بيانات الشركة')
  && !read('src/pages/Settings.tsx').includes('اسم الشركة'),
  'M-085: بيانات/اسم المحل موحدة');
assert.ok(!noComments.includes('تغيير كلمة السر'), 'M-085: كلمة المرور موحدة');
assert.ok(!/\bFIFO\b/.test(noComments), 'M-086: مفيش FIFO في الواجهة');
assert.ok(!noComments.includes('SQLite ('), 'M-086: مفيش SQLite في الواجهة');
assert.ok(!noComments.includes('نسخ احتياطي JSON') && !noComments.includes('تصدير JSON') && !noComments.includes('استيراد JSON'),
  'M-086: مفيش JSON على الأزرار');
assert.ok(read('src/pages/Dashboard.tsx').includes('نظرة عامة على المحل — كل الفترات'),
  'M-087: عنوان لوحة صادق');

// ── M-088: حوار داخلي ──────────────────────────────────────────────
const dialogs: any = await import('../../src/lib/dialogs');
// alert أصلي الشكل (زي الجهاز) ⇒ الحوار الداخلي هو اللي يظهر
(globalThis as any).window.alert = eval('(function alert() { /* [native code] */ })');
dialogs.appAlert('رسالة خطأ عربية');
const dlg = (globalThis as any).document.querySelector('[data-testid="app-alert-dialog"]');
assert.ok(dlg && dlg.textContent.includes('رسالة خطأ عربية'), 'M-088: تنبيه داخلي عربي');
const okBtn = (globalThis as any).document.querySelector('[data-testid="app-alert-ok"]');
assert.ok(okBtn && okBtn.textContent.includes('حسنًا'), 'M-088: زر حسنًا');
okBtn.click();
assert.ok(!(globalThis as any).document.querySelector('[data-testid="app-alert-dialog"]'),
  'M-088: الحوار بيقفل');
assert.ok(!/[^a-zA-Z]alert\(/.test(noComments.replace(/appAlert\(/g, '')), 'M-088: مفيش alert متصفح في الشاشات');

console.log('PASS E996: بحث مطبّع، PDF ترويسة/عريض/أعمدة محمية، Excel منسق RTL، قفل تصدير، عملة شغالة، حوار داخلي');
