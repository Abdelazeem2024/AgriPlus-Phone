/**
 * E918 (ملاحظة المراجع على r59d — نص مش بيانات): رسالة الإنقاذ بتدّعي حاجة مش صحيحة.
 *
 * العيب المقاس: البيانات المحفوظة لو كانت تالفة **ومفيش نسخة سليمة سابقة**،
 * البرنامج بيفتح بمحل فاضي (٠ عملاء) — لكن الرسالة بتقول «البرنامج فتح بآخر
 * نسخة سليمة». القارئ هيفتكر إنه شايف بياناته القديمة وهو شايف شاشة فاضية.
 *
 * المطلوب: الرسالة تطابق اللي حصل فعلًا. الحالة دي لازم تقول إن البرنامج فتح
 * بمحل فاضي، وتسمّي نسخة الإنقاذ، وتوجّه للاستيراد — ومن غير ما تدّعي إن فيه
 * نسخة سليمة اتحمّلت.
 */
import assert from 'node:assert';
import { setupDom } from './lib/harness';
const storeMod: any = await import('../../src/db/storage');

// بيانات تالفة (JSON مقطوع) ومفيش أي نسخة إنقاذ سابقة ولا نسخة سليمة
const truncated = '{"customers":[{"id":"c1","name":"عميل';
setupDom({ storage: { 'agri-plus-data': truncated } });

let loaded: any = null;
let threw = false;
try {
  loaded = storeMod.loadData();
} catch {
  threw = true; // المسار اللي التطبيق بيمشي عليه: يقع على محل فاضي
}

const key = storeMod.getCorruptRescueKey();
const warning = storeMod.getLastLoadWarning();

assert.ok(key, 'لازم تتعمل نسخة إنقاذ للبيانات التالفة');
assert.ok(warning, `لازم يبقى فيه تحذير للمستخدم — التحذير: ${warning}`);

// ١) الرسالة ما تدّعيش إن فيه نسخة سليمة اتحمّلت
assert.ok(!/آخر نسخة سليمة/.test(String(warning)),
  `الرسالة بتقول «آخر نسخة سليمة» ومفيش نسخة سليمة سابقة — التحذير: ${warning}`);

// ٢) ولازم تقول إن المحل فتح فاضي (الحالة الفعلية)
assert.ok(/فاضي|فارغ|جديد/.test(String(warning)),
  `الرسالة لازم تقول إن البرنامج فتح بمحل فاضي — التحذير: ${warning}`);

// ٣) وتسمّي نسخة الإنقاذ عشان المحل يلاقيها
assert.ok(String(warning).includes(String(key).replace('agri-plus-corrupt-rescue-', '')) || String(warning).includes(String(key)),
  `الرسالة لازم تسمّي نسخة الإنقاذ «${key}» — التحذير: ${warning}`);

// ٤) والحالة نفسها: المحل فعلاً فاضي (صفر عملاء) — الرسالة لازم تطابق الواقع
const customers = (loaded && Array.isArray(loaded.customers)) ? loaded.customers.length : 0;
assert.strictEqual(customers, 0,
  `الحالة اللي بنقيسها هي محل فاضي — لكن التحميل رجّع ${customers} عميل (threw=${threw})`);

console.log(`PASS E918: تحذير التلف بيقول الحقيقة — محل فاضي (٠ عملاء) + اسم نسخة الإنقاذ، ومش بيدّعي «آخر نسخة سليمة» — ${String(warning).slice(0, 90)}…`);
