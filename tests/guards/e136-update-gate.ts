/**
 * E136: بوابة التحديث التلقائي — كل رفض لازم يرفض.
 *
 * التحديث مسار أمان: بيان موقّع Ed25519، وأي شك (توقيع غلط أو ناقص، بيان منتهي،
 * رابط من دومين تاني، بصمة مختلفة، إصدار أقدم أو مساوي، منتج/منصة غلط) = ممنوع
 * التنزيل وممنوع التثبيت. الحارس ده بيوقّع بيان بمفتاح تجريبي (اتولّد في نفس
 * التشغيل، ومش موجود في الشجرة) وبيقيس البوابة الحقيقية، وبيقرا الجافا يتأكد
 * إن الفحوص الحساسة معادة هناك كمان.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getPublicKeyAsync, signAsync } from '@noble/ed25519';
import {
  canonicalPayload,
  verifyUpdateManifest,
  isValidPublicKey,
  UPDATE_PRODUCT,
  UPDATE_PLATFORM,
  UPDATE_MANIFEST_URL,
  type UpdateManifest
} from '../../src/lib/appUpdate';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../..');
const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
const b64 = (b: Uint8Array) => Buffer.from(b).toString('base64');

// مفتاح تجريبي بيتولّد كل تشغيل — مش في الشجرة ومش في الباندل
const priv = crypto.getRandomValues(new Uint8Array(32));
const pubHex = hex(await getPublicKeyAsync(priv));
const otherPriv = crypto.getRandomValues(new Uint8Array(32));
const otherPubHex = hex(await getPublicKeyAsync(otherPriv));

const NOW = new Date('2026-12-13T12:00:00Z');
const future = '2027-06-01T00:00:00Z';

function baseManifest(overrides: Partial<Omit<UpdateManifest, 'signature'>> = {}): Omit<UpdateManifest, 'signature'> {
  const origin = new URL(UPDATE_MANIFEST_URL).origin;
  return {
    product: UPDATE_PRODUCT,
    platform: UPDATE_PLATFORM,
    version: '1.8.0',
    versionCode: 1080000,
    publishedAt: '2026-12-20T10:00:00Z',
    expiresAt: future,
    url: origin + '/android/agri-plus-1.8.0.apk',
    size: 91234567,
    sha256: 'a'.repeat(64),
    ...overrides
  };
}

async function signed(payload: Omit<UpdateManifest, 'signature'>, key = priv): Promise<UpdateManifest> {
  const sig = await signAsync(new TextEncoder().encode(canonicalPayload(payload)), key);
  return { ...payload, signature: b64(sig) };
}

const ctx = { currentVersionCode: 1070060, manifestUrl: UPDATE_MANIFEST_URL, now: NOW };

// ── ١) البيان السليم بيعدّي ────────────────────────────────────────────
assert.ok(isValidPublicKey(pubHex), 'المفتاح العام بصيغة ٦٤ حرف hex');
const good = await signed(baseManifest());
const okResult = await verifyUpdateManifest(good, pubHex, ctx);
assert.ok(okResult.ok, 'البيان الموقّع الصح بيعدّي: ' + JSON.stringify(okResult));

// ── ٢) كل حالة رفض ─────────────────────────────────────────────────────
async function mustReject(label: string, raw: unknown, pub = pubHex, context = ctx) {
  const res = await verifyUpdateManifest(raw, pub, context);
  assert.strictEqual(res.ok, false, `${label}: لازم يترفض، لكن عدّى`);
  assert.ok((res as any).reason && String((res as any).reason).length > 5, `${label}: لازم سبب مكتوب`);
  return (res as any).reason as string;
}

// توقيع متلاعب فيه
const tampered = { ...good, signature: b64(new Uint8Array(64).fill(7)) };
assert.ok((await mustReject('توقيع متلاعب', tampered)).includes('توقيع'));

// توقيع ناقص
await mustReject('بيان بلا توقيع', { ...baseManifest() });

// بيانات اتغيرت بعد التوقيع (الحجم)
await mustReject('حجم متغيّر بعد التوقيع', { ...good, size: good.size + 1 });

// بصمة متغيرة بعد التوقيع
await mustReject('بصمة متغيّرة بعد التوقيع', { ...good, sha256: 'b'.repeat(64) });

// مفتاح غلط (مفتاح تاني بيوقّع)
const signedByOther = await signed(baseManifest(), otherPriv);
await mustReject('موقّع بمفتاح تاني', signedByOther);

// بيان منتهي
await mustReject('بيان منتهي', await signed(baseManifest({ expiresAt: '2026-12-01T00:00:00Z' })));

// رابط من دومين تاني
await mustReject('رابط من دومين تاني', await signed(baseManifest({ url: 'https://evil.example.com/agri.apk' })));

// رابط http
await mustReject('رابط http', await signed(baseManifest({ url: 'http://abdelazeem2024.github.io/Agri-plus-updates-/android/a.apk' })));

// بصمة مش ٦٤ حرف
await mustReject('بصمة مش hex', await signed(baseManifest({ sha256: 'abc' })));

// إصدار أقدم أو مساوي
await mustReject('إصدار مساوي للحالي', await signed(baseManifest({ versionCode: 1070060 })));
await mustReject('إصدار أقدم', await signed(baseManifest({ versionCode: 1060060 })));

// منتج أو منصة غلط (بيان نسخة الكمبيوتر)
await mustReject('منتج الكمبيوتر', await signed(baseManifest({ product: 'agri-plus-desktop' })));
await mustReject('منصة غلط', await signed(baseManifest({ platform: 'windows' })));

// مفتاح عام مش متظبّط
await mustReject('مفتاح مش متظبّط', good, '');

// ── ٣) الجافا بتعيد الفحوص الحساسة قبل التثبيت ─────────────────────────
const javaPath = path.join(root, 'android/app/src/main/java/com/agriplus/app/UpdateInstallerPlugin.java');
const java = fs.readFileSync(javaPath, 'utf8');
assert.ok(/sha256\(target\)/.test(java), 'الجافا بتحسب بصمة النسخة اللي هتتثبت');
assert.ok(/equalsIgnoreCase\(expectedSha\)/.test(java), 'وبتقارنها بالبيان');
assert.ok(/getPackageName\(\)\.equals\(info\.packageName\)/.test(java), 'وبتتأكد إن الحزمة هي حزمتنا');
assert.ok(/apkVersion != expectedVersionCode/.test(java), 'وبتتأكد إن رقم الإصدار زي البيان');
assert.ok(/firstCertSha256/.test(java) && /شهادة توقيع التحديث مختلفة/.test(java), 'وبتتأكد إن شهادة التوقيع هي نفسها');
assert.ok(/STATUS_PENDING_USER_ACTION|getIntentSender\(\)/.test(java), 'والتثبيت عبر جلسة PackageInstaller بموافقة المستخدم');
assert.ok(/canRequestPackageInstalls/.test(java), 'وبتفحص إذن التثبيت من النظام');
const manifestXml = fs.readFileSync(path.join(root, 'android/app/src/main/AndroidManifest.xml'), 'utf8');
assert.ok(manifestXml.includes('android.permission.REQUEST_INSTALL_PACKAGES'), 'وإذن REQUEST_INSTALL_PACKAGES معلن');
assert.ok(manifestXml.includes('android.permission.POST_NOTIFICATIONS'), 'وإذن الإشعارات معلن');
const mainActivity = fs.readFileSync(path.join(root, 'android/app/src/main/java/com/agriplus/app/MainActivity.java'), 'utf8');
assert.ok(/registerPlugin\(UpdateInstallerPlugin\.class\)/.test(mainActivity), 'والإضافة مسجّلة في MainActivity قبل super.onCreate');

// مفيش وعد بتثبيت صامت في أي نص بيوصل للمستخدم
const tsSource = fs.readFileSync(path.join(root, 'src/lib/appUpdate.ts'), 'utf8');
assert.ok(!/تثبيت صامت/.test(tsSource.replace(/مايسمحش بتثبيت صامت|مفيش تثبيت صامت/g, '')), 'مفيش نص بيوعد بتثبيت صامت');
assert.ok(/بموافقتك|موافقة المستخدم|شاشة النظام/.test(tsSource), 'والنص بيقول إن التثبيت بموافقة المستخدم');

console.log('PASS E136: بوابة التحديث رفضت ١٤ حالة (توقيع غلط/ناقص، بيان منتهي، رابط من دومين تاني، http، بصمة مش hex، إصدار أقدم/مساوي، منتج ومنصة غلط، مفتاح مش متظبّط) وعدّت البيان السليم، والجافا بتعيد فحوص البصمة والحزمة والإصدار والشهادة قبل التثبيت');
