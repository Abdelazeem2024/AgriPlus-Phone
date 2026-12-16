/** E974: إغلاق كودي محلي لبنود B7 — بلا مفتاح عام حقيقي وبلا بيان منشور وبلا جهاز.
 *  يثبت وجه الكود فقط؛ U-001/U-013 وقبول B7 الموحّد يفضلوا بلا ✓ لحد بيان 200
 *  بمفتاح المالك العام وتثبيت على جهاز حقيقي API 23–27. */
import assert from 'node:assert';
import crypto from 'node:crypto';
import fs from 'node:fs';
import * as ed from '@noble/ed25519';
import { setupDom } from './lib/harness';

setupDom({});
const au: any = await import('../../src/lib/appUpdate');
const us: any = await import('../../src/lib/updateSafety');
const read = (p: string) => fs.readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const ls: any = (globalThis as any).localStorage;
const NOW = new Date('2026-12-16T10:00:00Z');

const priv = crypto.randomBytes(32);
const pubkeyHex = Buffer.from(await ed.getPublicKeyAsync(priv)).toString('hex');
const APK = new Uint8Array(4096);
for (let i = 0; i < APK.length; i++) APK[i] = (i * 11 + 3) & 0xff;
const sha = crypto.createHash('sha256').update(Buffer.from(APK)).digest('hex');
const base = (over: any = {}) => ({
  product: 'agri-plus', platform: 'android', version: '1.7.50', versionCode: 1070500,
  publishedAt: '2026-12-10T00:00:00Z', expiresAt: '2027-03-01T00:00:00Z',
  url: 'https://abdelazeem2024.github.io/Agri-plus-updates-/android/agri-plus-1.7.50.apk',
  size: APK.length, sha256: sha, ...over
});
async function signed(m: any) {
  const sig = await ed.signAsync(new TextEncoder().encode(au.canonicalPayload(m)), priv);
  return { ...m, signature: Buffer.from(sig).toString('base64') };
}
const gate = async (m: any, ctx: any = {}) => au.verifyUpdateManifest(await signed(m), pubkeyHex, {
  currentVersionCode: 1070000, manifestUrl: au.UPDATE_MANIFEST_URL, now: NOW, ...ctx
});

// U-012: صرامة بيان — أنواع/حقول/روابط/تواريخ/توقيع/استبدال نفس الرقم
assert.strictEqual((await gate(base())).ok, true, 'بيان سليم يعدّي');
for (const [label, m] of [
  ['حجم كسري', base({ size: 4096.5 })],
  ['حجم كنص', base({ size: '4096' })],
  ['حقل زائد', { ...base(), note: 'x' }],
  ['رابط query تتبّع', base({ url: base().url + '?device=abc' })],
  ['رابط credentials', base({ url: 'https://u:p@abdelazeem2024.github.io/Agri-plus-updates-/android/a.apk' })],
  ['مش apk', base({ url: base().url.replace('.apk', '.zip') })],
  ['تاريخ بلا Z', base({ publishedAt: '2026-12-10 00:00:00' })],
  ['سطر جديد في حقل', base({ version: '1.7.50\nx' })],
] as any[]) assert.strictEqual((await gate(m)).ok, false, 'يرفض: ' + label);
{
  const bad = await signed(base()); bad.signature = Buffer.from(new Uint8Array(32)).toString('base64');
  assert.strictEqual((await au.verifyUpdateManifest(bad, pubkeyHex, {
    currentVersionCode: 1070000, manifestUrl: au.UPDATE_MANIFEST_URL, now: NOW })).ok, false, 'توقيع قصير مرفوض');
  const swapped = await gate(base(), { highestSeen: 1070500, lastSeen: { versionCode: 1070500, sha256: '0'.repeat(64) } });
  assert.strictEqual(swapped.ok, false, 'نفس الرقم ببصمة مختلفة = استبدال مرفوض');
  assert.strictEqual((await gate(base(), { highestSeen: 1070500, lastSeen: { versionCode: 1070500, sha256: sha } })).ok, true, 'نفس البيان تاني مقبول');
}

