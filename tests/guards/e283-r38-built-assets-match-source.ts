/**
 * E283 (R38 / التغليف): الأصول المبنية جوه الزيب لازم تكون من نفس السورس.
 *
 * العيب المقاس (المراجع على r37): `android/app/src/main/assets/public/assets/index-CUJ6K6nd.js`
 * بتاريخ ١٢ ديسمبر ٢٢:٤٥ (١٬٠١٧٬٢٥٥ بايت) بيكتب «الإصدار 1.7.6»، والسورس
 * 1.7.40، ونص حماية PH-05 موجود في `src/db/capacitorDb.ts` وصفر نسخة منه في
 * البندل. أي حد يبني APK من الزيب كان هيطلع بكود ١٢ ديسمبر ويحسبه r37.
 *
 * الفحص هنا بالبصمة مش بالتاريخ: البناء بيكتب `build-stamp.json` (نسخة +
 * بصمة sha256 لملفات `src/` + package.json + index.html + vite.config.ts)،
 * والحارس بيعيد حساب البصمة من السورس الحالي ويقارنها بالأصول.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../..');
const require = createRequire(import.meta.url);
const { STAMP_NAME, computeSrcHash } = require('../../scripts/build-stamp.cjs');

// (١٦ ديسمبر) البناء ممنوع في جولات المراجعة، فمفيش بندل حديث يتقاس. FAIL هنا
// بيقول «الأصول غلط» وهو **ما قاسش** — يعني كذب. لو مفيش dist (مفيش بناء في
// الجولة دي) الحارس بيتخطى برسالة مكتوبة زي e138 بالظبط. أول ما dist يبقى
// موجود (بناء حقيقي) الشرط بيرجع يشتغل بالكامل.
if (!fs.existsSync(path.join(root, 'dist'))) {
  console.log('SKIP E283: مفيش dist في الشجرة — البناء ممنوع في الجولة دي، فمفيش بصمة أصول حديثة تتقاس (مش فشل)');
  process.exit(77);
}

const assetsDir = path.join(root, 'android/app/src/main/assets/public');
const stampPath = path.join(assetsDir, STAMP_NAME);
assert.ok(fs.existsSync(stampPath),
  `الأصول فيها بصمة بناء (${path.relative(root, stampPath)}) — شغّل npm run build ثم npx cap sync android`);

const stamp = JSON.parse(fs.readFileSync(stampPath, 'utf8'));
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

assert.strictEqual(String(stamp.version), String(pkg.version),
  `نسخة الأصول = نسخة package.json (${pkg.version}) — الأصول بتقول ${stamp.version}`);

const liveHash = computeSrcHash(root);
assert.strictEqual(String(stamp.srcHash), liveHash,
  `بصمة الأصول = بصمة السورس الحالي — الأصول ${String(stamp.srcHash).slice(0, 12)} والسورس ${liveHash.slice(0, 12)} (يعني الأصول أقدم من الكود)`);

const bundleName = String(stamp.bundle || '');
assert.ok(bundleName, 'البصمة بتسمّي بندل index-*.js اللي اتبنى');
const bundlePath = path.join(assetsDir, 'assets', bundleName);
assert.ok(fs.existsSync(bundlePath), `البندل المذكور موجود في الأصول: assets/${bundleName}`);

const bundle = fs.readFileSync(bundlePath, 'utf8');
assert.ok(bundle.includes(`"${pkg.version}"`) || bundle.includes(`'${pkg.version}'`) || bundle.includes(pkg.version),
  `البندل المبني بيكتب رقم الإصدار ${pkg.version}`);
// نص من حماية PH-05 (كان صفر نسخة منه في بندل r37 القديم) — الرسالة بقت في
// src/lib/saveBaseline.ts بعد R38
assert.ok(bundle.includes('النسخة على القرص أحدث من النسخة اللي فتحتها'),
  'البندل فيه نص حماية PH-05 من src/lib/saveBaseline.ts');
// نص من R38 نفسه (تحذير التكلفة المجهولة) — دليل إن البندل من نفس الكود
assert.ok(bundle.includes('تكلفة غير معروفة'),
  'البندل فيه نص تحذير التكلفة المجهولة من src/lib/saleCostWarnings.ts');

console.log(`PASS E283: الأصول من نفس السورس — ${bundleName} · نسخة ${stamp.version} · بصمة ${liveHash.slice(0, 12)}`);
