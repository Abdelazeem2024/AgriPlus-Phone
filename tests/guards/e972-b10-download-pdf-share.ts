/**
 * E972 (B10: U-005/U-037/U-083): كل زر تنزيل له مسار هاتف فعلي، وتقرير
 * الهاتف PDF حقيقي مش HTML باسم PDF.
 *
 * المقاس على 1.7.41:
 *  - تصدير التشخيص (الإعدادات) وCSV بضاعة أول المدة: Blob + a.download
 *    بلا Filesystem/Share — صامتان مرشّحًا في WebView الهاتف (U-037).
 *  - «طباعة المتصفح» في كشف المندوب: window.print() صامتة على الهاتف.
 *  - exportArabicTablePdf على الهاتف بيشارك ملف .html رغم أزرار PDF (U-083).
 *
 * الحارس سلوكي: بيبدّل حدود shareIo/pdfFontIo بس، وبيشغّل دوال التصدير
 * الحقيقية، وبيفك base64 المكتوب ويتأكد إنه %PDF فعلي متعدد الصفحات.
 * مشاركة FileProvider نفسها على جهاز حقيقي لسه شرط إغلاق U-005 — الحارس
 * بيقيس إن المسارات المكتوبة جوّه الجذور المعلَنة وسلطة المزوّد مطابقة
 * للي Capacitor Share بيطلبه (${package}.fileprovider).
 */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { setupDom, forceNativeForTest } from './lib/harness';

process.env.NODE_ENV = 'test';
setupDom({});
await forceNativeForTest(true);
(globalThis as any).alert = () => {};

const read = (p: string) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');

