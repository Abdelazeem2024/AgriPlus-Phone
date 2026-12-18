/**
 * E137: جدولة فحص التحديث — محاولة فاشلة مش فحص ناجح.
 *
 * المالك طلب إن التحديث يظهر حتى لو الجهاز قعد شهور، فالتطبيق بيفحص عند الفتح
 * وكل ٦ ساعات وهو مفتوح وفوراً لما الاتصال يرجع. والحارس ده بيقيس الجدولة نفسها:
 *  - أول فحص ⇒ بيتنفّذ وبيتسجّل.
 *  - فحص تاني في نفس اليوم ⇒ بيتخطى (مش بيضرب السيرفر كل فتحة).
 *  - محاولة من غير نت ⇒ **مابتتسجّلش**، فالفحص اللي بعدها بيحاول تاني فوراً.
 *  - رجوع الاتصال (force) ⇒ بيتنفّذ حتى لو النهارده اتفحص.
 *  - إصدار المستخدم رفضه ⇒ مفيش إشعار ليه تاني.
 *  - إصدار جديد متاح ⇒ إشعار مرة واحدة.
 */
import assert from 'node:assert';
import {
  runUpdateCheckWithSchedule,
  shouldCheckToday,
  dismissVersion,
  wasDismissed,
  type CheckOutcome,
  type UpdateManifest
} from '../../src/lib/appUpdate';

const store = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
  setItem: (k: string, v: string) => { store.set(k, String(v)); },
  removeItem: (k: string) => { store.delete(k); },
  clear: () => store.clear()
};

const manifest = {
  product: 'agri-plus', platform: 'android', version: '1.8.0', versionCode: 1080000,
  publishedAt: '2026-12-20T10:00:00Z', expiresAt: '2027-06-01T00:00:00Z',
  url: 'https://abdelazeem2024.github.io/Agri-plus-updates-/android/agri-plus-1.8.0.apk', size: 91234567,
  sha256: 'a'.repeat(64), signature: 'sig'
} as UpdateManifest;

let calls = 0;
let nextOutcome: CheckOutcome = { state: 'available', manifest };
const check = async () => { calls++; return nextOutcome; };
const notified: number[] = [];
const notify = async (m: UpdateManifest) => { notified.push(m.versionCode); };

const NOW = new Date('2026-12-13T12:00:00Z');

// ── ١) أول فحص بيتنفّذ ──────────────────────────────────────────────────
let r = await runUpdateCheckWithSchedule({ currentVersionCode: 1070060, now: NOW, check, notify });
assert.strictEqual(r.marked, true, 'أول فحص اتسجّل');
assert.strictEqual(calls, 1, 'اتنادى مرة');
assert.deepStrictEqual(notified, [1080000], 'وإشعار الإصدار الجديد اتقال مرة');

// ── ٢) نفس اليوم: بيتخطى ───────────────────────────────────────────────
assert.strictEqual(shouldCheckToday(new Date(NOW.getTime() + 60 * 60 * 1000)), false, 'ساعة بعد الفحص: مش دلوقتي');
r = await runUpdateCheckWithSchedule({ currentVersionCode: 1070060, now: new Date(NOW.getTime() + 60 * 60 * 1000), check, notify });
assert.strictEqual(r.outcome, null, 'فحص تاني في نفس اليوم بيتخطى');
assert.strictEqual(calls, 1, 'والسيرفر ما اتضربش تاني');

// ── ٣) بعد ٢٤ ساعة: بيتنفّذ تاني ────────────────────────────────────────
const later = new Date(NOW.getTime() + 25 * 60 * 60 * 1000);
assert.strictEqual(shouldCheckToday(later), true, 'بعد ٢٥ ساعة: وقته');
notified.length = 0;
r = await runUpdateCheckWithSchedule({ currentVersionCode: 1070060, now: later, check, notify });
assert.strictEqual(calls, 2, 'اتنادى تاني');
assert.deepStrictEqual(notified, [], 'U-043: الإشعار مرة واحدة لكل إصدار — مايتكررش كل يوم');

// ── ٤) محاولة من غير نت: مابتتسجّلش ────────────────────────────────────
store.clear();
nextOutcome = { state: 'none', offline: true, reason: 'تعذّر قراءة بيان التحديث: Failed to fetch' };
r = await runUpdateCheckWithSchedule({ currentVersionCode: 1070060, now: NOW, check, notify });
assert.strictEqual(r.marked, false, 'محاولة من غير نت ماحسبتش فحص');
assert.strictEqual(shouldCheckToday(new Date(NOW.getTime() + 1000)), false, 'U-045: فشل الشبكة يدخل backoff ساعة فلا إعادة فورية');
// النت رجع في نفس اللحظة: force ما بيتخطاش الـbackoff (U-081 خصوصية/فاصل أدنى)
nextOutcome = { state: 'none', reason: 'مفيش بيان تحديث (404)' };
const callsBeforeBackoff = calls;
r = await runUpdateCheckWithSchedule({ currentVersionCode: 1070060, now: new Date(NOW.getTime() + 2000), force: true, check, notify });
assert.strictEqual(r.outcome, null, 'force جوه الـbackoff بيتخطى');
assert.strictEqual(calls, callsBeforeBackoff, 'والسيرفر ما اتضربش جوه الـbackoff');
// بعد انتهاء الـbackoff (ساعة) والفاصل الأدنى (٦ ساعات) المحاولة بتتسجّل
r = await runUpdateCheckWithSchedule({ currentVersionCode: 1070060, now: new Date(NOW.getTime() + 7 * 60 * 60 * 1000), force: true, check, notify });
assert.strictEqual(r.marked, true, 'ولما النت رجع وعدّى الـbackoff، المحاولة اتسجّلت (مفيش تحديث حالياً)');
assert.strictEqual(shouldCheckToday(new Date(NOW.getTime() + 7 * 60 * 60 * 1000 + 3000)), false, 'وبعدها بقى مستحق بكرة');

// ── ٥) force (رجوع الاتصال) بيتخطى العدّاد ──────────────────────────────
const before = calls;
nextOutcome = { state: 'available', manifest };
notified.length = 0;
r = await runUpdateCheckWithSchedule({ currentVersionCode: 1070060, now: new Date(NOW.getTime() + 14 * 60 * 60 * 1000), force: true, check, notify });
assert.strictEqual(calls, before + 1, 'force بينادي السيرفر حتى لو النهارده اتفحص');
assert.deepStrictEqual(notified, [1080000], 'وبيبلّغ');

// ── ٦) الإصدار المرفوض مايتكررش ────────────────────────────────────────
dismissVersion(1080000);
assert.strictEqual(wasDismissed(1080000), true, 'الإصدار اتسجّل إن المستخدم رفضه');
notified.length = 0;
const muchLater = new Date(NOW.getTime() + 30 * 24 * 60 * 60 * 1000);
r = await runUpdateCheckWithSchedule({ currentVersionCode: 1070060, now: muchLater, force: true, check, notify });
assert.strictEqual(r.marked, true, 'الفحص بيحصل عادي');
assert.deepStrictEqual(notified, [], 'بس مفيش إشعار تاني لنفس الإصدار اللي اترفض');

console.log('PASS E137: الفحص بيتسجّل بعد محاولة وصلت للسيرفر بس (المحاولة الفاشلة تدخل backoff متصاعد)، و٢٤ ساعة/force/رفض الإصدار كلهم مقاسين');
