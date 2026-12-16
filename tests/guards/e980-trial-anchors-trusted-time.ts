/** E980 (U-017): مراسي تجربة متعددة مختومة تندمج بالأشد (Documents + مرآة
 *  Documents + مرآة قاعدة + كاش) + ساعة رتيبة + أرضية وقت موثوقة من بيان
 *  تحديث موقّع/ترويسة Date محصورة. */
import assert from 'node:assert';
import fs from 'node:fs';
import { setupDom } from './lib/harness';

setupDom({});
const read = (p: string) => fs.readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const ks: any = await import('../../src/lib/keystoreBridge');
let secret = 'device-A';
const h = (s: string) => { let x = 0; for (const c of s) x = (x * 31 + c.charCodeAt(0)) >>> 0; return x.toString(16); };
ks.keystoreIo.isAvailable = async () => ({ available: true, level: 'tee' });
ks.keystoreIo.sign = async (payload: string) => `${secret}:${h(payload + secret)}`;
ks.keystoreIo.verify = async (payload: string, sig: string) => sig === `${secret}:${h(payload + secret)}`;
ks.keystoreIo.appSignature = async () => 'cert-A';

const trial: any = await import('../../src/lib/trialAnchor');
const files = new Map<string, string>();
let dbMirror: string | null = null;
trial.trialAnchorIo.readFile = async () => files.get('main') ?? null;
trial.trialAnchorIo.writeFile = async (d: string) => { files.set('main', d); };
trial.trialAnchorIo.readMirrorFile = async () => files.get('mirror') ?? null;
trial.trialAnchorIo.writeMirrorFile = async (d: string) => { files.set('mirror', d); };
trial.trialAnchorIo.readDbMirror = async () => dbMirror;
trial.trialAnchorIo.writeDbMirror = async (d: string) => { dbMirror = d; };
const ls: any = (globalThis as any).localStorage;
const DAY = 24 * 3600 * 1000;
const t0 = Date.now() - 20 * DAY;

await trial.ensureTrialAnchor(t0, Date.now());
for (const [name, content] of [['main', files.get('main')], ['mirror', files.get('mirror')], ['db', dbMirror]]) {
  assert.ok(content && content.includes('"sig"'), `مرآة ${name} مختومة`);
}
// حذف ملف Documents الأساسي + مسح الكاش: المرايا بتحمل الأشد
files.delete('main');
ls.clear();
let anchor = await trial.readTrialAnchor();
assert.ok(anchor && anchor.firstSeenAt <= t0 + 1000, 'حذف الأساسي ومسح الكاش ما بيجددش التجربة');
// تعديل مرآة Documents (تقديم البداية) بيكسر ختمها وبيتسقط
const edited = JSON.parse(files.get('mirror')!);
edited.firstSeenAt = Date.now();
files.set('mirror', JSON.stringify(edited));
anchor = await trial.readTrialAnchor();
assert.ok(anchor && anchor.firstSeenAt <= t0 + 1000, 'مرآة معدَّلة مرفوضة، مرآة القاعدة بتحمل البداية');
// نسخ المرايا لجهاز تاني (مفتاح مختلف): الأختام بتفشل كلها
secret = 'device-B';
ls.clear();
assert.strictEqual(await trial.readTrialAnchor(), null, 'مراسي منسوخة لجهاز تاني ما بتتاخدش');
secret = 'device-A';

// أرضية وقت موثوقة: ترجيع الساعة بعد اتصال ما بينزّلش الوقت الفعّال
const floor = Date.now() + 2 * DAY;
await trial.noteTrustedTimeFloor(floor);
assert.ok(trial.monotonicNowMs(Date.now() - 10 * DAY) >= floor, 'أرضية موثوقة بتحكم الساعة الرتيبة');
await trial.noteTrustedTimeFloor(floor - 5 * DAY);
assert.ok(trial.monotonicNowMs(Date.now() - 10 * DAY) >= floor, 'الأرضية ما بتنزلش أبدًا');
anchor = await trial.readTrialAnchor();
assert.ok(anchor && anchor.lastSeenAt >= floor, 'الأرضية اندمجت في المراسي بالأشد');

// أرضية من بيان موقّع: ترويسة Date محصورة داخل نافذة البيان
const au: any = await import('../../src/lib/appUpdate');
const manifest = { publishedAt: '2026-12-10T00:00:00Z', expiresAt: '2027-03-01T00:00:00Z' };
assert.strictEqual(au.trustedManifestTimeFloor(manifest, 'Wed, 16 Dec 2026 10:00:00 GMT'),
  Date.parse('2026-12-16T10:00:00Z'), 'ترويسة Date داخل النافذة بترفع الأرضية');
assert.strictEqual(au.trustedManifestTimeFloor(manifest, 'Fri, 01 Jan 2099 00:00:00 GMT'),
  Date.parse(manifest.publishedAt), 'ترويسة مستقبلية ملعوبة ما بتقدّمش الوقت سنين');
assert.strictEqual(au.trustedManifestTimeFloor(manifest, null),
  Date.parse(manifest.publishedAt), 'بلا ترويسة: publishedAt الموقّع هو الأرضية');
assert.ok(read('src/lib/appUpdate.ts').includes('noteTrustedTimeFloor(trustedManifestTimeFloor'),
  'فحص التحديث بيسجل الأرضية بعد اجتياز بوابة التوقيع بس');

console.log('PASS E980: مراسي مختومة متعددة بالأشد تعيش بعد حذف/مسح/تعديل + ساعة رتيبة + أرضية وقت بيان موقّع محصورة');