// ── أ) U-037 مصدريًا: مفيش زر تنزيل بلا مسار هاتف ──────────────────────
const opening = read('src/pages/OpeningStock.tsx');
assert.ok(!/createObjectURL\(|\.download\s*=/.test(opening),
  'بضاعة أول المدة: مفيش Blob/a.download — CSV والقالب عبر مسار الهاتف');
assert.ok(/saveFileOnDevice\(filename, '\\uFEFF' \+ text/.test(opening),
  'وCSV بيعدّي على saveFileOnDevice بالـBOM زي ما هو');

const settings = read('src/pages/Settings.tsx');
const diagAt = settings.indexOf('buildDiagnostics(data');
assert.ok(diagAt > 0, 'زر تصدير التشخيص موجود');
const diagBlock = settings.slice(diagAt, diagAt + 700);
assert.ok(/saveFileOnDevice\(filename, json/.test(diagBlock),
  'تصدير التشخيص عبر saveFileOnDevice (Filesystem + Share على الهاتف)');
assert.ok(!/\.download\s*=|createObjectURL\(/.test(diagBlock),
  'والتشخيص مش Blob/a.download بعد الإصلاح');

const rep = read('src/pages/RepresentativeStatement.tsx');
assert.ok(/!isCapacitorNative\(\) && \(\s*<button onClick=\{\(\) => window\.print\(\)\}/.test(rep),
  '«طباعة المتصفح» للكمبيوتر بس — مش زرار صامت على الهاتف');
assert.ok(!rep.includes('طباعة / مشاركة'), 'وزرار المندوب بقى «تصدير PDF» بصدق');

// ── ب) U-005: سلطة FileProvider والجذور مطابقة لمسارات الكتابة ────────
const manifest = read('android/app/src/main/AndroidManifest.xml');
assert.ok(manifest.includes('android:authorities="${applicationId}.fileprovider"'),
  'سلطة المزوّد ${applicationId}.fileprovider — نفس اللي Capacitor Share بيطلبه');
assert.ok(manifest.includes('android:grantUriPermissions="true"'), 'ومنح صلاحية URI مفعَّل');
const filePaths = read('android/app/src/main/res/xml/file_paths.xml');
assert.ok(/<cache-path[^>]*path="shared\/"/.test(filePaths), 'جذر الكاش shared/ معلَن');
assert.ok(/<external-path[^>]*path="Documents\/AgriPlus\/"/.test(filePaths),
  'وجذر Documents/AgriPlus/ معلَن (مش المستندات العامة كلها)');

// ── ج) سلوكيًا: PDF حقيقي بيتكتب ويتشارك ───────────────────────────────
const { shareIo } = await import('../../src/lib/shareIo');
const pdf: any = await import('../../src/lib/pdf');
pdf.pdfFontIo.loadBase64 = async () =>
  readFileSync(new URL('../../src/assets/fonts/NotoNaskhArabic-Regular.ttf', import.meta.url)).toString('base64');

type Write = { path: string; data: string; directory: string; recursive?: boolean; encoding?: string };
let writes: Write[] = [];
let shares: any[] = [];
let writeBehavior: (o: Write) => Promise<{ uri: string }> =
  async o => ({ uri: 'file:///device/' + o.path });
let shareBehavior: (o: any) => Promise<any> = async () => ({});
(shareIo as any).writeFile = async (o: Write) => { writes.push(o); return writeBehavior(o); };
(shareIo as any).share = async (o: any) => { shares.push(o); return shareBehavior(o); };

const rows = Array.from({ length: 80 }, (_, i) => [
  `2026-12-${String((i % 28) + 1).padStart(2, '0')}`, 'فاتورة مبيعات مبيدات',
  `INV-${1000 + i}`, '1,250.00', '0.00', '750.50',
  i === 0 ? 'صنف Roundup 360 SL — عبوة 1 لتر (خصم 10%)' : 'تحصيل نقدي'
]);
const res = await pdf.exportArabicTablePdf({
  title: 'كشف حساب مندوب — محمد أحمد',
  companyName: 'شركة المبيدات الزراعية',
  companyPhone: '01001234567',
  subtitle: 'من 2026-12-01 إلى 2026-12-16',
  headers: ['التاريخ', 'النوع', 'المرجع', 'مدين', 'دائن', 'الرصيد', 'ملاحظات'],
  rows,
  fileName: 'rep-statement.pdf',
  footerNote: 'الرصيد مش محسوب — فيه قيمة غير معروفة (5 وحدة).'
});
assert.strictEqual(res.success, true, 'تصدير PDF على الهاتف نجح: ' + JSON.stringify(res));
assert.strictEqual(writes.length, 1, 'كتابة واحدة: ' + JSON.stringify(writes.map(w => w.path)));
assert.strictEqual(writes[0].path, 'AgriPlus/rep-statement.pdf',
  'الملف .pdf جوّه مجلد التطبيق المعلَن — مش .html: ' + writes[0].path);
assert.strictEqual(String(writes[0].directory).toUpperCase(), 'DOCUMENTS');
assert.strictEqual(writes[0].recursive, true, 'والمجلد بيتعمل لو مش موجود');
const pdfBytes = Buffer.from(writes[0].data, 'base64');
assert.strictEqual(pdfBytes.subarray(0, 5).toString('latin1'), '%PDF-',
  'المكتوب PDF حقيقي (توقيع %PDF-) مش HTML متنكّر');
assert.ok(pdfBytes.length > 20000, `وحجمه معقول لخط مضمَّن و80 سطر (${pdfBytes.length} بايت)`);
assert.strictEqual(shares.length, 1, 'والمشاركة اتفتحت مرة واحدة');
assert.ok(String(shares[0].url).endsWith('AgriPlus/rep-statement.pdf'),
  'والمشاركة على نفس الملف المكتوب: ' + shares[0].url);
assert.ok(/PDF/.test(String(shares[0].dialogTitle || '')), 'وعنوان المشاركة بيقول PDF بصدق');

// ترقيم/اتجاه: 7 أعمدة ⇒ landscape وصفحات متعددة لـ80 سطر
const built = await pdf.buildArabicPdfBase64({
  title: 'تقرير', headers: ['أ', 'ب', 'ج', 'د', 'هـ', 'و', 'ز'], rows
});
assert.strictEqual(built.orientation, 'landscape', '7 أعمدة بتتطبع بالعرض');
assert.ok(built.pages >= 2, `80 سطر بيتصفّح على صفحات (${built.pages}) مش بيفيض`);

// ── د) كتابة المستندات مرفوضة ⇒ كاش shared/ المعلَن، بلا خطوة من المالك ──
writes = []; shares = [];
writeBehavior = async o => {
  if (String(o.directory).toUpperCase() === 'DOCUMENTS') throw new Error('EACCES: permission denied');
  return { uri: 'file:///cache/' + o.path };
};
const res2 = await pdf.exportArabicTablePdf({
  title: 'تقرير المبيعات', headers: ['رقم الفاتورة', 'العميل', 'الصافي'],
  rows: [['INV-1', 'عميل', '100.00']], fileName: 'sales.pdf'
});
assert.strictEqual(res2.success, true, 'رفض المستندات العامة ما وقّفش التصدير');
assert.deepStrictEqual(writes.map(w => w.path), ['AgriPlus/sales.pdf', 'shared/sales.pdf'],
  'المحاولة التانية في shared/ المعلَن للـFileProvider');
assert.strictEqual(shares.length, 1, 'ومشاركة واحدة بس في الآخر');

// ── هـ) إلغاء المشاركة: لا خطأ ولا إعادة محاولة ولا HTML ───────────────
writes = []; shares = [];
writeBehavior = async o => ({ uri: 'file:///device/' + o.path });
shareBehavior = async () => { throw new Error('Share canceled'); };
const res3 = await pdf.exportArabicTablePdf({
  title: 'تقرير', headers: ['أ'], rows: [['1']], fileName: 'x.pdf'
});
assert.strictEqual(res3.canceled, true, 'الإلغاء بيرجع canceled مش فشل');
assert.strictEqual(shares.length, 1, 'ومفيش قائمة مشاركة تانية بتتفتح بعد الإلغاء');
assert.strictEqual(writes.length, 1, 'ومفيش ملف بديل بيتكتب');

// ── و) U-037 سلوكيًا: CSV/تشخيص عبر نفس المسار ─────────────────────────
shareBehavior = async () => ({});
writes = []; shares = [];
const { saveFileOnDevice } = await import('../../src/lib/saveFile');
const csv = await saveFileOnDevice('قالب-بضاعة-أول-المدة.csv', '\uFEFFالصنف,الكمية\n', { mime: 'text/csv;charset=utf-8' });
assert.strictEqual(csv.success, true, 'CSV بيتحفظ ويتشارك على الهاتف');
assert.strictEqual(writes[0].path, 'shared/قالب-بضاعة-أول-المدة.csv');
assert.strictEqual(writes[0].recursive, true);
assert.ok(writes[0].data.startsWith('\uFEFF'), 'والـBOM محفوظ عشان Excel يقرأ العربية');
assert.strictEqual(shares.length, 1);

shareBehavior = async () => { throw new Error('Share canceled'); };
const diag = await saveFileOnDevice('agri-plus-diagnostics-2026-12-16.json', '{}', { mime: 'application/json' });
assert.strictEqual(diag.canceled, true, 'إلغاء مشاركة التشخيص مش بيطلع تنبيه فشل');

console.log('PASS E972: كل تنزيل له مسار هاتف (تشخيص/CSV/طباعة) · تقرير الهاتف PDF حقيقي متعدد الصفحات جوّه جذور FileProvider المعلَنة · الإلغاء مش خطأ');
