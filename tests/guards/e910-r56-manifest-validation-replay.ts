/**
 * E910 (AGP-184): ثغرات تحقق البيان وإعادة التشغيل.
 *
 * العيب على r56 — كله سلوكي، مش وجود دالة:
 *  - `publishedAt` ما كانش بيتفحص: بيان بلا تاريخ نشر أو بتاريخ ٢٠٩٩ كان بيتقبل.
 *  - مفيش ترتيب بين النشر والانتهاء، ومفيش سقف لنافذة الصلاحية (بيان صالح سنين).
 *  - مفيش ربط بين `version` و`versionCode` (نسخة 1.9.9 برقم 1.7.50).
 *  - الحجم بلا حدود (٨ جيجا أو ١٠ بايت).
 *  - **إعادة التشغيل**: بيان قديم موقّع (أعلى من المثبَّت) كان بيتقبل ⇒ رجوع
 *    لإصدار فيه ثغرة معروفة ببيان أصلي موقّع.
 *
 * الحارس بيقيس البوابة على بيان **موقّع فعلاً** بمفتاح Ed25519 حقيقي — يعني أي
 * رفض سببه الفحص المطلوب، مش التوقيع.
 */
import assert from 'node:assert';
import crypto from 'node:crypto';
import * as ed from '@noble/ed25519';
import { setupDom } from './lib/harness';

setupDom({});
const au: any = await import('../../src/lib/appUpdate');
const { canonicalPayload } = au;

const priv = crypto.randomBytes(32);
const pub = await ed.getPublicKeyAsync(priv);
const pubkeyHex = Buffer.from(pub).toString('hex');

const APK = new Uint8Array(4096);
for (let i = 0; i < APK.length; i++) APK[i] = (i * 13 + 5) & 0xff;
const sha = crypto.createHash('sha256').update(Buffer.from(APK)).digest('hex');

const NOW = new Date('2026-12-15T10:00:00Z');
const APK_URL = 'https://abdelazeem2024.github.io/Agri-plus-updates-/android/agri-plus-1.7.50.apk';

function base(over: Record<string, any> = {}) {
  return {
    product: 'agri-plus',
    platform: 'android',
    version: '1.7.50',
    versionCode: 1070500,
    publishedAt: '2026-12-10T00:00:00Z',
    expiresAt: '2027-03-01T00:00:00Z',
    url: APK_URL,
    size: APK.length,
    sha256: sha,
    ...over
  };
}

async function signed(m: Record<string, any>) {
  const sig = await ed.signAsync(new TextEncoder().encode(canonicalPayload(m as any)), priv);
  return { ...m, signature: Buffer.from(sig).toString('base64') };
}

async function gate(m: Record<string, any>, ctx: Record<string, any> = {}) {
  return au.verifyUpdateManifest(await signed(m), pubkeyHex, {
    currentVersionCode: 1070000,
    manifestUrl: au.UPDATE_MANIFEST_URL,
    now: NOW,
    ...ctx
  });
}

async function mustReject(label: string, m: Record<string, any>) {
  const r = await gate(m);
  assert.strictEqual(r.ok, false, `البوابة لازم ترفض: ${label} — قبلت البيان`);
}

// ── ٠) الأساس: بيان سليم بيعدّي ───────────────────────────────────────
const good = await gate(base());
assert.strictEqual(good.ok, true, 'البيان السليم لازم يعدّي — رُفض بـ: ' + good.reason);

// ── ١) تاريخ النشر ───────────────────────────────────────────────────
await mustReject('بيان بلا تاريخ نشر', base({ publishedAt: '' }));
await mustReject('تاريخ نشر مش صالح', base({ publishedAt: 'مش-تاريخ' }));
await mustReject('تاريخ نشر في المستقبل البعيد', base({ publishedAt: '2099-01-01T00:00:00Z' }));

// ── ٢) ترتيب التواريخ ونافذة الصلاحية ────────────────────────────────
await mustReject('انتهاء قبل النشر', base({ publishedAt: '2026-12-10T00:00:00Z', expiresAt: '2026-12-01T00:00:00Z' }));
await mustReject('صلاحية ٥ سنين (إعادة تشغيل مفتوحة)',
  base({ publishedAt: '2026-12-10T00:00:00Z', expiresAt: '2031-12-10T00:00:00Z' }));