// U-001 وجه الكود: بلا مفتاح عام القناة مقفولة، و404 حالة صريحة مش «مفيش تحديث»
{
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => ({ ok: false, status: 404, headers: { get: () => null }, text: async () => '' })) as any;
  const disabled = await au.checkForUpdate({ currentVersionCode: 1070000, now: NOW });
  assert.strictEqual(disabled.state, 'disabled', 'بلا مفتاح عام: مقفولة بأمان');
  globalThis.fetch = (async (url: any) => String(url).includes('update-pubkey')
    ? { ok: true, status: 200, headers: { get: () => null }, text: async () => pubkeyHex }
    : { ok: false, status: 404, headers: { get: () => null }, text: async () => '' }) as any;
  const notFound = await au.checkForUpdate({ currentVersionCode: 1070000, now: NOW });
  assert.strictEqual(notFound.state, 'manifest-404', '404 صريح');
  assert.strictEqual(notFound.httpStatus, 404);
  globalThis.fetch = realFetch;
}

// U-011/U-081: تنزيل — تقدّم، خصوصية الطلب، 416 يبدأ من صفر، Content-Range كلي غلط يرفض
{
  const realFetch = globalThis.fetch;
  const inits: any[] = []; const progress: number[] = []; let call = 0;
  const hdrs = (o: any) => ({ get: (k: string) => o[String(k).toLowerCase()] ?? null });
  globalThis.fetch = (async (_u: any, init: any) => {
    inits.push(init); call++;
    if (call === 1) return { ok: true, status: 200, url: base().url, headers: hdrs({}),
      body: { getReader: () => { let n = 0; return { read: async () => {
        if (n++ === 0) return { done: false, value: APK.subarray(0, 1000) };
        throw new Error('قطع'); }, cancel: async () => {} }; } } } as any;
    if (call === 2) return { ok: false, status: 416, url: base().url, headers: hdrs({}) } as any;
    return { ok: true, status: 200, url: base().url, headers: hdrs({ 'content-length': String(APK.length) }),
      arrayBuffer: async () => APK.buffer.slice(APK.byteOffset, APK.byteOffset + APK.byteLength) } as any;
  }) as any;
  const dl = await au.downloadBytes(base().url, APK.length, {
    policy: { retryDelayMs: 1, maxRetryDelayMs: 2, stallMs: 5000, totalMs: 10000 },
    onProgress: (got: number) => progress.push(got)
  });
  assert.strictEqual(dl.ok, true, '416 ثم بداية نظيفة تنجح: ' + JSON.stringify(dl));
  assert.ok(progress.includes(1000), 'تقدّم معروض أثناء التنزيل');
  assert.ok(inits.every(i => i.credentials === 'omit' && i.referrerPolicy === 'no-referrer'), 'طلبات بلا cookies/referrer');
  assert.ok(!JSON.stringify(inits.map(i => i.headers)).match(/device|shop|machine|license/i), 'لا معرّفات محل/جهاز');

  let c2 = 0;
  globalThis.fetch = (async () => {
    c2++;
    if (c2 === 1) return { ok: true, status: 200, url: base().url, headers: hdrs({}),
      body: { getReader: () => { let n = 0; return { read: async () => {
        if (n++ === 0) return { done: false, value: APK.subarray(0, 500) };
        throw new Error('قطع'); }, cancel: async () => {} }; } } } as any;
    return { ok: true, status: 206, url: base().url,
      headers: hdrs({ 'content-range': `bytes 500-${APK.length - 1}/${APK.length + 9}` }),
      arrayBuffer: async () => new ArrayBuffer(0) } as any;
  }) as any;
  const badRange = await au.downloadBytes(base().url, APK.length, {
    policy: { retryDelayMs: 1, maxRetryDelayMs: 2, stallMs: 5000, totalMs: 10000 } });
  assert.strictEqual(badRange.ok, false, 'Content-Range بحجم كلي مختلف عن البيان مرفوض');
  globalThis.fetch = realFetch;
}

