/**
 * E220 (محدَّث في R38): حفظ الهاتف ما بيكتبش فوق نسخة أحدث على القرص.
 *
 * التوقع القديم كان `diskSavedAt > mineSavedAt` — وده بالظبط العيب اللي قاسه
 * المراجع: `mineSavedAt` وقت «دلوقتي» دايماً، فالشرط عمره ما اتحقق. بقى
 * المقارنة بالأساس اللي الجلسة فتحته (تفاصيله في `e284`).
 *
 * تحديث حسم ١٦ ديسمبر: الشريحة الثابتة (١٤٠٠ حرف) بقت أقصر من الدالة بعد
 * إضافات U-040/E975 ففشل الحارس نصياً والمنتج سليم — بقى بيستخرج الدالة
 * كاملة لحد الـexport اللي بعدها، وبيقيس قرار decideSave سلوكياً كمان.
 */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { decideSave, SAVE_REFUSED_MESSAGE } from '../../src/lib/saveBaseline';

const src = readFileSync(new URL('../../src/db/capacitorDb.ts', import.meta.url), 'utf8');
// بند 6: جسم الحفظ انتقل لـsaveToCapacitorData (كائن مختوم بلا نص كامل)
// E1037: الحفظ بقى wrapper متسلسل + inner — الجسم الفعلي في inner
const start = src.indexOf('async function saveToCapacitorDataInner');
assert.ok(start >= 0, 'دالة الحفظ موجودة');
assert.ok(/export function saveToCapacitorData[\s\S]{0,300}capacitorSaveTail\.then/.test(src),
  'والغلاف بيسلسل الحفظات بترتيب النداء');
const nextExport = src.indexOf('\nexport ', start + 10);
const fn = src.slice(start, nextExport === -1 ? undefined : nextExport);
assert.ok(/SELECT json_blob FROM app_data/.test(fn), 'بيقرا اللي على القرص قبل الكتابة');
assert.ok(/decideSave\(\{ diskSavedAt, baselineSavedAt: sessionBaselineSavedAt, mineSavedAt \}\)/.test(fn),
  'بيقارن القرص بأساس الجلسة (مش بوقت الحفظ الجديد)');
assert.ok(/sessionBaselineSavedAt = loadedBaseline/.test(src), 'والأساس بيتسجّل من النسخة المقروءة');
assert.ok(/throw new Error\(SAVE_REFUSED_MESSAGE\)/.test(fn), 'بيرفض برسالة الحارس الموحّدة');
assert.ok(/أحدث/.test(SAVE_REFUSED_MESSAGE), 'والرسالة بتقول إن اللي على القرص أحدث');

// سلوكياً: قرص أحدث من أساس الجلسة = رفض، حتى لو وقت الحفظ الجديد أحدث من الكل
assert.strictEqual(
  decideSave({ diskSavedAt: 2000, baselineSavedAt: 1000, mineSavedAt: 3000 }), 'refuse',
  'قرص اتغيّر بعد ما فتحنا ⇒ رفض (مش مقارنة بوقت الحفظ الجديد)');
assert.strictEqual(
  decideSave({ diskSavedAt: 1000, baselineSavedAt: 1000, mineSavedAt: 3000 }), 'write',
  'نفس الجلسة ⇒ كتابة عادية');
assert.strictEqual(
  decideSave({ diskSavedAt: 2000, baselineSavedAt: 0, mineSavedAt: 3000 }), 'refuse',
  'بلا أساس والقرص عليه نسخة ⇒ رفض (U-040)');
console.log('PASS E220: الحفظ بيفحص النسخة الأحدث على القرص قبل ما يكتب');
