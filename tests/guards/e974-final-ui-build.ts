/**
 * E974 (مراجعة نهائية B10/B9): ثغرات واجهة/تصدير/بناء مؤكدة بعد دفعات
 * الإصلاح، وكلها كانت تمنع إغلاق البنود رغم نجاح حراسها الأولى:
 *
 *  1) exportBackupMobile كان بيكتب Documents بس؛ رفض التخزين = فشل،
 *     وإلغاء المشاركة كان بيظهر فشلًا.
 *  2) أزرار Excel/JSON في التقارير كانت تعرض فشلًا عند إلغاء المشاركة،
 *     وفشل تحميل مكتبة Excel الديناميكي كان بلا معالج فيصمت الزر.
 *  3) بديل HTML عند فشل PDF كان بيكتب Documents بس بلا سقوط كاش.
 *  4) أسماء ملفات الحفظ/التصدير ماكانتش معقّمة مركزيًا ضد `../`.
 *  5) workflow بناء الهاتف كان Node 20 رغم .nvmrc/engines ‏22.24،
 *     ومحفز push ناقص public/** وcapacitor.config.ts وindex.html
 *     وtests/**.
 *
 * الحارس سلوكي حيث ينفع: بيبدّل حدود shareIo/pdfFontIo بس وبيشغّل دوال
 * التصدير الحقيقية. اللي مايقدرش يقيسه — مشاركة FileProvider على جهاز
 * حقيقي، بصمة شهادة العملاء، بناء GitHub أخضر، تثبيت 32-بت — يفضل شرط
 * إغلاق U-005/U-037/U-083/N41-02/N41-03، فمفيش ✓ من الحارس ده لوحده.
 */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { setupDom, forceNativeForTest } from './lib/harness';

process.env.NODE_ENV = 'test';
const dom = setupDom({});
await forceNativeForTest(true);
const alerts: string[] = [];
(dom.window as any).alert = (message: string) => { alerts.push(String(message)); };
(globalThis as any).alert = (dom.window as any).alert;

const read = (p: string) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');

// ── أ) تعقيم الاسم مركزيًا ضد المسارات والأسماء الخطرة ───────────────────
const shareModule: any = await import('../../src/lib/shareIo');
const { shareIo, sanitizeExportFilename, isShareCanceled } = shareModule;
assert.strictEqual(sanitizeExportFilename('../../etc/passwd'), 'passwd');
assert.strictEqual(sanitizeExportFilename('..\\..\\evil.json'), 'evil.json');
assert.strictEqual(sanitizeExportFilename('/storage/emulated/0/Documents/نسخة.json'), 'نسخة.json');
assert.strictEqual(sanitizeExportFilename('...', 'agri-plus-backup.json'), 'agri-plus-backup.json');
assert.strictEqual(sanitizeExportFilename('CON.txt'), '_CON.txt');
assert.strictEqual(sanitizeExportFilename('report?.pdf'), 'report-.pdf');
assert.strictEqual(sanitizeExportFilename('  تقرير  المبيعات .pdf '), 'تقرير المبيعات.pdf');
assert.ok(!/[\\/]/.test(sanitizeExportFilename('../../a/b\\c.json')), 'مفيش فاصل مسار في الاسم المعقّم');
assert.ok(Array.from(sanitizeExportFilename(`${'أ'.repeat(200)}.json`)).length <= 120,
  'الاسم الطويل بيتقص مع الحفاظ على الامتداد');
assert.strictEqual(isShareCanceled(new Error('Share canceled')), true);
assert.strictEqual(isShareCanceled(new Error('permission denied')), false);

const mobileExport: any = await import('../../src/lib/mobileExport');
assert.strictEqual(mobileExport.EXPORT_DIR, shareModule.EXPORT_DOCUMENTS_DIR,
  'مجلد Documents في mobileExport هو نفسه مجلد المسار المركزي');
