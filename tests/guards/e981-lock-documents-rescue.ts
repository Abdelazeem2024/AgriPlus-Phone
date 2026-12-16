/** E981 (U-049/U-030): أثر قفل PIN برّه بيانات التطبيق — محاولات مختومة في
 *  Documents تعيش بعد مسح البيانات، علامة قفل بلا تجزئة، وإنقاذ مقيد ما
 *  بيفتحش بيانات سليمة مقفلة عمدًا. */
import assert from 'node:assert';
import fs from 'node:fs';
import { setupDom } from './lib/harness';

setupDom({});
const read = (p: string) => fs.readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const ks: any = await import('../../src/lib/keystoreBridge');
const secret = 'device-A';
const h = (s: string) => { let x = 0; for (const c of s) x = (x * 31 + c.charCodeAt(0)) >>> 0; return x.toString(16); };
ks.keystoreIo.isAvailable = async () => ({ available: true, level: 'tee' });
ks.keystoreIo.sign = async (payload: string) => `${secret}:${h(payload + secret)}`;
ks.keystoreIo.verify = async (payload: string, sig: string) => sig === `${secret}:${h(payload + secret)}`;
ks.keystoreIo.appSignature = async () => 'cert-A';

const lock: any = await import('../../src/lib/appLock');
const { decideGate } = await import('../../src/lib/appLockGate');
const files = new Map<string, string>();
lock.lockDocumentsIo.readFile = async (name: string) => files.get(name) ?? null;
lock.lockDocumentsIo.writeFile = async (name: string, d: string) => { files.set(name, d); };
const vault = new Map<string, any>();
lock.lockDurableIo.read = async () => vault.get('state') || null;
lock.lockDurableIo.write = async (s: any) => { vault.set('state', { ...s }); };
const ls: any = (globalThis as any).localStorage;

for (let i = 0; i < 5; i++) await lock.recordFailedAttemptAsync();
assert.ok(await lock.isLockedOutAsync(), 'قفل بعد ٥ محاولات');
assert.ok((files.get(lock.LOCK_ATTEMPTS_FILE) || '').includes('"sig"'), 'المحاولات مختومة في Documents');
// مسح بيانات التطبيق كاملة: localStorage + IndexedDB بيروحوا، Documents بيفضل
ls.clear();
vault.clear();
assert.ok(await lock.isLockedOutAsync(), 'القفل بيعيش بعد مسح بيانات التطبيق (Documents مختوم)');
// تنزيل المحاولات بمدير ملفات بيكسر الختم
const tampered = JSON.parse(files.get(lock.LOCK_ATTEMPTS_FILE)!);
tampered.state = { fails: 0, lockedUntil: 0 };
files.set(lock.LOCK_ATTEMPTS_FILE, JSON.stringify(tampered));
ls.clear(); vault.clear();
const afterTamper = await lock.syncLockStateFromVault();
assert.strictEqual(afterTamper.fails, 0, 'ملف معدَّل ختمه بايظ ما بيتحسبش — الحد: حذف الملف نفسه بلا خادم');
// فتح ناجح بيصفّر كل المرايا بما فيها المختومة
for (let i = 0; i < 5; i++) await lock.recordFailedAttemptAsync();
await lock.resetFailedAttemptsAsync();
ls.clear(); vault.clear();
assert.strictEqual(await lock.isLockedOutAsync(), false, 'تصفير ناجح بيصفّر مرآة Documents كمان');

// علامة قفل: أثر بلا تجزئة PIN
await lock.writeLockMarker(true, 'pbkdf2$120000$salt$deadbeefhash');
const markerRaw = files.get(lock.LOCK_MARKER_FILE) || '';
assert.ok(markerRaw.includes('"sig"'), 'علامة القفل مختومة');
assert.ok(!markerRaw.includes('deadbeefhash'), 'تجزئة PIN ما بتتحطش في Documents (قاموس أوفلاين)');
ls.clear();
const marker = await lock.readLockMarker();
assert.strictEqual(marker?.enabled, true, 'علامة القفل بتعيش بعد مسح البيانات');

// إنقاذ آمن: ما بيفتحش بيانات سليمة مقفلة عمدًا
const lockedGate = decideGate({ native: true, storageReady: true, loadFailed: false,
  biometricLockEnabled: true, appLockPinHash: 'x', lockMarkerEnabled: true });
assert.deepStrictEqual([lockedGate.phase, lockedGate.rescueAvailable], ['locked', false],
  'بيانات سليمة مقفلة: مفيش إنقاذ يفتحها');
const failedGate = decideGate({ native: true, storageReady: false, loadFailed: true, lockMarkerEnabled: true });
assert.deepStrictEqual([failedGate.phase, failedGate.rescueAvailable, failedGate.screenSecure],
  ['load-failed', true, true], 'فشل تحميل مؤكد: إنقاذ مقيد استيراد بس مع FLAG_SECURE');
const loadingGate = decideGate({ native: true, storageReady: false, loadFailed: false, lockMarkerEnabled: true });
assert.deepStrictEqual([loadingGate.phase, loadingGate.rescueAvailable], ['loading', false],
  'أثناء التحميل: لا إنقاذ ولا حسم قفل');
const openGate = decideGate({ native: true, storageReady: true, loadFailed: false, lockMarkerEnabled: true });
assert.deepStrictEqual([openGate.phase, openGate.screenSecure], ['open', true],
  'علامة وحدها ما بتقفلش بيانات بلا PIN، بس بتحفظ FLAG_SECURE');

assert.ok(read('src/pages/Settings.tsx').includes('writeLockMarker'), 'تعيين/مسح PIN بيكتب العلامة');
assert.ok(read('src/components/BiometricGate.tsx').includes('readLockMarker'), 'البوابة بتقرأ العلامة');

console.log('PASS E981: محاولات PIN مختومة في Documents تعيش بعد مسح البيانات + علامة قفل بلا تجزئة + إنقاذ مقيد ما بيفتحش مقفلًا عمدًا');
