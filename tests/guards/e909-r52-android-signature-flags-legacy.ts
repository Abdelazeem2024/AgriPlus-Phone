/**
 * E909 (AGP-185): شهادة التوقيع على أندرويد ٦–٨.١.
 * العيب على r52: `getPackageArchiveInfo(..., GET_SIGNING_CERTIFICATES)` وبعدها على
 * `SDK < P` بيقرا `info.signatures` — ودي بتتملّى **بس** بعلم `GET_SIGNATURES`
 * ⇒ `apkCert=null` ⇒ «شهادة توقيع التحديث مختلفة عن شهادة التطبيق — مرفوض»
 * ⇒ التحديث مستحيل يتثبت على minSdkVersion=23 (أندرويد ٦–٨.١).
 */
import assert from 'node:assert';
import fs from 'node:fs';

const read = (p: string) => fs.readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const java = read('android/app/src/main/java/com/agriplus/app/UpdateInstallerPlugin.java');

// ── ١) العلم بيتختار حسب إصدار النظام ─────────────────────────────────
assert.ok(/private int signatureFlags\(\)/.test(java), 'فيه دالة بتختار علم الشهادات');
const flagsBody = java.slice(java.indexOf('private int signatureFlags()'));
const flagsFn = flagsBody.slice(0, flagsBody.indexOf('}') + 1);
assert.ok(/Build\.VERSION\.SDK_INT\s*>=\s*Build\.VERSION_CODES\.P/.test(flagsFn), 'بتفرّق على P');
assert.ok(/PackageManager\.GET_SIGNING_CERTIFICATES/.test(flagsFn), 'وعلى P+ بتطلب GET_SIGNING_CERTIFICATES');
assert.ok(/PackageManager\.GET_SIGNATURES/.test(flagsFn), 'وعلى <P بتطلب GET_SIGNATURES (اللي بيملّي info.signatures)');

// ── ٢) القراءتين بيستخدموا الدالة، مفيش علم ثابت ──────────────────────
// نشيل التعليقات قبل العد — تعليق بيشرح العيب مايتحسبش كود
const javaCode = java.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
const occurrences = (javaCode.match(/GET_SIGNING_CERTIFICATES/g) || []).length;
assert.strictEqual(occurrences, 1,
  'GET_SIGNING_CERTIFICATES مذكور مرة واحدة بس (جوه اختيار العلم) — الموجود: ' + occurrences);
assert.ok(/getPackageArchiveInfo\(apk\.getAbsolutePath\(\),\s*signatureFlags\(\)\)/.test(java),
  'قراءة ملف التحديث بتستخدم signatureFlags()');
assert.ok(/getPackageInfo\(getContext\(\)\.getPackageName\(\),\s*signatureFlags\(\)\)/.test(java),
  'وقراءة حزمتنا نفسها كمان');
assert.ok(!/getPackageArchiveInfo\([^)]*GET_SIGNING_CERTIFICATES/.test(java), 'مفيش علم ثابت في قراءة الملف');
assert.ok(!/getPackageInfo\([^)]*GET_SIGNING_CERTIFICATES/.test(java), 'ولا في قراءة الحزمة');

// ── ٣) قراءة الشهادة نفسها بتغطي الفرعين ──────────────────────────────
const certFn = java.slice(java.indexOf('private String firstCertSha256'));
assert.ok(/Build\.VERSION\.SDK_INT\s*>=\s*Build\.VERSION_CODES\.P/.test(certFn), 'القراءة بتفرّق على P');
assert.ok(/info\.signingInfo\.getApkContentsSigners\(\)/.test(certFn), 'على P+ من signingInfo');
assert.ok(/signatures\s*=\s*info\.signatures/.test(certFn), 'وعلى <P من info.signatures');
assert.ok(/if \(signatures == null \|\| signatures\.length == 0\) return null/.test(certFn),
  'والفراغ بيترجع null صريح (مش NullPointer)');

// ── ٤) الجهاز اللي البند عنه لسه مدعوم ────────────────────────────────
const variables = read('android/variables.gradle');
const minSdk = Number((variables.match(/minSdkVersion\s*=\s*(\d+)/) || [])[1]);
assert.ok(minSdk > 0 && minSdk < 28,
  `minSdkVersion (${minSdk}) أقل من 28 — يعني فرع <P مسار حقيقي على أجهزة العملاء مش كود ميت`);

console.log(`PASS E909: علم الشهادات بيتختار حسب إصدار النظام (minSdk ${minSdk}) — التثبيت مش بيرفض نفسه على أندرويد ٦–٨.١`);
