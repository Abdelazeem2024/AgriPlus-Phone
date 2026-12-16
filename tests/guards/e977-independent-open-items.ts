/** E977 (مراجعة مستقلة 2026-12-16): وجوه كودية باقية في بنود بلا ✓ —
 *  U-011 تنزيل متدفق للقرص ببصمة تزايدية (بلا ملف كامل في الذاكرة ولا
 *  base64 واحد)، U-012 أرضية anti-replay مختومة في Documents تعيش بعد
 *  مسح بيانات التطبيق، U-039 سرد نسخ ما قبل التحديث بـstat بلا قراءة
 *  كاملة. يثبت وجه الكود فقط؛ القبول الحي/الجهاز باقٍ بلا ✓. */
import assert from 'node:assert';
import crypto from 'node:crypto';
import { setupDom } from './lib/harness';

setupDom({});
const au: any = await import('../../src/lib/appUpdate');
const us: any = await import('../../src/lib/updateSafety');
const { Sha256 } = await import('../../src/lib/sha256');
const ls: any = (globalThis as any).localStorage;

// ── Sha256 التزايدية = node:crypto على حدود الحشو وقطع غير منتظمة ──
for (const n of [0, 1, 55, 56, 57, 63, 64, 65, 119, 120, 128, 100000]) {
  const data = crypto.randomBytes(n);
  const h = new Sha256();
  let off = 0;
  for (const step of [1, 7, 64, 3, 4096, 13]) {
    if (off >= n) break;
    h.update(new Uint8Array(data.subarray(off, Math.min(n, off + step))));
    off += step;
  }
  if (off < n) h.update(new Uint8Array(data.subarray(off)));
  assert.strictEqual(h.digestHex(), crypto.createHash('sha256').update(data).digest('hex'),
    `Sha256 تزايدية عند ${n} بايت`);
}

// ── U-011: تنزيل ٣ ميجا بقطع شبكة صغيرة يتدفق appendFile ولا يُقرأ كاملاً ──
const SIZE = 3 * 1024 * 1024 + 12345;
const APK = crypto.randomBytes(SIZE);
const sha = crypto.createHash('sha256').update(APK).digest('hex');
const manifest = {
  product: 'agri-plus', platform: 'android', version: '1.7.50', versionCode: 1070500,
  publishedAt: '2026-12-10T00:00:00Z', expiresAt: '2027-03-01T00:00:00Z',
  url: au.UPDATE_MANIFEST_URL.replace('latest.json', 'agri-plus-1.7.50.apk'),
  size: SIZE, sha256: sha, signature: ''
};
const files = new Map<string, string>();
let appends = 0; let maxAppendB64 = 0; let writeFileCalls = 0;
au.updateStorageIo.writeFile = async (p: string, d: string) => { writeFileCalls++; files.set(p, d); return {}; };
au.updateStorageIo.appendFile = async (p: string, d: string) => {
  appends++; maxAppendB64 = Math.max(maxAppendB64, d.length);
  files.set(p, (files.get(p) || '') + d); return {};
};
au.updateStorageIo.readFile = async (p: string) => ({ data: files.get(p) || '' });
au.updateStorageIo.getUri = async (p: string) => ({ uri: 'file:///data/' + p });
au.updateStorageIo.deleteFile = async (p: string) => { files.delete(p); };
// بلجن بلا hashFile (قديم): إعادة الاستخدام ترجع للقراءة الاحتياطية
au.updateInstallerIo.hashFile = async () => null;

const realFetch = globalThis.fetch;
function streamResponse(bytes: Buffer, status = 200, headers: Record<string, string> = {}) {
  let off = 0;
  return {
    ok: status >= 200 && status < 300, status, url: manifest.url,
    headers: { get: (k: string) => headers[k.toLowerCase()] ?? null },
    body: {
      getReader: () => ({
        read: async () => {
          if (off >= bytes.length) return { done: true };
          const value = new Uint8Array(bytes.subarray(off, Math.min(bytes.length, off + 65537)));
          off += value.length;
          return { done: false, value };
        },
        cancel: async () => { /* */ }
      })
    }
  };
}
globalThis.fetch = (async () => streamResponse(APK)) as any;
ls.clear();
const dl = await au.downloadAndVerify(manifest);
assert.strictEqual(dl.ok, true, 'تنزيل متدفق ناجح: ' + JSON.stringify(dl));
assert.strictEqual(writeFileCalls, 0, 'مفيش كتابة base64 واحدة للملف كله');
assert.ok(appends >= 10, `الكتابة على دفعات (${appends})`);
assert.ok(maxAppendB64 < 400 * 1024, `أكبر دفعة base64 محدودة (${maxAppendB64})`);
assert.ok(Buffer.from(files.get('agri-update.apk') || '', 'base64').equals(APK),
  'الملف على القرص = البايتات المنزّلة بالحرف');

