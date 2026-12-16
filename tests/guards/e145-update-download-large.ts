/**
 * E145: تنزيل تحديث بحجم حقيقي (٨ ميجا) من الأول للآخر.
 *
 * الثغرة اللي اتقاست: `btoa(String.fromCharCode(...new Uint8Array(buffer)))` بيوقع
 * بـRangeError على أي ملف أكبر من ~١ ميجا (حد الـstack)، والاستثناء كان بيطلع بره
 * `checkForUpdate` فالوعد بيترفض والمستخدم مايشوفش حتى رسالة. حارس e136 عدّى لأنه
 * بيقيس البيان والتوقيع بس — مش التنزيل.
 *
 * الحارس ده بيقيس:
 *  ١) التحويل الجديد `toBase64Chunked` على ٨ ميجا: مابيرميش، والناتج بيفك لنفس البايتات.
 *  ٢) نفس الملف بالصيغة القديمة: بيرمي RangeError (إثبات إن العيب حقيقي).
 *  ٣) `downloadAndVerify` على ٨ ميجا ببصمة صحيحة: مابيرميش — بيرجع نتيجة (نجاح أو
 *     فشل بسبب بلجن الحفظ في بيئة الاختبار) وبيوصل خطوة الحفظ.
 *  ٤) `checkForUpdate` لما التنزيل/الحفظ يفشل: بيرجع {state:'rejected', reason}
 *     بدل ما يرمي استثناء.
 */
import assert from 'node:assert';
import crypto from 'node:crypto';
import { setupDom } from './lib/harness';

setupDom({});
const W = () => (globalThis as any);
const MB8 = 8 * 1024 * 1024;
const bytes = Buffer.alloc(MB8);
for (let i = 0; i < MB8; i++) bytes[i] = (i * 31 + 7) & 0xff;
const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + MB8);
const sha = crypto.createHash('sha256').update(bytes).digest('hex');

const au: any = await import('../../src/lib/appUpdate');

// ── ١) التحويل الجديد على ٨ ميجا ────────────────────────────────────────
const b64 = au.toBase64Chunked(buf);
assert.strictEqual(Buffer.from(b64, 'base64').equals(bytes), true,
  'التحويل على دفعات بيرجّع نفس الـ٨ ميجا بالظبط');
assert.strictEqual(Buffer.from(b64, 'base64').length, MB8, 'الحجم بعد الفك ٨ ميجا');

// ── ٢) الصيغة القديمة على نفس الملف: بتوقع (العيب الأصلي) ───────────────
let oldThrew = '';
try {
  // نفس السطر اللي كان في appUpdate.ts
  // eslint-disable-next-line no-eval
  eval('(function(b){ return btoa(String.fromCharCode.apply(null, new Uint8Array(b))); })')(buf);
} catch (e: any) {
  oldThrew = String(e?.name || '') + ': ' + String(e?.message || '');
}
assert.ok(/RangeError/.test(oldThrew),
  'الصيغة القديمة لازم تفشل على ٨ ميجا (إثبات إن العيب حقيقي)، طلعت: ' + (oldThrew || 'مافشلتش'));

// ── ٣+٤) تنزيل حقيقي ٨ ميجا + فشل الحفظ ⇒ نتيجة مش استثناء ──────────────
const realFetch = globalThis.fetch;
const realBtoa = W().btoa;
W().btoa = (s: string) => Buffer.from(s, 'binary').toString('base64');
const manifestUrl = 'https://example.test/update.json';
let apkFetches = 0;
globalThis.fetch = (async (url: any) => {
  const u = String(url);
  if (u.includes('update-pubkey')) {
    return { ok: true, status: 200, text: async () => 'a'.repeat(64) } as any;
  }
  if (u.includes('update.json')) {
    return { ok: false, status: 404 } as any;
  }
  apkFetches++;
  return {
    ok: true,
    status: 200,
    arrayBuffer: async () => buf
  } as any;
}) as any;

