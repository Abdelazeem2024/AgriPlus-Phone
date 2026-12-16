/**
 * B9 (‏N41-02 + N41-03): بوابات استمرارية شهادة التوقيع ومعماريات الحزمة.
 *
 * عيبان: ١) استمرارية شهادة APK غير مثبتة — مفيش بصمة متوقعة بتتقارن،
 * وrelease من غير مفتاح كان بيطلع APK غير موقّع بصمت، وworkflow توليد
 * المفتاح كان ممكن يولّد هوية جديدة. ٢) نسخة 1.7.41 طلعت arm64 بس رغم
 * minSdk 23، وماكانش فيه abiFilters في الشجرة أصلاً فالمعماريات كانت رهن
 * إعدادات بره الشجرة.
 *
 * الحارس بيقيس البنية والسلوك، مش التعليقات:
 *  - abiFilters = armeabi-v7a + arm64-v8a، وminSdk 23.
 *  - version.gradle بيرفض الإعداد الجزئي وrelease من غير مفتاح.
 *  - الـworkflows بتقارن البصمة بمتغيّر المستودع AGRI_ANDROID_CERT_SHA256
 *    (vars مش secrets)، ومفيش بصمة مضمّنة في أي ملف بناء.
 *  - سكربت البوابات نفسه بيتنفّذ على حالات تركيبية: مطابقة/اختلاف/غياب
 *    بصمة، حزمة arm64 بس، معمارية زيادة، minSdk مختلف.
 * اللي الحارس مايقدرش يقيسه: بصمة العملاء الحقيقية وبناء APK فعلي وتثبيت
 * فوق نسخة سابقة على جهاز — دي خطوات موثقة في android/اقرأني-بناء-الهاتف.md.
 */
import assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const appGradle = read('android/app/build.gradle');
const variables = read('android/variables.gradle');
const versionGradle = read('build/android/version.gradle');
const buildYml = read('.github/workflows/build-android.yml');
const setupYml = read('.github/workflows/android-signing-key-setup.yml');
const generateYml = read('.github/workflows/generate-release-key.yml');

// ── N41-03: معماريات معلنة صراحة وminSdk ────────────────────────────────
const abi = appGradle.match(/^\s*abiFilters\s+([^\n]+)/m);
assert.ok(abi, 'abiFilters موجودة في android/app/build.gradle');
assert.ok(abi[1].includes("'armeabi-v7a'"), 'armeabi-v7a (32-بت) في abiFilters');
assert.ok(abi[1].includes("'arm64-v8a'"), 'arm64-v8a في abiFilters');
assert.ok(!/x86/.test(abi[1]), 'x86/x86_64 بره الدعم المعلن');
assert.ok(/minSdkVersion\s*=\s*23\b/.test(variables), 'minSdk 23 في variables.gradle');
assert.ok(buildYml.includes('check-release-gates.mjs apk-contents'),
  'بوابة محتوى الحزمة (معماريات + minSdk) شغالة بعد البناء');
assert.ok(buildYml.includes("'build/android/**'"),
  'تغيير build/android/** بيشغّل بناء الهاتف (version.gradle جزء من البناء)');

