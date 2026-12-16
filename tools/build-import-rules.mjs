#!/usr/bin/env node
/**
 * D-17: قواعد التحقق من ملف الاستيراد — **نسخة واحدة** للطرفين.
 *
 * العيب: مسار الهاتف بيمرّر الملف على `validateImportData` كاملة، ومسار سطح المكتب
 * (`electron/backupVerify.cjs`) كان بيفحص وجود ٣ قوايم بس — فنسخة الهاتف بيرفضها
 * سطح المكتب بيقبلها. الكتابة التانية بنسخة تانية = التحققين بيتفرّقوا مع الوقت.
 *
 * الحل: المصدر الوحيد هو `src/db/importValidation.ts`، والسكربت ده بيترجمه لـ
 * CommonJS في `shared/importRules.cjs` عشان العملية الرئيسية تقرا نفس الدالة.
 * والحارس e356 بيعيد التوليد ويقارن بالبايت — فلو حد عدّل الملف المولَّد بإيده،
 * أو نسي يعيد التوليد بعد تعديل المصدر، الحارس بيفشل.
 *
 *   node tools/build-import-rules.mjs          # يولّد
 *   node tools/build-import-rules.mjs --check  # يقارن بس (بلا كتابة)
 */
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const outfile = path.join(root, 'shared/importRules.cjs');

const result = await build({
  entryPoints: [path.join(root, 'src/db/importValidation.ts')],
  bundle: true,
  format: 'cjs',
  platform: 'node',
  target: 'node18',
  outfile: outfile + '.tmp',
  write: true,
  banner: { js: '// مولَّد آلياً من src/db/importValidation.ts — متعدّلوش بإيدك (tools/build-import-rules.mjs)' }
});

const generated = fs.readFileSync(outfile + '.tmp', 'utf8');
if (process.argv.includes('--check')) {
  const current = fs.existsSync(outfile) ? fs.readFileSync(outfile, 'utf8') : '';
  fs.unlinkSync(outfile + '.tmp');
  if (current !== generated) { console.error('shared/importRules.cjs مش مطابق للمصدر'); process.exit(1); }
  console.log('shared/importRules.cjs مطابق للمصدر');
  process.exit(0);
}
fs.renameSync(outfile + '.tmp', outfile);
console.log(`كتبت shared/importRules.cjs (${generated.length} بايت)`);
