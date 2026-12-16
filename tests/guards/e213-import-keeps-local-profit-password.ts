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
const start = src.indexOf('let sanitized: AppData = {');
assert.ok(start >= 0, 'كتلة sanitized موجودة');
const block = src.slice(start, src.indexOf('savedAt: undefined', start));
assert.ok(/settings: \{/.test(block), 'الإعدادات بتبني صريح مش بتاخد الملف كله');
// الغايب بيتكمّل من الجهاز الحالي أولاً…
const currentIdx = block.indexOf('...((current.settings || {}) as any)');
assert.ok(currentIdx >= 0, 'إعدادات الجهاز الحالي أساس التكملة');
// …والحاضر في الملف يكسب بعده (شمول المالك: كلمة الأرباح من الملف)
const incomingIdx = block.indexOf('Object.fromEntries(Object.entries((incoming as any).settings)');
assert.ok(incomingIdx > currentIdx, 'إعدادات الملف الحاضرة بتكسب فوق المحلية (بما فيها profitPassword)');
assert.ok(/\.filter\(\(\[, v\]\) => v !== undefined\)/.test(block),
  'الحاضر صراحةً يكسب ولو فارغاً، والغايب (undefined) بس ما يمسحش المحلي');
assert.ok(!/profitPassword: \(current\.settings/.test(block),
  'مفيش استثناء قديم بيفرض كلمة السر المحلية فوق ملف شامل');
console.log('PASS E213: الاستيراد الشامل ياخد كلمة سر الأرباح من الملف الحاضر، والغايب بيتكمّل من الجهاز الحالي');
