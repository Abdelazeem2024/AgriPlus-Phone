/**
 * E137: جدولة فحص التحديث — محاولة فاشلة مش فحص ناجح.
 *
 * المالك طلب إن التحديث يظهر حتى لو الجهاز قعد شهور، فالتطبيق بيفحص عند الفتح
 * وكل ٦ ساعات وهو مفتوح، وforce بيختصر انتظار اليوم بس ما بيخترقش backoff
 * ولا الفاصل الأدنى ٦ ساعات (U-081). والحارس ده بيقيس الجدولة نفسها:
 *  - أول فحص ⇒ بيتنفّذ وبيتسجّل.
 *  - فحص تاني في نفس اليوم ⇒ بيتخطى (مش بيضرب السيرفر كل فتحة).
 *  - محاولة من غير نت ⇒ **مابتتسجّلش** فحص ناجح، وتدخل backoff ساعة.
 *  - رجوع الاتصال (force) داخل backoff/الفاصل الأدنى ⇒ محجوب، وبعدهما بيتنفّذ.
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
// النت رجع بعد ثانيتين: U-081 force ما بيخترقش backoff
nextOutcome = { state: 'none', reason: 'مفيش بيان تحديث (404)' };
const callsBeforeForce = calls;
r = await runUpdateCheckWithSchedule({ currentVersionCode: 1070060, now: new Date(NOW.getTime() + 2000), force: true, check, notify });
assert.strictEqual(r.outcome, null, 'force داخل backoff محجوب (U-081)');
assert.strictEqual(r.marked, false, 'والمحاولة المحجوبة ماتسجّلتش');
assert.strictEqual(calls, callsBeforeForce, 'ومفيش طلب إضافي للسيرفر');
// بعد انتهاء backoff (ساعة) المحاولة بتمشي وبتتسجّل
r = await runUpdateCheckWithSchedule({ currentVersionCode: 1070060, now: new Date(NOW.getTime() + 61 * 60 * 1000), force: true, check, notify });
assert.strictEqual(r.marked, true, 'بعد انتهاء backoff، المحاولة اتسجّلت (مفيش تحديث حالياً)');
assert.strictEqual(shouldCheckToday(new Date(NOW.getTime() + 62 * 60 * 1000)), false, 'وبعدها الفحص العادي مستحق بكرة');

// ── ٥) force بيختصر اليوم بعد الفاصل الأدنى بس ──────────────────────────
const before = calls;
nextOutcome = { state: 'available', manifest };
notified.length = 0;
r = await runUpdateCheckWithSchedule({ currentVersionCode: 1070060, now: new Date(NOW.getTime() + 62 * 60 * 1000), force: true, check, notify });
assert.strictEqual(r.outcome, null, 'force داخل الفاصل الأدنى ٦ ساعات محجوب (U-081)');
assert.strictEqual(calls, before, 'ومفيش طلب إضافي للسيرفر');
r = await runUpdateCheckWithSchedule({ currentVersionCode: 1070060, now: new Date(NOW.getTime() + (61 + 361) * 60 * 1000), force: true, check, notify });
assert.strictEqual(calls, before + 1, 'force بعد الفاصل الأدنى بينادي السيرفر حتى لو النهارده اتفحص');
assert.deepStrictEqual(notified, [1080000], 'وبيبلّغ');

// ── ٦) الإصدار المرفوض مايتكررش ────────────────────────────────────────
dismissVersion(1080000);
assert.strictEqual(wasDismissed(1080000), true, 'الإصدار اتسجّل إن المستخدم رفضه');
notified.length = 0;
const muchLater = new Date(NOW.getTime() + 30 * 24 * 60 * 60 * 1000);
r = await runUpdateCheckWithSchedule({ currentVersionCode: 1070060, now: muchLater, force: true, check, notify });
assert.strictEqual(r.marked, true, 'الفحص بيحصل عادي');
assert.deepStrictEqual(notified, [], 'بس مفيش إشعار تاني لنفس الإصدار اللي اترفض');

console.log('PASS E137: الفحص بيتسجّل بعد محاولة وصلت للسيرفر بس (المحاولة الفاشلة تدخل backoff متصاعد)، وforce محجوب داخل backoff والفاصل الأدنى ٦ ساعات (U-081) وبيختصر اليوم بعدهما، ورفض الإصدار مقاس');