// U-044: إعادة استخدام ملف متحقَّق بلا تنزيل تاني، وبصمة مختلفة تعيد التنزيل
{
  ls.clear();
  const manifest = await signed(base());
  const files = new Map<string, string>();
  au.updateStorageIo.writeFile = async (p: string, d: string) => { files.set(p, d); return {}; };
  // U-011: التنزيل بقى متدفقاً بـappendFile — المحاكاة بتجمع القطع
  au.updateStorageIo.appendFile = async (p: string, d: string) => { files.set(p, (files.get(p) || '') + d); return {}; };
  au.updateStorageIo.readFile = async (p: string) => ({ data: files.get(p) || '' });
  au.updateStorageIo.getUri = async (p: string) => ({ uri: 'file:///data/' + p });
  au.updateStorageIo.deleteFile = async (p: string) => { files.delete(p); };
  let apkFetches = 0; const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => { apkFetches++; return { ok: true, status: 200, url: manifest.url,
    headers: { get: () => String(APK.length) },
    arrayBuffer: async () => APK.buffer.slice(APK.byteOffset, APK.byteOffset + APK.byteLength) } as any; }) as any;
  assert.strictEqual((await au.downloadAndVerify(manifest)).ok, true);
  assert.strictEqual((await au.downloadAndVerify(manifest)).ok, true, 'إعادة محاولة تنجح من الملف المتحقق');
  assert.strictEqual(apkFetches, 1, 'تنزيل واحد بس — التانية إعادة استخدام');
  files.set('agri-update.apk', Buffer.from(new Uint8Array(APK.length)).toString('base64'));
  assert.strictEqual((await au.downloadAndVerify(manifest)).ok, true);
  assert.strictEqual(apkFetches, 2, 'ملف متلاعب فيه ⇒ تنزيل جديد مش استخدام أعمى');
  globalThis.fetch = realFetch;
}

// U-043/U-045: إشعار مرة واحدة بس لو اتعرض، لاحقًا يؤجل، طابع مستقبلي مايكتمش
{
  ls.clear();
  const manifest = await signed(base());
  let shown = false; let notifies = 0;
  const run = (now: Date) => au.runUpdateCheckWithSchedule({
    currentVersionCode: 1070000, now, force: true,
    check: async () => ({ state: 'available', manifest }),
    notify: async () => { notifies++; return shown; }
  });
  await run(NOW);
  assert.strictEqual(au.wasNotified(1070500), false, 'رفض إذن الإشعار مايسجّلش «اتبلّغ»');
  // U-081: force ما بيتخطاش الفاصل الأدنى — إعادة الإشعار بعد الفاصل
  shown = true; await run(new Date(NOW.getTime() + 7 * 3600 * 1000));
  assert.strictEqual(au.wasNotified(1070500), true, 'اتعرض فعلاً ⇒ اتسجّل');
  await run(new Date(NOW.getTime() + 7 * 3600 * 1000));
  assert.strictEqual(notifies, 2, 'مرة واحدة لكل إصدار بعد العرض');
  ls.clear(); au.snoozeVersion(1070500, NOW);
  assert.strictEqual(au.wasSnoozed(1070500, NOW), true, 'لاحقًا يؤجل');
  assert.strictEqual(au.wasSnoozed(1070500, new Date(NOW.getTime() + 8 * 86400000)), false, 'وبينتهي');
  ls.setItem('agri-update-last-check', '2099-01-01T00:00:00Z');
  assert.strictEqual(au.shouldCheckToday(NOW), true, 'طابع مستقبلي مايكتمش الفحص');
  ls.setItem('agri-update-schedule-v1', JSON.stringify({ failureCount: 9, nextAttemptAt: NOW.getTime() + 90 * 86400000 }));
  ls.removeItem('agri-update-last-check');
  assert.strictEqual(au.shouldCheckToday(NOW), true, 'backoff مستقبلي بعيد مايكتمش شهور');
}

// U-045: يدوي ومجدول على قفل واحد
{
  ls.clear();
  const realFetch = globalThis.fetch;
  let manifestFetches = 0;
  globalThis.fetch = (async (url: any) => {
    await new Promise(r => setTimeout(r, 30));
    if (String(url).includes('update-pubkey')) return { ok: true, status: 200, headers: { get: () => null }, text: async () => pubkeyHex } as any;
    manifestFetches++;
    return { ok: false, status: 404, headers: { get: () => null }, text: async () => '' } as any;
  }) as any;
  const [a, b] = await Promise.all([
    au.runManualUpdateCheck({ currentVersionCode: 1070000 }),
    au.runManualUpdateCheck({ currentVersionCode: 1070000 })
  ]);
  assert.strictEqual(manifestFetches, 1, 'فحص واحد رغم ضغطتين');
  assert.strictEqual(a.state, 'manifest-404'); assert.strictEqual(b.state, 'manifest-404');
  globalThis.fetch = realFetch;
}

