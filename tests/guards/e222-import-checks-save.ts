/** E222: الاستيراد ما بيعلنش النجاح قبل ما يتأكد إن الحفظ نجح. */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../../src/db/storage.ts', import.meta.url), 'utf8');
const block = src.slice(src.indexOf('export async function importFromJSON'));
const saveIdx = block.indexOf('const savedImport = saveData(');
// D-16: رسالة النجاح بقت شرطية (فيها نسخة «بلا بصمة»)، فالفحص على موضع
// إعلان النجاح نفسه مش على نص الرسالة الحرفي.
const okIdx = block.indexOf('success: true');
assert.ok(saveIdx > 0, 'بيقرا نتيجة الحفظ في متغير');
assert.ok(block.includes('if (!savedImport)'), 'وبيفحص النتيجة قبل ما يعلن النجاح');
assert.ok(okIdx > saveIdx, 'النجاح بعد فحص الحفظ');
assert.ok(/if \(!savedImport\)/.test(block), 'وفيه فرع فشل صريح');
assert.ok(/مااتحفظش على الجهاز/.test(block), 'ورسالة بتقول إنه مااتحفظش');
console.log('PASS E222: الاستيراد بيفحص نتيجة الحفظ قبل ما يقول نجح');
