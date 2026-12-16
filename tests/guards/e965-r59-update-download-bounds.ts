/**
 * E965 (AGP-183): قائم التنزيل بحدود — Content-Range · سقف المفتاح · التنضيف · الترتيب.
 *
 * العيوب المقاسة على r59d (`appUpdate.ts` = e0481185):
 *  أ) سيرفر بيرجّع 206 بمدى **معلَن ومش مطابق** كان بيتقبل، والبایتات بتتركّب
 *     فوق بعضها ⇒ ملف تالف.
 *  ب) ملف المفتاح العام: مفيش سقف قبل قراءة الجسم ⇒ ملف ٩ كيلو **مفتاح صالح
 *     الشكل** كان بيتقبل على r59d (والسقف الحالي بيرفضه بالـcontent-length).
 *  ج) ملفات التحديث (`agri-update.apk` / `agri-update-verified.apk`) بتفضل بعد
 *     النجاح والفشل، ومفيش تنضيف قبل الكتابة.
 *
 * حالة (د) تحكّم إيجابي: تنزيل سليم بينجح — **أخضر على r59d كمان**، وده مقصود:
 * الحارس مش أحمر دايمًا.
 * الحارس ده ملفي: e965-r59-update-download-bounds.ts
 */
import assert from 'node:assert';
import { setupDom } from './lib/harness';

console.log('GUARD e965 · AGP-183 · ملف: e965-r59-update-download-bounds.ts · بيقيس: حدود التنزيل والتنضيف والترتيب');
process.env.NODE_ENV = 'test';
setupDom({});
const W = () => (globalThis as any);
const au: any = await import('../../src/lib/appUpdate');
const AU_URL = String(au.UPDATE_MANIFEST_URL).replace(/[^/]*$/, 'app.apk');

const BODY = 'ABCDEFGHIJ';
const encoder = new TextEncoder();
const ops: string[] = [];

function resp(opts: { status: number; body?: string; headers?: Record<string, string>; url?: string }) {
  const bytes = encoder.encode(opts.body ?? '');
  return {
    ok: opts.status >= 200 && opts.status < 300,
    status: opts.status,
    url: opts.url || AU_URL,
    headers: { get: (k: string) => (opts.headers || {})[String(k).toLowerCase()] ?? null },
    body: {
      getReader() {
        let sent = false;
        return {
          read: async () => (sent ? { done: true, value: undefined } : (sent = true, { done: false, value: bytes })),
          cancel: async () => undefined
        };
      }
    },
    text: async () => opts.body ?? ''
  };
}

// ── أ) مدى معلَن ومش مطابق ⇒ مفيش ملف تالف ──────────────────────────────
let call = 0;
W().fetch = async (_url: string, init: any) => {
  call++;
  if (call === 1) return resp({ status: 206, body: BODY.slice(0, 5), headers: { 'content-range': 'bytes 0-4/10' } });
  if (call === 2) {
    assert.ok(String(init?.headers?.Range || '').startsWith('bytes=5-'), 'الاستئناف بيطلب من آخر بايت وصل: ' + init?.headers?.Range);
    return resp({ status: 206, body: BODY.slice(0, 5), headers: { 'content-range': 'bytes 0-4/10' } });
  }
  return resp({ status: 200, body: BODY, headers: { 'content-length': '10' } });
};
const dl = await au.downloadBytes(AU_URL, 10, { policy: { retryDelayMs: 0, maxAttempts: 3 } });
assert.strictEqual(dl.ok, true, 'التنزيل لازم ينجح بعد إعادة المحاولة: ' + (dl as any).reason);
assert.strictEqual(new TextDecoder().decode((dl as any).bytes), BODY,
  'والبايتات لازم تكون الملف الصح بالحرف (مش مدى مركّب فوق نفسه)');

// ── ب) سقف المفتاح: مفتاح **صالح الشكل** ٦٤ hex بحجم معلَن ٩٠٠٠ ─────────
const VALID_KEY = 'a'.repeat(64);
let keyInit: any = null;
W().fetch = async (_url: string, init: any) => { keyInit = init; return resp({ status: 200, body: VALID_KEY, headers: { 'content-length': String(VALID_KEY.length) } }); };
const okKey = await au.loadUpdatePublicKey();
assert.strictEqual(okKey, VALID_KEY, 'تحكّم إيجابي: مفتاح صالح ٦٤ hex بحجم صغير بيتقبل');
assert.ok(keyInit && keyInit.signal, 'وقراءة المفتاح بتمرّر AbortSignal (مهلة) — كان fetch عريان على r59d');

