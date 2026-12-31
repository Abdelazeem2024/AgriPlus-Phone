/**
 * E1036: فئات فشل CI المستقبلية (مراجعة تطابق البناء 2026-12-31).
 * كل فئة اتقاست فعلاً على الشجرة قبل الإصلاح:
 *  ١) قنابل تاريخ: حراس «مستقبل» بتاريخ ثابت (e430/e972: 2026-12-31 صار
 *     ماضياً من 2027-01-01 فالحارس يفرغ؛ e296/e373/e395: يقلب أحمر بعد
 *     مروره). القاعدة: أي تعيين future/FUTURE بتاريخ حرفي ممنوع — نسبي دائماً.
 *     (e136 مستثنى: بيحقن NOW ثابتاً فمستقبله نسبي لوقته المحقون.)
 *  ٢) مسارات تشغيل الـworkflow: تعديل tools/electron/assets/build وحده كان
 *     لا يشغّل بناء الهاتف أصلاً (حراس مكسورة لا تُرى).
 *  ٣) بيان سلامة electron قديم (main/preload اتعدّلوا والبصمات لأ) — إعادة
 *     حساب sha256 فعلياً ومقارنة، مش قراءة نص.
 *  ٤) أسطح الإصدار: package.json = lock (موضعان) = README = version.gradle
 *     = كتلة android (versionName + versionCode بالصيغة) — أي سطح ينسى
 *     وقت الرفع يقلب أحمر هنا بدل CI/الجهاز.
 *  ٥) GUARDS.txt كان 494 سطراً والحراس 565+ (قائمة قديمة لا مرجع لها) —
 *     لازم تطابق قائمة ملفات e*.ts الفعلية.
 *  ٦) .gitattributes يثبّت LF (وCRLF للـ.bat) حتى لا تقلب بصمات/نصوص
 *     حمراء بعد رفع/استنساخ ويندوز.
 *  ٧) مفاتيح YAML مكررة في الـworkflows وأفعال بلا تثبيت إصدار (@main).
 */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../..');
// ملف مخفي جديد (.gitattributes) سقط عند رفع الحزمة من الويب في CI 1.7.57
// فانهار الحارس بـENOENT خام لا يسمّي السبب ولا الحل. أي ملف مفقود هنا
// يفشل برسالة تسمّيه وتسمّي طريق رفعه، لا بخطأ نظام ملفات.
const read = (f: string) => {
  const p = path.join(root, f);
  assert.ok(fs.existsSync(p),
    `الملف «${f}» مفقود من المستودع — الملفات المخفية (التي تبدأ بنقطة) قد تسقط عند رفع الحزمة من الويب. ارفعه وحده بمساره الكامل «${f}» (إنشاء ملف جديد بهذا المسار في GitHub) ثم أعد البناء`);
  return fs.readFileSync(p, 'utf8');
};

