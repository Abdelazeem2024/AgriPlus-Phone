/**
 * E213 (سياسة محدّثة — شمول المالك AGP-087/U-038): الاستيراد الشامل بياخد
 * الإعدادات الحاضرة في الملف كما هي، بما فيها كلمة سر الأرباح وتجزئة قفل
 * البرنامج (الملف نسخة صاحب المحل الكاملة، زي التصدير والنسخة اليومية —
 * e217/e971). الغايب بس هو اللي بيتكمّل من إعدادات الجهاز الحالي، فملف
 * ناقص ما يمسحش كلمة السر المحلية، وملف حاضر صراحةً يكسب ولو فارغاً.
 * (القاعدة القديمة «كلمة السر المحلية تكسب دائماً» اتلغت بقرار الشمول.)
 */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../../src/db/storage.ts', import.meta.url), 'utf8');
// Band B: ملف شامل إعداداته حرفياً؛ ملف قديم جزئي الغايب فيه بيتكمّل
const start = src.indexOf('const mergedSettings');
assert.ok(start >= 0, 'كتلة mergedSettings موجودة');
const block = src.slice(start, src.indexOf('let sanitized: AppData = {', start));
assert.ok(block.includes('isCompleteFile && settingsPresent ? {}'),
  'ملف شامل: لا تكملة من الجهاز الحالي');
assert.ok(block.includes('((current.settings || {}) as any)'),
  'ملف جزئي: إعدادات الجهاز الحالي أساس التكملة');
assert.ok(block.includes('Object.fromEntries(Object.entries(incomingSettings)'),
  'إعدادات الملف الحاضرة بتكسب (بما فيها profitPassword)');
assert.ok(/\.filter\(\(\[, v\]\) => v !== undefined\)/.test(block),
  'الحاضر صراحةً يكسب ولو فارغاً، والغايب (undefined) بس ما يمسحش المحلي');
assert.ok(!/profitPassword: \(current\.settings/.test(block),
  'مفيش استثناء قديم بيفرض كلمة السر المحلية فوق ملف شامل');
console.log('PASS E213: الاستيراد الشامل ياخد كلمة سر الأرباح من الملف الحاضر، والغايب بيتكمّل من الجهاز الحالي');