// ── N41-02: مفيش release غير موقّع بصمت ─────────────────────────────────
assert.ok(versionGradle.includes('taskGraph.whenReady'), 'version.gradle فيه بوابة مهام release');
assert.ok(/assemble\|bundle\|package\|sign/.test(versionGradle), 'البوابة بتغطي مهام release');
assert.ok(versionGradle.includes('إعداد توقيع الإصدار ناقص'), 'الإعداد الجزئي بيفشل بصوت عالي');
assert.ok(!/if\s*\(System\.getenv\("AGRI_ANDROID_KEYSTORE"\)\)\s*\{\s*\n\s*storeFile/.test(versionGradle),
  'مفيش بلوك توقيع فاضي صامت زي قبل كده');

// ── N41-02: بصمة متوقعة من متغيّر غير سرّي، ومفيش بصمة مضمّنة ──────────
for (const [name, yml] of [['build-android', buildYml], ['android-signing-key-setup', setupYml], ['generate-release-key', generateYml]]) {
  assert.ok(yml.includes('vars.AGRI_ANDROID_CERT_SHA256'), `${name}: البصمة من vars.AGRI_ANDROID_CERT_SHA256`);
  assert.ok(!yml.includes('secrets.AGRI_ANDROID_CERT_SHA256'), `${name}: البصمة مش سر`);
}
assert.ok((buildYml.match(/check-release-gates\.mjs fingerprint/g) || []).length >= 2,
  'البصمة بتتقارن قبل البناء (المفتاح) وبعده (الحزمة)');
assert.ok(generateYml.includes('هوية التطبيق مثبّتة أصلاً'),
  'workflow التوليد بيرفض لو البصمة مثبّتة');
for (const [name, text] of [['build-android.yml', buildYml], ['version.gradle', versionGradle], ['app/build.gradle', appGradle]]) {
  assert.ok(!/AGRI_ANDROID_CERT_SHA256\s*[:=]\s*['"]?[0-9a-fA-F:]{64}/.test(text),
    `${name}: مفيش بصمة مضمّنة في الكود`);
}

// ── سلوك سكربت البوابات على حالات تركيبية (بصمة اختبار مش بصمة حقيقية) ──
const checker = path.join(root, 'android/tools/check-release-gates.mjs');
const run = (args) => spawnSync('node', [checker, ...args], { encoding: 'utf8' });
const fpA = 'ab'.repeat(32);
const fpColon = fpA.replace(/../g, '$&:').slice(0, -1).toUpperCase();
assert.strictEqual(run(['fingerprint', fpColon, fpA]).status, 0, 'بصمة مطابقة (نقطتين وحروف كبيرة) تعدّي');
assert.notStrictEqual(run(['fingerprint', fpA, '']).status, 0, 'بصمة متوقعة فاضية تفشل');
assert.notStrictEqual(run(['fingerprint', fpA, 'cd'.repeat(32)]).status, 0, 'بصمة مختلفة تفشل');
assert.notStrictEqual(run(['fingerprint', fpA, 'مش-بصمة']).status, 0, 'صيغة غلط تفشل');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'b9-guard-'));
try {
  const list = (name, lines) => {
    const f = path.join(tmp, name);
    fs.writeFileSync(f, lines.join('\n') + '\n');
    return f;
  };
  const badging = list('badging.txt', ["package: name='com.agriplus.app'", "sdkVersion:'23'"]);
  const okList = list('ok.txt', [
    'lib/armeabi-v7a/libsqlcipher.so',
    'lib/arm64-v8a/libsqlcipher.so',
    'assets/public/index.html',
  ]);
  assert.strictEqual(run(['apk-contents', okList, badging, '23']).status, 0,
    'حزمة بالمعماريتين وminSdk 23 تعدّي');
  const arm64Only = list('arm64.txt', ['lib/arm64-v8a/libsqlcipher.so']);
  assert.notStrictEqual(run(['apk-contents', arm64Only]).status, 0, 'حزمة arm64 بس تفشل (N41-03)');
  const withX86 = list('x86.txt', [
    'lib/armeabi-v7a/libsqlcipher.so',
    'lib/arm64-v8a/libsqlcipher.so',
    'lib/x86_64/libsqlcipher.so',
  ]);
  assert.notStrictEqual(run(['apk-contents', withX86]).status, 0, 'معمارية بره المعلن تفشل');
  const asymmetric = list('asym.txt', [
    'lib/armeabi-v7a/libsqlcipher.so',
    'lib/arm64-v8a/libsqlcipher.so',
    'lib/arm64-v8a/libextra.so',
  ]);
  assert.notStrictEqual(run(['apk-contents', asymmetric]).status, 0, 'مكتبات مش متماثلة تفشل');
  assert.notStrictEqual(run(['apk-contents', okList, badging, '26']).status, 0, 'minSdk مختلف يفشل');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log('PASS B9: abiFilters armeabi-v7a+arm64-v8a مع minSdk 23، وبوابة بصمة AGRI_ANDROID_CERT_SHA256 (vars) قبل البناء وبعده، ورفض release غير موقّع/إعداد جزئي/توليد مفتاح بعد تثبيت الهوية، وسلوك البوابات مقاس على 9 حالات تركيبية');
