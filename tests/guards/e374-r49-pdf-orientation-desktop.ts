/**
 * E374 (r49 / D-18): اتجاه PDF على سطح المكتب كان متجاهَل.
 *
 * المقاس على r48: `electron/main.cjs` بيمرّر `landscape: false` مكتوبة بالحرف
 * جوه `printToPDF` في المسارين (نافذة الطباعة + تصدير النافذة المخفية)، فكل
 * تقرير عرضي بيطلع طولي والجدول بيتقص — بينما `src/lib/pdf.ts` بيمرّر الاتجاه
 * لـjsPDF فعلاً، يعني مسار الويب بيحترم الاتجاه وسطح المكتب لأ.
 *
 * ملاحظة على حدود القياس: تشغيل Electron وطباعة PDF فعلية محتاج جلسة سطح مكتب،
 * فالحارس ده بيقيس **سلسلة التمرير** كاملة (الواجهة ⇒ preload ⇒ main ⇒
 * printToPDF) وبيمنع رجوع `landscape: false` المكتوبة. قياس اتجاه الصفحة
 * بالورق نفسه بيتعمل على جهاز البائع بتشغيل البرنامج.
 */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';

const main = readFileSync(new URL('../../electron/main.cjs', import.meta.url), 'utf8');
const preload = readFileSync(new URL('../../electron/preload.cjs', import.meta.url), 'utf8');
const pdf = readFileSync(new URL('../../src/lib/pdf.ts', import.meta.url), 'utf8');

// ١) مفيش اتجاه مكتوب بالحرف في أي مسار طباعة
// نستثني التعليقات: الشكل الفعلي هو `landscape: <value>` جوه printToPDF
const codeOnly = main.split('\n').filter(line => !line.trim().startsWith('//')).join('\n');
const hardcoded = codeOnly.match(/landscape:\s*(?:false|true)\b/g) || [];
assert.strictEqual(hardcoded.length, 0,
  `مفيش اتجاه مكتوب بالحرف في main.cjs — لقيت ${hardcoded.join('، ')} (r48: اتنين landscape: false)`);

// ٢) المسارين بيستخدموا الاتجاه الجاي من الويب
const landscapeUses = main.match(/landscape:\s*isLandscape\(orientation\)/g) || [];
assert.strictEqual(landscapeUses.length, 2,
  `المسارين (نافذة الطباعة + تصدير النافذة المخفية) بياخدوا الاتجاه من الطلب — طلع ${landscapeUses.length}`);

// ٣) المعالجين بيستقبلوا الاتجاه من الـIPC
assert.ok(/ipcMain\.handle\('print-to-pdf',\s*async\s*\(_event,\s*orientation\)/.test(main),
  'معالج print-to-pdf بياخد الاتجاه');
assert.ok(/ipcMain\.handle\('export-html-to-pdf',\s*async\s*\(_event,\s*htmlContent,\s*suggestedFileName,\s*orientation\)/.test(main),
  'ومعالج export-html-to-pdf بياخده كمان');

// ٤) الـpreload بيمرّره
assert.ok(/printToPdf:\s*\(orientation\)\s*=>\s*ipcRenderer\.invoke\('print-to-pdf',\s*orientation\)/.test(preload),
  'preload بيتمرّر الاتجاه لـprint-to-pdf');
assert.ok(/exportHtmlToPdf:\s*\(html,\s*suggestedFileName,\s*orientation\)\s*=>\s*ipcRenderer\.invoke\('export-html-to-pdf',\s*html,\s*suggestedFileName,\s*orientation\)/.test(preload),
  'وpreload بيتمرّره لـexport-html-to-pdf');

// ٥) الواجهة بتبعت الاتجاه الفعلي
assert.ok(/exportHtmlToPdf\(html,\s*fileName,\s*opts\.orientation\s*\|\|\s*'portrait'\)/.test(pdf),
  'الواجهة بتبعت اتجاه التقرير الفعلي (مش قيمة ثابتة)');

// ٦) سلوك التحويل نفسه
const isLandscape = (orientation: any) => String(orientation || '').toLowerCase() === 'landscape';
assert.strictEqual(isLandscape('landscape'), true, 'landscape ⇒ عرضي');
assert.strictEqual(isLandscape('LANDSCAPE'), true, 'وبأي حالة حروف');
assert.strictEqual(isLandscape('portrait'), false, 'portrait ⇒ طولي');
assert.strictEqual(isLandscape(undefined), false, 'وبلا اتجاه ⇒ طولي (الافتراضي)');

console.log('PASS E374: اتجاه PDF بيوصل من الواجهة للـpreload لـmain لـprintToPDF في المسارين، ومفيش landscape مكتوبة بالحرف');
