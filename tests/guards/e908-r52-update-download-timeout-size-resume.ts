/**
 * E908 (AGP-183): تنزيل التحديث — مهلة، وسقف حجم أثناء القراءة، واستئناف.
 * العيوب على r52 (`appUpdate.ts` `downloadAndVerify`):
 *  (أ) `fetch` بلا `signal` ⇒ سيرفر معلّق = الوعد معلّق للأبد.
 *  (ب) فشل شبكة ⇒ محاولة واحدة، ومفيش `Range` ولا استئناف.
 *  (ج) الحجم بيتفحص **بعد** نزول الجسم كله: بيان ١٠٠٠ بايت بينزّل ١ ميجا ويرفض بعدها.
 * (حارس e145 موجود وبيقيس تقسيم base64 والبصمة — مش التلاتة دول.)
 */
import assert from 'node:assert';
import { setupDom } from './lib/harness';

setupDom({});
const au: any = await import('../../src/lib/appUpdate');

// ── ٠) السياسة موجودة ────────────────────────────────────────────────
assert.ok(au.downloadPolicy, 'فيه سياسة تنزيل معلَنة');
for (const k of ['totalMs', 'stallMs', 'maxAttempts']) {
  assert.ok(Number(au.downloadPolicy[k]) > 0, 'السياسة فيها ' + k);
}
assert.strictEqual(typeof au.downloadBytes, 'function', 'فيه دالة تنزيل بايتات مستقلة');

const SIZE = 1000;
const file = new Uint8Array(SIZE);
for (let i = 0; i < SIZE; i++) file[i] = (i * 7 + 3) & 0xff;
const realFetch = globalThis.fetch;

function headers(obj: Record<string, string>) {
  const map = new Map(Object.entries(obj).map(([k, v]) => [k.toLowerCase(), v]));
  return { get: (k: string) => map.get(String(k).toLowerCase()) ?? null };
}

/**
 * جسم رد مزيّف بيتقرا بس لما الكود يقرا فعلاً — بنقيس عدد السحبات عشان نثبت
 * إن الرفض حصل قبل قراءة الجسم، مش بعد ما الملف كله نزل.
 */
function fakeBody(chunks: Uint8Array[], opts: { failAfter?: boolean } = {}) {
  let pulled = 0;
  let cancelled = false;
  const body = {
    getReader() {
      return {
        async read() {
          if (pulled < chunks.length) {
            const value = chunks[pulled];
            pulled++;
            return { done: false, value };
          }
          if (opts.failAfter) throw new Error('انقطاع الشبكة');
          return { done: true, value: undefined };
        },
        async cancel() { cancelled = true; }
      };
    }
  };
  return { body, pulled: () => pulled, cancelled: () => cancelled };
}

// ── (أ) سيرفر معلّق: بترجع بمهلة، مش بتعلّق ───────────────────────────
{
  globalThis.fetch = ((_url: any, init: any) => new Promise((_res, rej) => {
    const sig = init?.signal;
    assert.ok(sig, 'الطلب لازم يتبعت بـAbortSignal — من غيره السيرفر المعلّق بيعلّق التطبيق');
    sig.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' })));
  })) as any;
  const t0 = Date.now();
  const r = await au.downloadBytes('https://example.test/app.apk', SIZE, { policy: { stallMs: 60, totalMs: 500, maxAttempts: 1 } });
  const took = Date.now() - t0;
  assert.strictEqual(r.ok, false, 'سيرفر معلّق ⇒ فشل');
  assert.ok(took < 2000, 'والفشل بيرجع بالمهلة مش بيعلّق — استغرق ' + took + 'ms');
  assert.ok(/ما وصلش أي بايت|مهلة التنزيل|فشل تنزيل/.test(String(r.reason)), 'والسبب مفهوم: ' + r.reason);
}

// ── (ج-١) الحجم المعلَن أكبر من البيان ⇒ رفض قبل قراءة أي بايت ────────
{
  let fetched = 0;
  let bodyTouched = 0;
  globalThis.fetch = (async (_url: any, init: any) => {
    fetched++;
    assert.ok(init?.signal, 'الطلب فيه signal');
    const res: any = { ok: true, status: 200, url: au.UPDATE_MANIFEST_URL.replace('latest.json', 'a.apk'), headers: headers({ 'content-length': '5000' }) };
    Object.defineProperty(res, 'body', {
      get() { bodyTouched++; return fakeBody([new Uint8Array(5000)]).body; }
    });
    return res;
  }) as any;
  const r = await au.downloadBytes('https://example.test/app.apk', SIZE, { policy: { stallMs: 500, totalMs: 2000, maxAttempts: 1 } });
  assert.strictEqual(r.ok, false, 'حجم معلَن أكبر من البيان ⇒ مرفوض');
  assert.strictEqual(fetched, 1, 'طلب واحد');
  assert.strictEqual(bodyTouched, 0, 'الجسم ما اتلمسش أصلاً — الرفض قبل التنزيل (كان بينزّل الميجا كلها وبعدين يرفض)');
  assert.ok(/أكبر من البيان/.test(String(r.reason)), 'والسبب بيقول الحجم: ' + r.reason);
}