// U-046: نسخة حماية — مكانان شرط + قراءة تحقق + تقليم ملفات + مصالحة معلّق
{
  ls.clear();
  const fileStore = new Map<string, string>();
  for (let i = 0; i < 7; i++) fileStore.set(`agri-plus-pre-update-2026-01-0${i + 1}.json`, '{}');
  us.updateBackupIo.requireBoth = true;
  us.updateBackupIo.writeFile = async (n: string, d: string) => { fileStore.set(n, d); return {}; };
  us.updateBackupIo.readFile = async (n: string) => fileStore.get(n) || '';
  us.updateBackupIo.listFiles = async () => [...fileStore.keys()];
  us.updateBackupIo.deleteFile = async (n: string) => { fileStore.delete(n); };
  const data = { customers: [{ id: 'c1', name: 'عميل' }], settings: { name: 'محل' }, license: {} };
  const okRes = await us.writePreUpdateBackup(data);
  assert.strictEqual(okRes.ok, true, 'نسخة بمكانين وقراءة تحقق: ' + JSON.stringify(okRes));
  assert.ok([...fileStore.keys()].filter(k => k.endsWith('.json')).length <= 5, 'ملفات Data متقلمة لخمسة');
  us.updateBackupIo.readFile = async () => 'متلاعب';
  const badRes = await us.writePreUpdateBackup(data);
  assert.strictEqual(badRes.ok, false, 'قراءة راجعة مختلفة ⇒ فشل صريح يوقف التثبيت');
  us.updateBackupIo.requireBoth = false;

  ls.setItem(au.PENDING_UPDATE_KEY, JSON.stringify({ fromVersionCode: 1070000, toVersionCode: 1070500, backupKey: okRes.key }));
  assert.strictEqual(au.reconcilePendingUpdate(1070000).state, 'still-old', 'لسه على القديم معروف ونسخته معروفة');
  assert.strictEqual(au.reconcilePendingUpdate(1070500).state, 'upgraded', 'وصل للإصدار');
  assert.strictEqual(au.reconcilePendingUpdate(1070500).state, 'none', 'والسجل اتنضف');
}

// وجه مصدر: Java/واجهة/نشر — بلا ادعاء جهاز
const java = read('android/app/src/main/java/com/agriplus/app/UpdateInstallerPlugin.java');
assert.ok(java.includes('"notification-permission-denied"') && java.includes('areNotificationsEnabled'), 'U-043 shown:false عند الرفض');
assert.ok(java.includes('consumeOpenUpdate') && read('src/App.tsx').includes("navigate('/settings')"), 'U-043 نقرة الإشعار لشاشة التحديث');
assert.ok(java.includes('certSha256Set') && java.includes('GET_SIGNATURES') && java.includes('GET_SIGNING_CERTIFICATES'), 'U-013 كل الشهادات + فرع ما قبل 28 (مصدر فقط، مش جهاز)');
const settings = read('src/pages/Settings.tsx');
assert.ok(settings.includes('isCapacitorNative() &&') && settings.includes('لاحقًا') && settings.includes('flushToSqlite'), 'U-044 زر هاتف فقط + لاحقًا + تفريغ قبل النسخة');
const tool = read('tools/make-android-update-manifest.mjs');
assert.ok(tool.includes('expiresDays > 400') && tool.includes('المفتاح الخاص مايطلعش'), 'U-081 إعداد نشر صارم بلا مفتاح خاص في GitHub');
assert.ok(!read('src/lib/appUpdate.ts').match(/api\.github\.com|releases\/latest/), 'لا API ولا latest');

console.log('PASS e974 final update (code-face only; U-001/U-013 still need live manifest/device)');
