/**
 * E135: رقم إصدار أندرويد بلا تصادم، وترتيب إعداد R8 محمي.
 *
 * عيبان مقيسان (مراجعة مستقلة، ١٣ ديسمبر):
 *  ١) صيغة `versionCode` كانت major×10000 + minor×100 + patch ⇒ **1.7.100 = 10800
 *     = 1.8.0**. إصداران برقم واحد، وأندرويد يرفض التحديث (أو يقبل الغلط).
 *  ٢) `build/android/version.gradle` بيعلن `minifyEnabled true`، و`app/build.gradle`
 *     بيقفله بعديه. الترتيب ده هو اللي بينجد جسر SQLite من R8؛ أي إعادة ترتيب
 *     بتشغّل R8 على جسر بيتنادى بالانعكاس.
 *
 * الحارس ده بيقرا الملفين ويقيس الأرقام بنفسه (مش بيثق في تعليق):
 *  - بيستخرج ثوابت الصيغة من `app/build.gradle` ويحسب إصدارات حقيقية، ويتأكد إنها
 *    تصاعدية ومفيش تصادم (1.7.6 < 1.7.100 < 1.8.0 < 1.9.0).
 *  - بيتأكد إن `apply from: version.gradle` قبل بلوك `android {`، وإن آخر إعلان
 *    لـ`minifyEnabled` في الملف هو `false` (يعني R8 مقفول فعلاً).
 */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../..');
const appGradle = fs.readFileSync(path.join(root, 'android/app/build.gradle'), 'utf8');
const versionGradle = fs.readFileSync(path.join(root, 'build/android/version.gradle'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

// ── ١) الصيغة: استخرج الثوابت من الملف نفسه ────────────────────────────
const formula = appGradle.match(/agriVersionCode\s*=\s*(.+)/);
assert.ok(formula, 'معادلة versionCode موجودة في android/app/build.gradle');
const expr = formula![1].trim();
const consts = [...expr.matchAll(/agriParts\[(\d)\]\s*\*\s*(\d+)/g)].map((m) => ({ index: Number(m[1]), mult: Number(m[2]) }));
assert.strictEqual(consts.length, 3, 'المعادلة فيها تلات حدود (major/minor/patch)، لقيت ' + consts.length);
const mult = [0, 0, 0];
for (const c of consts) mult[c.index] = c.mult;
const codeOf = (major: number, minor: number, patch: number) =>
  major * mult[0] + minor * mult[1] + patch * mult[2];

// الحدود اللي الصيغة لازم تستوعبها: ٩٩٩ تعديل لكل إصدار فرعي و٩٩ إصدار فرعي
assert.ok(mult[2] * 999 < mult[1], `patch×999 (${mult[2] * 999}) لازم يفضل أصغر من خطوة minor (${mult[1]})`);
assert.ok(mult[1] * 99 < mult[0], `minor×99 (${mult[1] * 99}) لازم يفضل أصغر من خطوة major (${mult[0]})`);

// حالات التصادم القديمة: 1.7.100 كان يساوي 1.8.0
const seq = [
  [1, 7, 6], [1, 7, 99], [1, 7, 100], [1, 7, 999], [1, 8, 0], [1, 9, 0], [2, 0, 0]
];
for (let i = 1; i < seq.length; i++) {
  const prev = codeOf(seq[i - 1][0], seq[i - 1][1], seq[i - 1][2]);
  const cur = codeOf(seq[i][0], seq[i][1], seq[i][2]);
  assert.ok(cur > prev,
    `${seq[i - 1].join('.')} = ${prev} لازم يبقى أصغر من ${seq[i].join('.')} = ${cur} — الصيغة بتتصادم`);
}

// رقم الإصدار الحالي بيتحسب من package.json
const parts = String(pkg.version).split('.').map(Number);
assert.strictEqual(parts.length, 3, 'package.json فيه major.minor.patch');
const current = codeOf(parts[0], parts[1], parts[2]);
assert.ok(current > 10706, `رقم الإصدار الحالي ${current} لازم يبقى أكبر من 10706 (اللي اتسلّم) عشان التحديث يُقبل`);

// حدود الصيغة معلنة في الملف نفسه (فشل بناء واضح مش رقم ملخبط)
assert.ok(/major≤999/.test(appGradle), 'الملف بيعلن حدود الصيغة (major≤999، minor≤99، patch≤999)');
assert.ok(/GradleException/.test(appGradle), 'وفيه فشل بناء واضح لو الرقم خرج عن الحدود');

// نفس الصيغة في كود التطبيق (المقارنة «البيان أحدث من الحالي» بتستخدمها)
const tsSource = fs.readFileSync(path.join(root, 'src/lib/appUpdate.ts'), 'utf8');
const tsFormula = tsSource.match(/return \(parts\[0\] \|\| 0\) \* (\d+) \+ \(parts\[1\] \|\| 0\) \* (\d+) \+ \(parts\[2\] \|\| 0\) \* (\d+)/);
assert.ok(tsFormula, 'صيغة versionCode موجودة في src/lib/appUpdate.ts');
assert.deepStrictEqual(
  [Number(tsFormula![1]), Number(tsFormula![2]), Number(tsFormula![3])],
  mult,
  'صيغة الهاتف في appUpdate.ts لازم تطابق صيغة أندرويد في build.gradle'
);

// حدود عليا: الرقم مايعديش int32 (قيمة versionCode في أندرويد) ولا حدود الصيغة
assert.ok(codeOf(999, 99, 999) < 2147483647, 'أقصى رقم ممكن في الصيغة أقل من int32');
assert.ok(/agriParts\[0\] > 999 \|\| agriParts\[1\] > 99 \|\| agriParts\[2\] > 999/.test(appGradle),
  'حدود الصيغة مفروضة في gradle نفسه (فشل بناء بدري، مش على جهاز البناء متأخر)');

// ── ٢) ترتيب R8: apply قبل بلوك android، وآخر إعلان minifyEnabled=false ──
const applyIdx = appGradle.indexOf('apply from: "../../build/android/version.gradle"');
const androidBlock = appGradle.match(/^android\s*\{/m);
assert.ok(androidBlock, 'بلوك android موجود');
const androidIdx = androidBlock!.index!;
assert.ok(applyIdx >= 0, 'app/build.gradle بيطبّق version.gradle');
assert.ok(androidIdx > applyIdx, 'الـapply قبل بلوك android (الترتيب اللي بينجد جسر SQLite)');
assert.ok(/minifyEnabled\s+true/.test(versionGradle), 'version.gradle بيعلن R8 شغّال (اللي لازم يتقفل بعده)');
const minifyDecls = [...appGradle.matchAll(/minifyEnabled\s+(true|false)/g)].map((m) => m[1]);
assert.ok(minifyDecls.length >= 1, 'app/build.gradle بيعلن minifyEnabled');
assert.strictEqual(minifyDecls[minifyDecls.length - 1], 'false',
  'آخر إعلان minifyEnabled في app/build.gradle لازم يكون false — وإلا R8 بيشتغل على الجسر');
assert.ok(/e135/.test(versionGradle), 'version.gradle بينبّه إن الحارس e135 بيحمي الترتيب');

console.log(`PASS E135: versionCode بلا تصادم (1.7.6=${codeOf(1, 7, 6)}، 1.7.100=${codeOf(1, 7, 100)}، 1.8.0=${codeOf(1, 8, 0)}) والحالي ${current}، وترتيب R8 محمي (apply قبل android، وآخر إعلان minifyEnabled=false)`);