assert.strictEqual(shareModule.EXPORT_CACHE_DIR, 'shared', 'مجلد الكاش البديل هو shared/ المعلَن');

// ── حدود كتابة/مشاركة قابلة للتبديل، والدوال الحقيقية هي اللي بتتنادى ────
type Write = { path: string; data: string; directory: string; recursive?: boolean; encoding?: string };
let writes: Write[] = [];
let shares: any[] = [];
let writeBehavior: (o: Write) => Promise<{ uri: string }> =
  async o => ({ uri: 'file:///device/' + o.path });
let shareBehavior: (o: any) => Promise<any> = async () => ({});
shareIo.writeFile = async (o: Write) => { writes.push(o); return writeBehavior(o); };
shareIo.share = async (o: any) => { shares.push(o); return shareBehavior(o); };
const resetIo = () => {
  writes = []; shares = []; alerts.length = 0;
  writeBehavior = async o => ({ uri: 'file:///device/' + o.path });
  shareBehavior = async () => ({});
};

// ── ب) نسخة احتياطية: رفض Documents ⇒ كاش shared/، والاسم معقّم ─────────
resetIo();
writeBehavior = async o => {
  if (String(o.directory).toUpperCase() === 'DOCUMENTS') throw new Error('EACCES: permission denied');
  return { uri: 'file:///cache/' + o.path };
};
const backup = await mobileExport.exportBackupMobile('{"ok":true}', '../../نسخة.json');
assert.strictEqual(backup.success, true, 'رفض Documents ما وقّفش تصدير النسخة: ' + JSON.stringify(backup));
assert.deepStrictEqual(writes.map(w => w.path), ['AgriPlus/نسخة.json', 'shared/نسخة.json'],
  'المحاولة الأولى Documents/AgriPlus والتانية كاش shared/، والاسم بلا ../');
assert.strictEqual(String(writes[1].directory).toUpperCase(), 'CACHE');
assert.strictEqual(writes[1].recursive, true, 'مجلد shared/ بيتعمل لو مش موجود');
assert.strictEqual(shares.length, 1, 'قائمة مشاركة واحدة بس بعد السقوط للكاش');
assert.ok(String(shares[0].url).endsWith('shared/نسخة.json'), 'المشاركة على ملف الكاش المكتوب فعلاً');

// إلغاء مشاركة النسخة: canceled، بلا نسخة كاش تانية ولا قائمة تانية.
resetIo();
shareBehavior = async () => { throw new Error('Share canceled'); };
const backupCanceled = await mobileExport.exportBackupMobile('{}', 'backup.json');
assert.strictEqual(backupCanceled.success, false);
assert.strictEqual(backupCanceled.canceled, true, 'إلغاء مشاركة النسخة مش فشل');
assert.strictEqual(writes.length, 1, 'الإلغاء مايعملش سقوط كاش ولا نسخة تانية');
assert.strictEqual(shares.length, 1, 'والإلغاء مايفتحش قائمة مشاركة تانية');

// ── ج) حفظ التقارير/CSV: الاسم معقّم والإلغاء مميّز ──────────────────────
const { saveFileOnDevice } = await import('../../src/lib/saveFile');
resetIo();
const csv = await saveFileOnDevice('..\\..\\قالب.csv', '\uFEFFالصنف,الكمية\n', { mime: 'text/csv;charset=utf-8' });
assert.strictEqual(csv.success, true);
assert.strictEqual(writes[0].path, 'shared/قالب.csv', 'اسم CSV مايطلعش برّه shared/');
shareBehavior = async () => { throw new Error('Share canceled'); };
const jsonCanceled = await saveFileOnDevice('agri-plus-backup.json', '{}');
assert.strictEqual(jsonCanceled.canceled, true, 'إلغاء مشاركة JSON التقارير مش فشل');