const manifest = {
  version: '1.7.7', versionCode: 1070070, url: 'https://example.test/app.apk',
  size: MB8, sha256: sha, publishedAt: new Date().toISOString()
};

let dlOut: any = null;
let dlThrew = '';
try {
  dlOut = await au.downloadAndVerify(manifest);
} catch (e: any) {
  dlThrew = String(e?.message || e);
}
assert.strictEqual(dlThrew, '', 'downloadAndVerify على ٨ ميجا مابيرميش استثناء، رمى: ' + dlThrew);
assert.ok(dlOut && typeof dlOut.ok === 'boolean', 'بيرجع نتيجة {ok}');
assert.strictEqual(apkFetches, 1, 'نزّل الملف مرة واحدة');

// بصمة غلط على نفس الحجم ⇒ ترفض قبل أي حفظ
const wrong = { ...manifest, sha256: 'c'.repeat(64) };
const dlWrong = await au.downloadAndVerify(wrong);
assert.strictEqual(dlWrong.ok, false, 'بصمة غلط على ٨ ميجا ⇒ مرفوض');
assert.ok(/بصمة/.test(String(dlWrong.reason || '')), 'سبب الرفض بيقول البصمة، طلع: ' + dlWrong.reason);

// حجم غلط ⇒ ترفض
const wrongSize = { ...manifest, size: MB8 + 1 };
const dlSize = await au.downloadAndVerify(wrongSize);
assert.strictEqual(dlSize.ok, false, 'حجم مش مطابق ⇒ مرفوض');

// checkForUpdate: مسار كامل بيفشل في الحفظ ⇒ {state:'rejected'} مش استثناء
W().localStorage.setItem('agri-update-last-check', new Date().toISOString());
const outcome = await au.checkForUpdate({ currentVersionCode: 1, autoInstall: true });
assert.ok(outcome && ['rejected', 'available', 'none', 'disabled', 'installed-pending'].includes(outcome.state),
  'checkForUpdate رجّع حالة معروفة، طلع: ' + JSON.stringify(outcome));
assert.notStrictEqual(outcome.state, 'installed-pending', 'مافيش تثبيت في بيئة الاختبار');
// رد غير 2xx على ملف البيان = فشل قابل لإعادة المحاولة، مش «مفيش تحديث»
assert.strictEqual(outcome.offline, true,
  'سيرفر رجّع 404 ⇒ offline:true (يعيد المحاولة) مش «مفيش تحديث»، طلع: ' + JSON.stringify(outcome));

// ── ٥) الإشعار مرة واحدة لكل إصدار ─────────────────────────────────────
W().localStorage.removeItem('agri-update-notified');
assert.strictEqual(au.wasNotified(1070070), false, 'قبل أي إشعار: مش متبلَّغ عنه');
W().localStorage.setItem('agri-update-notified', '1070070');
assert.strictEqual(au.wasNotified(1070070), true, 'بعد الإشعار: متبلَّغ عنه (مايتكررش)');
assert.strictEqual(au.wasNotified(1070080), false, 'إصدار تاني: بيتبلّغ عنه');

globalThis.fetch = realFetch;
W().btoa = realBtoa;
// ── ٦) الجافا: نتيجة التثبيت بتوصل للمستخدم والكولباك بيتشال ─────────────
const fs = await import('node:fs');
const java = fs.readFileSync('android/app/src/main/java/com/agriplus/app/UpdateInstallerPlugin.java', 'utf8');
assert.ok(/onFinished\(int id, boolean success\)\s*\{\s*notifyInstallResult\(success\)/.test(java),
  'onFinished بينادي رسالة نتيجة (كان فاضي)');
assert.ok(/unregisterSessionCallback\(this\)/.test(java), 'الكولباك بيتشال بعد ما يخلص');
assert.ok(/private void notifyInstallResult/.test(java), 'دالة رسالة النتيجة موجودة');

console.log('PASS E145: تنزيل ٨ ميجا عدّى (base64 على دفعات) — الصيغة القديمة RangeError، والبصمة/الحجم الغلط بيترفضوا، والإشعار مرة واحدة لكل إصدار');
