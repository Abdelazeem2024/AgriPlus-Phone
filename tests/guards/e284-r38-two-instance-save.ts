/**
 * E284 (R38 / أولوية أولى): الحفظ من نسختين مفتوحتين ما يدهسش الأحدث بصمت.
 *
 * العيب المقاس (المراجع على الهاتف):
 *  · فتح البرنامج مرتين على نفس القاعدة، الاثنين بيحفظوا ⇒ الاتنين «تم الحفظ»
 *    وواحد بيضيع.
 *  · نسخة فاتحة من ٩ ثواني وبتحفظ بعد التانية ⇒ بتحفظ فوق الأحدث.
 * السبب: حماية PH-05 كانت بتقارن savedAt بتاع القرص بـsavedAt بتاع الكتابة
 * الجديدة، والجديدة بتاخد وقت «دلوقتي» دايماً ⇒ الشرط عمره ما اتحقق.
 *
 * الحارس ده بيقيس قرار الحماية نفسه على الحالات المقاسة، وبيتأكد إن المسار
 * الحقيقي على الهاتف بيستخدمه وبيحدّث الأساس عند الفتح وعند الكتابة الناجحة.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decideSave, SAVE_REFUSED_MESSAGE } from '../../src/lib/saveBaseline';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../..');

const t0 = Date.parse('2026-12-14T10:00:00.000Z');
const sec = 1000;

// ١) الجلسة فتحت نسخة، ومحدش كتب بعدها ⇒ نكتب عادي
assert.strictEqual(decideSave({ diskSavedAt: t0, baselineSavedAt: t0, mineSavedAt: t0 + sec }), 'write',
  'نفس الجلسة (القرص = الأساس) ⇒ الحفظ يمشي');

// ٢) الحالة المقاسة: نسخة فتحت من ٩ ثواني، وجلسة تانية كتبت بعدها ⇒ نرفض
assert.strictEqual(decideSave({ diskSavedAt: t0 + 9 * sec, baselineSavedAt: t0, mineSavedAt: t0 + 10 * sec }), 'refuse',
  'القرص أحدث من اللي فتحناه (٩ ثواني) ⇒ الحفظ مرفوض — مش بندَهس الأحدث');

// ٣) الكتابة اللي كتبناها إحنا (القرص = اللي بنكتبه) ⇒ نكتب عادي (مش تعارض)
assert.strictEqual(decideSave({ diskSavedAt: t0 + 10 * sec, baselineSavedAt: t0, mineSavedAt: t0 + 10 * sec }), 'write',
  'القرص = نفس النسخة اللي بنكتبها ⇒ مفيش تعارض');

// ٤) القرص أقدم من اللي فتحناه ⇒ إحنا الأحدث ⇒ نكتب
assert.strictEqual(decideSave({ diskSavedAt: t0 - 60 * sec, baselineSavedAt: t0, mineSavedAt: t0 + sec }), 'write',
  'القرص أقدم ⇒ إحنا الأحدث ⇒ الحفظ يمشي');

// ٥) قرص فاضي ⇒ نكتب (أول حفظ). بلا أساس والقرص عليه نسخة ⇒ نرفض
// (U-040: كانت «نكتب» فأي جلسة بلا أساس تدهس الأحدث بصمت)
assert.strictEqual(decideSave({ diskSavedAt: 0, baselineSavedAt: t0, mineSavedAt: t0 + sec }), 'write', 'قرص فاضي ⇒ نكتب');
assert.strictEqual(decideSave({ diskSavedAt: 0, baselineSavedAt: 0, mineSavedAt: t0 + sec }), 'write', 'قرص فاضي وبلا أساس ⇒ نكتب');
assert.strictEqual(decideSave({ diskSavedAt: t0, baselineSavedAt: 0, mineSavedAt: t0 + sec }), 'refuse', 'بلا أساس والقرص عليه نسخة ⇒ نرفض');

// ٦) الرسالة بتقول للمستخدم يعمل إيه، ومافيش «تم الحفظ» كاذب
assert.ok(/أحدث/.test(SAVE_REFUSED_MESSAGE) && /اقفل البرنامج وافتحه/.test(SAVE_REFUSED_MESSAGE),
  `رسالة الرفض واضحة — ${SAVE_REFUSED_MESSAGE}`);

// ٧) المسار الحقيقي على الهاتف بيستخدم القرار ده، والأساس بيتحدّث في المكانين
{
  const src = fs.readFileSync(path.join(root, 'src/db/capacitorDb.ts'), 'utf8');
  assert.ok(/import \{ decideSave, SAVE_REFUSED_MESSAGE \}/.test(src), 'capacitorDb بيستورد قرار الحماية');
  assert.ok(/decideSave\(\{ diskSavedAt, baselineSavedAt: sessionBaselineSavedAt, mineSavedAt \}\)/.test(src),
    'الحفظ بينادي decideSave بالأساس بتاع الجلسة (مش وقت الحفظ الجديد)');
  const loadIdx = src.indexOf('export async function loadFromCapacitor');
  const saveIdx = src.indexOf('export async function saveToCapacitor');
  const loadBody = src.slice(loadIdx, saveIdx);
  assert.ok(/sessionBaselineSavedAt = loadedBaseline/.test(loadBody), 'الفتح بيسجّل الأساس من النسخة المقروءة');
  const saveBody = src.slice(saveIdx);
  const afterWrite = saveBody.indexOf('ON CONFLICT(id) DO UPDATE');
  const baselineUpdate = saveBody.indexOf('sessionBaselineSavedAt = mineSavedAt', afterWrite);
  assert.ok(baselineUpdate > afterWrite, 'وبعد الكتابة الناجحة الأساس بيتحدّث للنسخة اللي كتبناها');
}
console.log('PASS E284: الحفظ من نسختين مرفوض لما القرص يبقى أحدث من النسخة المفتوحة، ورسالة الرفض بتقول للمستخدم يعمل إيه');
