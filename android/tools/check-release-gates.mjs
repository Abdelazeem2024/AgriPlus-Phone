#!/usr/bin/env node
/**
 * بوابات إصدار أندرويد (B9: ‏N41-02 استمرارية شهادة التوقيع + N41-03 المعماريات).
 *
 * الاستخدام:
 *   node android/tools/check-release-gates.mjs fingerprint <actual> [expected]
 *   node android/tools/check-release-gates.mjs apk-contents <unzip-l-output-file> [badging-file] [minSdk]
 *
 * fingerprint:
 *   - البصمة المتوقعة من متغيّر المستودع غير السرّي AGRI_ANDROID_CERT_SHA256
 *     (Settings → Secrets and variables → Actions → Variables). هي بصمة SHA-256
 *     لشهادة التوقيع اللي عند العملاء أصلاً — معلومة عامة (بتطلع من أي APK
 *     بـapksigner) مش سر، وعشان كده مكانها Variable مش Secret.
 *   - مفيش بصمة متوقعة مضمّنة في الكود ولا قيمة افتراضية: لو المتغيّر فاضي أو
 *     صيغته غلط أو البصمة الفعلية مختلفة، البوابة بتفشل. ده مقصود: بناء
 *     الإصدار مايعدّيش من غير ما حد يثبّت هوية الشهادة صراحة، فمفيش مفتاح
 *     جديد يتولّد أو يتبدّل بصمت ويطلع APK مايتركبش فوق نسخ العملاء.
 *   - الصيغ المقبولة للمتغيّر: 64 حرف hex، بنقطتين رأسيتين بين كل بايت أو من
 *     غير، حروف كبيرة أو صغيرة (زي مخرج keytool وapksigner بالظبط).
 *
 * apk-contents:
 *   - لازم lib/armeabi-v7a/*.so وlib/arm64-v8a/*.so موجودين، ومجموعة أسماء
 *     المكتبات واحدة في المعماريتين (مكتبة ناقصة في واحدة = تثبيت ينجح
 *     وانهيار عند أول فتح لقاعدة البيانات على أجهزة المعمارية الناقصة).
 *   - أي معمارية تانية (x86/x86_64) في الحزمة = فشل: الدعم المعلن ARM بس،
 *     والحزمة لازم تطابق الإعلان (انظر abiFilters في android/app/build.gradle).
 *   - لو اتمرّر ملف badging وminSdk متوقع، بيتقارن sdkVersion اللي في الحزمة
 *     فعلاً بالمتوقع من android/variables.gradle.
 */
import fs from 'node:fs';

const EXPECTED_ABIS = ['armeabi-v7a', 'arm64-v8a'];

function fail(title, message) {
  console.error(`::error title=${title}::${message}`);
  process.exit(1);
}

/** تطبيع بصمة: شيل النقطتين والمسافات، حروف صغيرة. بيرجع null لو مش 64 hex. */
export function normalizeFingerprint(raw) {
  if (typeof raw !== 'string') return null;
  const compact = raw.replace(/[:\s]/g, '').toLowerCase();
  return /^[0-9a-f]{64}$/.test(compact) ? compact : null;
}

function checkFingerprint(actualRaw, expectedRaw) {
  const expected = normalizeFingerprint(expectedRaw ?? '');
  if (!expected) {
    fail(
      'بصمة الشهادة المتوقعة مش مثبّتة',
      'متغيّر المستودع AGRI_ANDROID_CERT_SHA256 فاضي أو مش 64 حرف hex. ' +
        'دي بصمة SHA-256 لشهادة التوقيع اللي وقّعت النسخة المتثبتة عند العملاء ' +
        '(من cert-sha256.txt ساعة التوليد، أو من APK العميل: apksigner verify --print-certs). ' +
        'حطّها في Settings → Secrets and variables → Actions → Variables (متغيّر عادي مش سر). ' +
        'البناء واقف عن قصد: من غير تثبيت البصمة، مفتاح جديد ممكن يوقّع الإصدار بصمت ' +
        'والـAPK مايتركبش فوق نسخ العملاء.'
    );
  }
  const actual = normalizeFingerprint(actualRaw ?? '');
  if (!actual) {
    fail('بصمة فعلية مش مقروءة', 'البصمة المستخرجة من المفتاح/الحزمة مش 64 حرف hex — ماتعتمدش على الفحص ده.');
  }
  if (actual !== expected) {
    fail(
      'بصمة شهادة التوقيع مختلفة',
      `البصمة الفعلية ${actual} مش هي المتوقعة ${expected} (AGRI_ANDROID_CERT_SHA256). ` +
        'يعني المفتاح اللي بيوقّع مش هو مفتاح العملاء، والـAPK ده مايتركبش فوق النسخ المتثبتة ' +
        'إلا بإلغاء تثبيت يمسح بيانات المحل. وقّف، وراجع الأسرار الأربعة — ماتولّدش مفتاح جديد.'
    );
  }
  console.log(`بصمة شهادة التوقيع مطابقة للمتوقعة: ${actual}`);
  return actual;
}