W().fetch = async () => resp({ status: 200, body: VALID_KEY, headers: { 'content-length': '9000' } });
const cappedKey = await au.loadUpdatePublicKey();
assert.strictEqual(cappedKey, null,
  'مفتاح صالح الشكل بحجم معلَن ٩٠٠٠ لازم يترفض بالسقف — r59d كان بيقبله');

// ── ج) التنضيف وترتيبه: تنضيف قبل الكتابة، وبعد الفشل ───────────────────
ops.length = 0;
au.updateStorageIo.deleteFile = async (p: string) => { ops.push('del:' + String(p)); return {}; };
au.updateStorageIo.writeFile = async (p: string) => { ops.push('write:' + String(p)); return {}; };
au.updateStorageIo.appendFile = async (p: string) => { ops.push('write:' + String(p)); return {}; }; // U-011 تنزيل متدفق
au.updateStorageIo.getUri = async () => ({ uri: 'file:///x' });
W().fetch = async () => resp({ status: 200, body: BODY, headers: { 'content-length': '10' } });
const badManifest = { url: AU_URL, size: 10, sha256: '0'.repeat(64) } as any;
const res = await au.downloadAndVerify(badManifest);
assert.strictEqual(res.ok, false, 'بصمة غلط ⇒ مرفوض');
assert.ok(ops.includes('del:agri-update.apk') && ops.includes('del:agri-update-verified.apk'),
  'وملفات التحديث بتتشال بعد الفشل — اللي حصل: ' + JSON.stringify(ops));
assert.strictEqual(ops[0], 'del:agri-update.apk', 'أول عملية = تنضيف agri-update.apk: ' + JSON.stringify(ops));
assert.strictEqual(ops[1], 'del:agri-update-verified.apk', 'وتانيه = تنضيف agri-update-verified.apk: ' + JSON.stringify(ops));

// ── د) تحكّم إيجابي: تنزيل سليم بينجح (أخضر على r59d كمان) ──────────────
const crypto = await import('node:crypto');
const good = crypto.createHash('sha256').update(Buffer.from(BODY)).digest('hex');
ops.length = 0;
const okRes = await au.downloadAndVerify({ url: AU_URL, size: 10, sha256: good } as any);
assert.strictEqual(okRes.ok, true, 'تنزيل سليم ببصمة صح ⇒ بينجح: ' + (okRes as any).reason);
const firstWrite = ops.findIndex(o => o.startsWith('write:'));
assert.ok(firstWrite >= 2 && ops.slice(0, 2).every(o => o.startsWith('del:')),
  'والترتيب: تنضيف الملفين **قبل** أي كتابة (تنضيف بعد الكتابة بيكسر التثبيت) — اللي حصل: ' + JSON.stringify(ops));

// ── هـ) تنضيف بعد بدء التثبيت (نقطة حقن rawInstall) ────────────────────
ops.length = 0;
au.updateInstallerIo.rawInstall = async () => ({ started: true, reason: '' });
await au.updateInstallerIo.install({ path: 'agri-update.apk', sha256: good, versionCode: 3 });
assert.ok(ops.includes('del:agri-update.apk') && ops.includes('del:agri-update-verified.apk'),
  'التثبيت بدأ ⇒ النظام نسخ الملف، فالتنضيف بيحصل — اللي حصل: ' + JSON.stringify(ops));
ops.length = 0;
au.updateInstallerIo.rawInstall = async () => ({ started: false, reason: 'الشاشة اتلغت' });
await au.updateInstallerIo.install({ path: 'agri-update.apk', sha256: good, versionCode: 3 });
assert.strictEqual(ops.length, 0, 'التثبيت ما بدأش ⇒ مفيش تنضيف (المستخدم يقدر يجرّب تاني): ' + JSON.stringify(ops));

console.log('PASS E965: مدى مش مطابق ما بيركّبش ملف تالف · مفتاح ٩ك مرفوض بالسقف · تنضيف قبل الكتابة وبعد الفشل وبعد بدء التثبيت · والتنزيل السليم بينجح');