// ١) قنابل التاريخ
const INJECTED_NOW = new Set(['e136-update-gate.ts']);
for (const f of fs.readdirSync(here).filter(x => /^e\d+.*\.ts$/.test(x))) {
  if (INJECTED_NOW.has(f)) continue;
  const text = read('tests/guards/' + f);
  const bomb = text.match(/\b(?:future|FUTURE|futureDay)\s*=\s*'\d{4}-\d{2}-\d{2}/);
  assert.ok(!bomb, `${f}: تاريخ مستقبل ثابت «${bomb?.[0]}» — لازم نسبي لليوم وإلا يفرغ/يقلب أحمر مع مرور الوقت`);
}

// ١ب) جرد الملفات المخفية: كل ملف يبدأ بنقطة في الشجرة لازم يكون في
// المستودع — سقوط أي واحد عند الرفع يفشل هنا باسمه وطريق رفعه.
for (const hidden of ['.gitattributes', '.gitignore', '.nvmrc', '.oxlintrc.json',
  'android/.gitignore', 'android/app/.gitignore']) read(hidden);

// ٢) مسارات التشغيل
const wf = read('.github/workflows/build-android.yml');
for (const p of ['src/**', 'android/**', 'tests/**', 'tools/**', 'electron/**', 'assets/**', 'build/**', 'shared/**', 'scripts/**', 'package.json', 'package-lock.json', '.nvmrc', '.gitattributes']) {
  assert.ok(wf.includes(`- '${p}'`), `build-android.yml: مسار التشغيل ${p} موجود (غيابه = تعديل لا يشغّل البناء)`);
}
assert.ok(/node-version-file:\s*'\.nvmrc'/.test(wf), 'Node من .nvmrc مصدر واحد');
assert.ok(/TZ:\s*Africa\/Cairo/.test(wf), 'TZ القاهرة على خطوة الاختبارات');

// ٣) بيان السلامة بالحساب الفعلي
const manifest = JSON.parse(read('electron/integrity-manifest.json'));
for (const [k, v] of Object.entries(manifest)) {
  const p = fs.existsSync(path.join(root, k)) ? k : 'electron/' + k;
  const h = crypto.createHash('sha256').update(read(p)).digest('hex');
  assert.strictEqual(h, v, `integrity-manifest: بصمة ${k} مطابقة للملف الحالي (شغّل npm run integrity:source)`);
}

// ٤) أسطح الإصدار
const pkg = JSON.parse(read('package.json'));
const lock = JSON.parse(read('package-lock.json'));
const [maj, min, pat] = String(pkg.version).split('.').map(Number);
assert.strictEqual(lock.version, pkg.version, 'package-lock version = package.json');
assert.strictEqual(lock.packages[''].version, pkg.version, 'package-lock packages[""] version = package.json');
assert.ok(read('README.md').includes(`**${pkg.version}**`), 'README بيقول نفس الإصدار');
assert.ok(read('build/android/version.gradle').includes(`versionName "${pkg.version}"`), 'version.gradle versionName = package.json');
assert.strictEqual(pkg.build.android.versionName, pkg.version, 'كتلة android versionName = الإصدار');
assert.strictEqual(pkg.build.android.versionCode, maj * 1000000 + min * 10000 + pat * 10, 'versionCode بالصيغة major×1000000+minor×10000+patch×10');
assert.strictEqual(read('.nvmrc').trim(), '22.24.0', '.nvmrc مثبت');
assert.ok(String(pkg.engines.node).includes('22.24.0'), 'engines.node يطابق .nvmrc');
// القفل متزامن مع الحزم المعلنة (npm ci يفشل لو اختلفا)
for (const k of ['dependencies', 'devDependencies']) {
  assert.deepStrictEqual(lock.packages[''][k], pkg[k], `package-lock ${k} = package.json (npm ci)`);
}

// ٥) GUARDS.txt = الواقع
const actual = fs.readdirSync(here).filter(x => /^e\d+.*\.ts$/.test(x)).sort();
const listed = read('tests/guards/GUARDS.txt').trim().split('\n').map(s => s.trim()).filter(Boolean);
assert.deepStrictEqual(listed, actual, `GUARDS.txt (${listed.length}) = ملفات الحراس الفعلية (${actual.length})`);

// ٦) نهايات الأسطر
const ga = read('.gitattributes');
assert.ok(/\* text=auto eol=lf/.test(ga), '.gitattributes: LF افتراضي');
assert.ok(/\*\.bat text eol=crlf/.test(ga), '.gitattributes: bat بـCRLF');
for (const f of ['package.json', '.github/workflows/build-android.yml', 'src/store/AppContext.tsx']) {
  assert.ok(!read(f).includes('\r\n'), `${f}: بلا CRLF في الشجرة`);
}

// ٧) workflows: لا مفاتيح مكررة على نفس المستوى، لا أفعال عائمة
for (const f of fs.readdirSync(path.join(root, '.github/workflows')).filter(x => x.endsWith('.yml'))) {
  const lines = read('.github/workflows/' + f).split('\n');
  const topKeys = lines.filter(l => /^[A-Za-z][\w-]*:/.test(l)).map(l => l.split(':')[0]);
  assert.strictEqual(new Set(topKeys).size, topKeys.length, `${f}: مفاتيح عليا مكررة (${topKeys.join(',')}) تكسر YAML بصمت`);
  const text = lines.join('\n');
  assert.ok(!/uses:\s*\S+@(main|master)\b/.test(text), `${f}: مفيش فعل مربوط بفرع عائم`);
  assert.ok(!/run:\s*npm install\b/.test(text), `${f}: npm ci مش install`);
}

console.log(`PASS E1036: CI parity — بلا قنابل تاريخ، مسارات تشغيل كاملة، بيان سلامة محسوب (${Object.keys(manifest).length} ملف)، أسطح إصدار ${pkg.version} متطابقة، GUARDS.txt=${actual.length}، LF مثبت`);