// ── (ج-٢) جسم بيتجاوز السقف في النص ⇒ قطع فوري ────────────────────────
{
  const s = fakeBody([new Uint8Array(400), new Uint8Array(400), new Uint8Array(400), new Uint8Array(400)]);
  globalThis.fetch = (async () => ({
    ok: true, status: 200, url: au.UPDATE_MANIFEST_URL.replace('latest.json', 'a.apk'),
    headers: headers({}), body: s.body
  })) as any;
  const r = await au.downloadBytes('https://example.test/app.apk', SIZE, { policy: { stallMs: 500, totalMs: 2000, maxAttempts: 1 } });
  assert.strictEqual(r.ok, false, 'جسم أكبر من البيان ⇒ مرفوض');
  assert.ok(s.pulled() <= 3, 'القراءة اتقطعت عند تجاوز السقف — سحب ' + s.pulled() + ' من ٤ دفعات');
  assert.strictEqual(s.cancelled(), true, 'وقراءة الجسم اتلغت (مش سايبين التنزيل يكمل)');
  assert.ok(/أكبر من البيان/.test(String(r.reason)), 'والسبب بيقول الحجم: ' + r.reason);
}

// ── (ب) انقطاع في النص ⇒ استئناف بـRange من آخر بايت ──────────────────
{
  const first = fakeBody([file.slice(0, 400)], { failAfter: true });
  let call = 0;
  const ranges: (string | undefined)[] = [];
  globalThis.fetch = (async (_url: any, init: any) => {
    call++;
    ranges.push(init?.headers?.Range);
    if (call === 1) {
      return { ok: true, status: 200, url: au.UPDATE_MANIFEST_URL.replace('latest.json', 'a.apk'), headers: headers({ 'content-length': String(SIZE) }), body: first.body } as any;
    }
    return {
      ok: true, status: 206, url: au.UPDATE_MANIFEST_URL.replace('latest.json', 'a.apk'),
      headers: headers({ 'content-length': String(SIZE - 400) }),
      body: fakeBody([file.slice(400)]).body
    } as any;
  }) as any;
  const r = await au.downloadBytes('https://example.test/app.apk', SIZE, { policy: { stallMs: 500, totalMs: 3000, maxAttempts: 3 } });
  assert.strictEqual(r.ok, true, 'الاستئناف كمّل التنزيل — ' + JSON.stringify(r.reason || ''));
  assert.strictEqual(call, 2, 'محاولتان: أولى قطعت، وتانية كمّلت');
  assert.strictEqual(ranges[0], undefined, 'المحاولة الأولى بلا Range (من الأول)');
  assert.strictEqual(ranges[1], 'bytes=400-', 'والتانية بتستأنف من آخر بايت وصل — طلع: ' + ranges[1]);
  assert.strictEqual(r.resumed, true, 'والنتيجة بتقول إن التنزيل اتستأنف');
  assert.strictEqual(Buffer.from(r.bytes).equals(Buffer.from(file)), true, 'البايتات النهائية = الملف بالظبط');
}

// ── و`downloadAndVerify` لسه بتتحقق من البصمة بعد التنزيل ─────────────
{
  globalThis.fetch = (async () => ({
    ok: true, status: 200, url: au.UPDATE_MANIFEST_URL.replace('latest.json', 'a.apk'),
    headers: headers({ 'content-length': String(SIZE) }), body: fakeBody([file]).body
  })) as any;
  au.updateStorageIo.writeFile = async () => ({});
  au.updateStorageIo.appendFile = async () => ({}); // U-011 تنزيل متدفق
  au.updateStorageIo.getUri = async () => ({ uri: 'file:///data/agri-update.apk' });
  const crypto = await import('node:crypto');
  const sha = crypto.createHash('sha256').update(Buffer.from(file)).digest('hex');
  const good = await au.downloadAndVerify({ url: 'https://example.test/app.apk', size: SIZE, sha256: sha } as any);
  assert.strictEqual(good.ok, true, 'البصمة الصح ⇒ تنزيل ناجح');
  const bad = await au.downloadAndVerify({ url: 'https://example.test/app.apk', size: SIZE, sha256: 'a'.repeat(64) } as any);
  assert.strictEqual(bad.ok, false, 'البصمة الغلط ⇒ مرفوض');
  assert.ok(/بصمة/.test(String(bad.reason)), 'والسبب بيقول البصمة');
}

globalThis.fetch = realFetch;
console.log('PASS E908: التنزيل بيتقطع بمهلة سكون (مش بيعلّق)، ويرفض الحجم الزيادة قبل/في النص، ويستأنف بـRange من آخر بايت');