// ── د) فشل توليد PDF ⇒ HTML صادق، ورفض Documents ⇒ كاش shared/ ──────────
const pdf: any = await import('../../src/lib/pdf');
pdf.pdfFontIo.loadBase64 = async () => { throw new Error('font unavailable'); };
resetIo();
writeBehavior = async o => {
  if (String(o.directory).toUpperCase() === 'DOCUMENTS') throw new Error('EACCES: permission denied');
  return { uri: 'file:///cache/' + o.path };
};
const htmlFallback = await pdf.exportArabicTablePdf({
  title: 'تقرير المبيعات',
  headers: ['رقم الفاتورة', 'الصافي'],
  rows: [['INV-1', '100.00']],
  fileName: '../../sales.pdf'
});
assert.strictEqual(htmlFallback.success, true, 'بديل HTML نجح رغم رفض Documents: ' + JSON.stringify(htmlFallback));
assert.strictEqual(htmlFallback.format, 'html', 'البديل موسوم HTML مش PDF');
assert.deepStrictEqual(writes.map(w => w.path), ['AgriPlus/sales.html', 'shared/sales.html'],
  'بديل HTML بيقع على كاش shared/ والاسم معقّم');
assert.ok(writes[1].data.includes('<!DOCTYPE html>'), 'المكتوب في الكاش HTML فعلي');
assert.strictEqual(shares.length, 1, 'مشاركة واحدة لبديل HTML');
assert.ok(/HTML/.test(String(shares[0].dialogTitle || '')), 'عنوان مشاركة البديل بيقول HTML بصدق');
assert.ok(alerts.some(a => a.includes('HTML')), 'والتنبيه بيقول إن البديل HTML مش PDF');

// ── هـ) الشاشات: الإلغاء مش فشل، وفشل Excel الديناميكي مش صامت ─────────
const reports = read('src/pages/Reports.tsx');
const excelBlock = reports.slice(reports.indexOf('function exportExcel'), reports.indexOf('async function exportPdf'));
assert.ok(/!res\.success && !res\.canceled/.test(excelBlock),
  'Excel: إلغاء المشاركة مايعرضش تنبيه فشل');
assert.ok(/try \{[\s\S]*import\('\.\.\/vendor\/xlsx\.mjs'\)[\s\S]*\} catch \(e: any\)/.test(excelBlock),
  'Excel: فشل تحميل المكتبة الديناميكي له معالج (try/catch حوالين الاستيراد)');
assert.ok(/تعذّر تصدير Excel/.test(excelBlock), 'وفشل Excel بيطلع تنبيه واضح');
const jsonBlock = reports.slice(reports.indexOf('const handleExportJSON'), reports.indexOf('const salesRows'));
assert.ok(/!res\.success && !res\.canceled/.test(jsonBlock),
  'JSON التقارير: إلغاء المشاركة مايعرضش تنبيه فشل');
assert.ok(/catch \(e: any\)/.test(jsonBlock), 'وفشل إنشاء JSON له معالج');

const settings = read('src/pages/Settings.tsx');
const settingsExport = settings.slice(settings.indexOf('const handleExport'), settings.indexOf('const prepareImportJson'));
assert.ok(/!res\.success && !res\.canceled/.test(settingsExport),
  'نسخة الإعدادات: إلغاء المشاركة مايعرضش تنبيه فشل');
