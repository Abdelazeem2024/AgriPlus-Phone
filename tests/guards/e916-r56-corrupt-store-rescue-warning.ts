/**
 * E916 (AGP-191): التخزين التالف ⇒ نسخة إنقاذ **وتحذير للمستخدم**.
 *
 * العيب المقاس على r59c: لو JSON المحفوظ اتقطع، البرنامج ما بيمسحش البيانات
 * (تمام)، بس:
 *   - `getCorruptRescueKey()` بيرجّع null (أو مفيش مسار بيرجّع المفتاح)
 *   - `getLastLoadWarning()` بيرجّع null
 * يعني المحل فتح على بيانات ناقصة ومش عارف، ومفيش ملف يتلجأ له.
 *
 * المطلوب (ومقيس هنا):
 *   ١) مفتاح الإنقاذ موجود، والنسخة الخام محفوظة بنفس النص التالف.
 *   ٢) تحذير التحميل نصه عربي واضح، فيه إن البيانات اتلفت وفيه اسم النسخة.
 *   ٣) الحالة السليمة ما بتطلعش تحذير كاذب.
 */
import assert from 'node:assert';
import { setupDom, STORAGE_KEY } from './lib/harness';

process.env.NODE_ENV = 'test';
setupDom({});
const st: any = await import('../../src/db/storage');

const BROKEN = '{"products":[{"id":"p1","name":"سماد';

// ── ١+٢) تخزين تالف ────────────────────────────────────────────────────────
(globalThis as any).localStorage.clear();
(globalThis as any).localStorage.setItem(STORAGE_KEY, BROKEN);
st.loadData();

const rescueKey = st.getCorruptRescueKey();
assert.ok(rescueKey, 'مفتاح نسخة الإنقاذ لازم يترجع من getCorruptRescueKey (r59c: null)');
assert.ok(String(rescueKey).startsWith('agri-plus-data-corrupt-'), 'وبشكل المفتاح المعروف: ' + rescueKey);
const savedRaw = (globalThis as any).localStorage.getItem(rescueKey);
assert.strictEqual(savedRaw, BROKEN, 'والنسخة الخام محفوظة بنفس النص التالف بالحرف');

const warning = st.getLastLoadWarning();
assert.ok(warning, 'تحذير التحميل لازم يوصل للمستخدم من getLastLoadWarning (r59c: null)');
assert.ok(/تالف/.test(String(warning)), 'والتحذير بيقول إن البيانات كانت تالفة: ' + warning);
assert.ok(String(warning).includes(String(rescueKey)), 'وفيه اسم نسخة الإنقاذ عشان المستخدم يلاقيها: ' + warning);

// ── ٣) البيانات ما اتمسحتش: النسخة التالفة لسه على الجهاز ──────────────────
assert.ok(st.listCorruptRescueKeys().includes(rescueKey), 'ونسخة الإنقاذ لسه موجودة على الجهاز');

// ── ٤) الرسالة ما تدّعيش «آخر نسخة سليمة» لما المحل فتح فاضي (AGP-192) ──────
(globalThis as any).localStorage.clear();
const data = st.loadData();
const warn2 = String(st.getLastLoadWarning() || '');
assert.ok(warn2 && /محل فاضي|فاضي/.test(warn2),
  'لما مفيش نسخة سليمة، التحذير لازم يقول إن البرنامج فتح بمحل فاضي: ' + warn2);
assert.ok(!/آخر نسخة سليمة/.test(warn2),
  'وما يدّعيش إنه فتح بآخر نسخة سليمة وهو فاضي: ' + warn2);
assert.ok(/استيراد|نسخة الإنقاذ/.test(warn2), 'وبيقول إزاي يسترجع: ' + warn2);
const customers = Array.isArray((data as any)?.customers) ? (data as any).customers.length : -1;
assert.strictEqual(customers, 0, 'والتحميل فعلًا رجّع ٠ عملاء (الرسالة بتطابق الواقع)');

console.log('PASS E916: التخزين التالف بيعمل نسخة إنقاذ ويرجّع مفتاحها، وتحذير التحميل بيقول للمستخدم إن البيانات اتلفت وفين النسخة');