// إعادة استخدام المتحقق بلا تنزيل جديد
let fetches = 0;
globalThis.fetch = (async () => { fetches++; return streamResponse(APK); }) as any;
assert.strictEqual((await au.downloadAndVerify(manifest)).ok, true, 'إعادة استخدام المتحقق');
assert.strictEqual(fetches, 0, 'مفيش تنزيل تاني');

// استئناف بعد انقطاع: أول محاولة نص الملف ثم قطع، التانية Range تكمل
ls.clear(); files.clear(); appends = 0;
let call = 0;
globalThis.fetch = (async (_url: string, opts: any) => {
  call++;
  if (call === 1) {
    let off = 0; const half = Math.floor(SIZE / 2);
    return {
      ok: true, status: 200, url: manifest.url,
      headers: { get: () => null },
      body: { getReader: () => ({ read: async () => {
        if (off >= half) throw new Error('انقطع الاتصال');
        const value = new Uint8Array(APK.subarray(off, Math.min(half, off + 100003)));
        off += value.length; return { done: false, value };
      }, cancel: async () => { /* */ } }) }
    };
  }
  const range = String(opts?.headers?.Range || '');
  const from = Number(/bytes=(\d+)-/.exec(range)?.[1] || 0);
  assert.ok(from > 0 && from < SIZE, `الاستئناف بـRange من ${from}`);
  return streamResponse(APK.subarray(from) as Buffer, 206,
    { 'content-range': `bytes ${from}-${SIZE - 1}/${SIZE}` });
}) as any;
const resumed = await au.downloadAndVerify(manifest);
assert.strictEqual(resumed.ok, true, 'استئناف متدفق ناجح: ' + JSON.stringify(resumed));
assert.ok(Buffer.from(files.get('agri-update.apk') || '', 'base64').equals(APK),
  'بعد الاستئناف الملف سليم بالحرف');

// بصمة غلط ⇒ رفض وتنضيف، رغم إن الكتابة المتدفقة حصلت
ls.clear(); files.clear();
globalThis.fetch = (async () => streamResponse(APK)) as any;
const bad = await au.downloadAndVerify({ ...manifest, sha256: 'a'.repeat(64) });
assert.strictEqual(bad.ok, false, 'بصمة غلط مرفوضة');
assert.ok(/بصمة/.test(String(bad.reason || '')), 'سبب الرفض البصمة');
assert.strictEqual(files.has('agri-update.apk'), false, 'الملف المرفوض اتنضّف');
globalThis.fetch = realFetch;

// ── U-012: أرضية Documents تعيش بعد مسح localStorage ──
let floorFile: string | null = null;
au.updateFloorIo.readFile = async () => floorFile;
au.updateFloorIo.writeFile = async (d: string) => { floorFile = d; };
ls.clear();
await au.persistUpdateFloor(1070500, sha);
assert.ok(floorFile && JSON.parse(floorFile).versionCode === 1070500, 'الأرضية اتكتبت في Documents');
await au.persistUpdateFloor(1070400, 'b'.repeat(64));
assert.strictEqual(JSON.parse(floorFile!).versionCode, 1070500, 'الأرضية ما بتنزلش');
// مسح بيانات التطبيق: localStorage فاضي والأرضية لسه مقروءة
ls.clear();
const floor = await au.readUpdateFloorFile();
assert.strictEqual(floor?.versionCode, 1070500, 'الأرضية عاشت بعد مسح البيانات');
assert.strictEqual(floor?.sha256, sha, 'بصمة آخر بيان محفوظة مع الأرضية');
// ملف تالف/معدَّل بلا ختم صالح الشكل يترفض بدل ما يرفع الأرضية عبثاً
floorFile = JSON.stringify({ versionCode: 'x' });
assert.strictEqual(await au.readUpdateFloorFile(), null, 'أرضية تالفة مرفوضة');

// ── U-039: سرد نسخ ما قبل التحديث بـstat بلا قراءة كاملة ──
let reads = 0;
us.updateBackupIo.listFiles = async () => [
  'agri-plus-pre-update-2026-12-16T10-00-00-000Z.json',
  'agri-plus-pre-update-2026-12-15T10-00-00-000Z.json',
  'other.txt'
];
us.updateBackupIo.statFile = async () => 123456;
us.updateBackupIo.readFile = async () => { reads++; return 'x'.repeat(999); };
const listed = await us.listUpdateBackupFiles();
assert.strictEqual(listed.length, 2, 'نسختا ما قبل التحديث بس');
assert.strictEqual(listed[0].bytes, 123456, 'الحجم من stat');
assert.strictEqual(reads, 0, 'مفيش قراءة كاملة للسرد');

console.log('PASS E977: U-011 تنزيل متدفق للقرص ببصمة تزايدية واستئناف Range بلا ملف كامل في الذاكرة · U-012 أرضية anti-replay في Documents تعيش بعد مسح البيانات وما بتنزلش · U-039 سرد النسخ بـstat');