/** استخراج مكتبات lib/<abi>/<name>.so من مخرج unzip -l أو قائمة مسارات. */
export function nativeLibsByAbi(listingText) {
  const byAbi = new Map();
  for (const match of listingText.matchAll(/(?:^|\s)lib\/([^/\s]+)\/([^\s/]+\.so)(?:\s|$)/gm)) {
    const [, abi, name] = match;
    if (!byAbi.has(abi)) byAbi.set(abi, new Set());
    byAbi.get(abi).add(name);
  }
  return byAbi;
}

function checkApkContents(listingPath, badgingPath, expectedMinSdk) {
  const listing = fs.readFileSync(listingPath, 'utf8');
  const byAbi = nativeLibsByAbi(listing);
  const present = [...byAbi.keys()].sort();

  for (const abi of EXPECTED_ABIS) {
    if (!byAbi.has(abi) || byAbi.get(abi).size === 0) {
      fail(
        'معمارية ناقصة في الحزمة',
        `مفيش مكتبات native لمعمارية ${abi} جوه الـAPK (الموجود: ${present.join(', ') || 'لا شيء'}). ` +
          'أجهزة المعمارية دي هترفض التثبيت. راجع abiFilters في android/app/build.gradle ' +
          'وإن مكتبة SQLCipher لسه بتشحن المعمارية دي.'
      );
    }
  }
  const unexpected = present.filter((abi) => !EXPECTED_ABIS.includes(abi));
  if (unexpected.length > 0) {
    fail(
      'معمارية غير معلنة في الحزمة',
      `الـAPK فيه مكتبات لمعماريات بره الدعم المعلن (${unexpected.join(', ')}). ` +
        `الدعم المعلن ${EXPECTED_ABIS.join(' + ')} بس — حدّث abiFilters والإعلان مع بعض أو شيل الزيادة.`
    );
  }
  const [first, second] = EXPECTED_ABIS.map((abi) => [...byAbi.get(abi)].sort());
  if (first.join('\n') !== second.join('\n')) {
    fail(
      'مكتبات native مش متماثلة بين المعماريتين',
      `${EXPECTED_ABIS[0]}: ${first.join(', ')} | ${EXPECTED_ABIS[1]}: ${second.join(', ')}. ` +
        'مكتبة ناقصة في معمارية معناها التثبيت ينجح والتطبيق يقع عند أول استخدام لها على أجهزة المعمارية دي.'
    );
  }
  console.log(`معماريات الحزمة: ${EXPECTED_ABIS.join(' + ')} — المكتبات: ${first.join(', ')}`);

  if (badgingPath && expectedMinSdk) {
    const badging = fs.readFileSync(badgingPath, 'utf8');
const m = badging.match(/^(?:sdkVersion|minSdkVersion):'(\d+)'/m);
    if (!m) fail('minSdk مش مقروء من الحزمة', 'مفيش سطر sdkVersion في مخرج aapt2 dump badging — ماتعتمدش على الفحص ده.');
    if (m[1] !== String(expectedMinSdk)) {
      fail(
        'minSdk الحزمة مختلف عن المعلن',
        `sdkVersion في الـAPK هو ${m[1]} والمتوقع ${expectedMinSdk} من android/variables.gradle. ` +
          'أجهزة أقدم من كده هترفض التثبيت من غير ما حد ياخد باله.'
      );
    }
    console.log(`minSdk الحزمة: ${m[1]} (مطابق لـandroid/variables.gradle)`);
  }
}

const [mode, ...args] = process.argv.slice(2);
if (mode === 'fingerprint') {
  // المتوقعة من الوسيط التاني أو من البيئة (الـworkflow بيمرّرها من vars).
  checkFingerprint(args[0], args[1] ?? process.env.AGRI_ANDROID_CERT_SHA256 ?? '');
} else if (mode === 'apk-contents') {
  if (!args[0]) fail('وسيط ناقص', 'apk-contents محتاج ملف مخرج unzip -l.');
  checkApkContents(args[0], args[1], args[2]);
} else {
  console.error('الاستخدام: check-release-gates.mjs fingerprint <actual> [expected] | apk-contents <listing> [badging] [minSdk]');
  process.exit(2);
}