assert.ok(/sanitizeExportFilename\(/.test(settingsExport),
  'وتنزيل الكمبيوتر بيستخدم التعقيم المركزي');

// المسار المركزي هو اللي بيكتب/يشارك؛ الشاشات والمصدّرات مابتناديش الحدود مباشرة.
for (const file of ['src/lib/saveFile.ts', 'src/lib/mobileExport.ts', 'src/lib/pdf.ts']) {
  const src = read(file);
  assert.ok(!/shareIo\.(writeFile|share)\(/.test(src), `${file}: الكتابة/المشاركة من writeAndShareExportFile بس`);
  assert.ok(/writeAndShareExportFile/.test(src), `${file}: بيستخدم مسار التصدير المركزي`);
}

// ── و) جاهزية بناء واحد: Node ومسارات push وvars/secrets وABI ───────────
assert.strictEqual(read('.nvmrc').trim(), '22.24.0', '.nvmrc مثبّت على 22.24.0');
const pkg = JSON.parse(read('package.json'));
assert.strictEqual(pkg.engines?.node, '>=22.24.0 <23', 'engines متوافق مع .nvmrc');
const buildYml = read('.github/workflows/build-android.yml');
assert.ok(/node-version-file:\s*'\.nvmrc'/.test(buildYml),
  'workflow الهاتف بياخد Node من .nvmrc');
assert.ok(!/node-version:\s*'?20'?\b/.test(buildYml), 'ومفيش Node 20 في workflow الهاتف');
for (const p of ['public/**', 'capacitor.config.ts', 'index.html', 'tests/**']) {
  assert.ok(buildYml.includes(`- '${p}'`), `محفز push يشمل ${p}`);
}
for (const v of ['AGRI_ANDROID_CERT_SHA256', 'AGRI_UPDATE_PUBKEY_HEX']) {
  assert.ok(buildYml.includes(`vars.${v}`), `${v} متغير مستودع عام`);
  assert.ok(!buildYml.includes(`secrets.${v}`), `${v} مش Secret`);
}
for (const s of [
  'AGRI_ANDROID_KEYSTORE_BASE64',
  'AGRI_ANDROID_STORE_PASSWORD',
  'AGRI_ANDROID_KEY_ALIAS',
  'AGRI_ANDROID_KEY_PASSWORD'
]) {
  assert.ok(buildYml.includes(`secrets.${s}`), `${s} في GitHub Secrets`);
  assert.ok(!buildYml.includes(`vars.${s}`), `${s} مش Variable عام`);
}
assert.ok((buildYml.match(/check-release-gates\.mjs fingerprint/g) || []).length >= 2,
  'بصمة الشهادة بتتقارن قبل البناء وبعده');
assert.ok(buildYml.includes('check-release-gates.mjs apk-contents'),
  'بوابة محتوى APK شغالة بعد البناء');
const appGradle = read('android/app/build.gradle');
assert.ok(/abiFilters\s+'armeabi-v7a',\s*'arm64-v8a'/.test(appGradle),
  'ABI معلن arm32 + arm64 في abiFilters');
// اسم الدليل العربي بيترمّز #U.... في بعض نسخ الشجرة (mojibake من فك
// الأرشيف) — بنحلّه بلاحقة -GitHub.md الفريدة، وفحوص المحتوى زي ما هي.
const { readdirSync } = await import('node:fs');
const guideNames = readdirSync(new URL('../../', import.meta.url))
  .filter((f: string) => f.endsWith('-GitHub.md'));
assert.strictEqual(guideNames.length, 1,
  'دليل بناء الهاتف موجود باسم واحد بلاحقة -GitHub.md: ' + guideNames.join(','));
// الاسم المرمّز بيبدأ بـ# — من غير ترميز URL بيبقى fragment وبيقرا المجلد
const guide = read(encodeURIComponent(guideNames[0]));
assert.ok(guide.includes('AGRI_UPDATE_PUBKEY_HEX'), 'دليل البناء بيسمّي متغير مفتاح التحديث العام');
assert.ok(!guide.includes('السر `AGRI_UPDATE_PUBKEY`'), 'والدليل مابيسمّيش مفتاح التحديث العام سرًا');

console.log('PASS E974: نسخة/HTML بيقعوا من Documents لكاش shared/ عند رفض التخزين · إلغاء المشاركة مش فشل في النسخة والتقارير · فشل Excel الديناميكي له تنبيه · أسماء الحفظ/التصدير معقّمة مركزيًا ضد ../ · workflow الهاتف Node من .nvmrc ‏22.24 ومحفز push كامل وبصمة/مفتاح تحديث عام vars وkeystore Secrets وABI arm32+arm64');