// ── ٣) تطابق النسخة مع رقمها ─────────────────────────────────────────
await mustReject('نسخة 1.9.9 برقم إصدار 1.7.50', base({ version: '1.9.9', versionCode: 1070500 }));
await mustReject('نسخة 1.7.50 برقم 9999999', base({ version: '1.7.50', versionCode: 9999999 }));

// ── ٤) حدود الحجم ────────────────────────────────────────────────────
await mustReject('حجم ٨ جيجا', base({ size: 8 * 1024 * 1024 * 1024 }));
await mustReject('حجم ١٠ بايت', base({ size: 10 }));

// ── ٥) التوقيع لسه هو الشرط: بيان متلاعب فيه مايتقبلش ────────────────
const tampered = await signed(base());
tampered.size = tampered.size + 1;
const bad = await au.verifyUpdateManifest(tampered, pubkeyHex, {
  currentVersionCode: 1070000, manifestUrl: au.UPDATE_MANIFEST_URL, now: NOW
});
assert.strictEqual(bad.ok, false, 'تغيير أي حقل بعد التوقيع ⇒ مرفوض');

// ── ٦) إعادة التشغيل: بيان قديم موقّع بعد ما شفنا أحدث منه ────────────
{
  let current = await signed(base({ version: '1.8.0', versionCode: 1080000 }));
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: any) => {
    const u = String(url);
    if (u.includes('update-pubkey')) return { ok: true, status: 200, text: async () => pubkeyHex } as any;
    return {
      ok: true, status: 200, url: au.UPDATE_MANIFEST_URL,
      headers: { get: () => null },
      text: async () => JSON.stringify(current)
    } as any;
  }) as any;

  (globalThis as any).localStorage.clear();
  const first = await au.checkForUpdate({ currentVersionCode: 1070000, now: NOW });
  assert.strictEqual(first.state, 'available', 'أول بيان (1.8.0) لازم يبقى متاح — طلع: ' + JSON.stringify(first));

  // نفس الجهاز، نفس المفتاح، بس بيان أقدم كان اتشاف قبل كده
  current = await signed(base({ version: '1.7.50', versionCode: 1070500 }));
  const replay = await au.checkForUpdate({ currentVersionCode: 1070000, now: NOW });
  assert.strictEqual(replay.state, 'rejected',
    'بيان أقدم من آخر إصدار معروف ⇒ إعادة تشغيل مرفوضة — طلع: ' + JSON.stringify(replay));
  assert.ok(/إعادة تشغيل|أقدم/.test(String(replay.reason)), 'والسبب بيقول إعادة تشغيل: ' + replay.reason);

  globalThis.fetch = realFetch;
}

// ── ٧) البيان المعلّق: مهلة بدل تعليق ────────────────────────────────
{
  if (au.manifestPolicy) au.manifestPolicy.timeoutMs = 120;
  const realFetch = globalThis.fetch;
  globalThis.fetch = ((url: any, init: any) => {
    const u = String(url);
    // مفتاح التوقيع بيتقرا عادي؛ البيان هو اللي معلّق
    if (u.includes('update-pubkey')) return Promise.resolve({ ok: true, status: 200, text: async () => pubkeyHex } as any);
    return new Promise((_res, rej) => {
      const sig = init?.signal;
      assert.ok(sig, 'قراءة البيان لازم تكون بـAbortSignal');
      sig.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' })));
    });
  }) as any;
  const t0 = Date.now();
  const hung = await au.checkForUpdate({ currentVersionCode: 1070000, now: NOW });
  const took = Date.now() - t0;
  globalThis.fetch = realFetch;
  assert.ok(took < 3000, 'البيان المعلّق بيرجع بمهلة مش بيعلّق — استغرق ' + took + 'ms');
  assert.strictEqual(hung.state, 'none', 'ومفيش تحديث معلَن من بيان ماوصلش');
  assert.strictEqual(hung.offline, true, 'والمحاولة بتتحسب offline (تتعاد) — ' + JSON.stringify(hung));
}

console.log('PASS E910: البيان بيرفض تاريخ نشر ناقص/مستقبلي، ونافذة صلاحية مفتوحة، ونسخة مش مطابقة لرقمها، وأحجام مستحيلة، وبيان قديم معاد تشغيله');
