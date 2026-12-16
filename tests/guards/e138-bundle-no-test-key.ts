/**
 * E138: الباندل المشحون مفيهوش أي مسار بيقبل مفتاح تجريبي.
 *
 * المفتاح البديل للاختبار (`publicKeyHex` في خيارات التحقق) موجود في الكود
 * المصدري عشان الحراس تقدر توقّع بكود تجريبي، ومقفول بـ`process.env.NODE_ENV === 'test'`.
 * الحارس ده بيثبت إن القفل ده **بيتحسم وقت البناء**: الباندل المنتَج مالوش أي
 * إشارة لـ`process.env` ولا `NODE_ENV`، يعني الشرط بقى `false` ثابت ومفيش طريقة
 * من جوه التطبيق تفتح المسار.
 *
 * وبيتأكد كمان إن مسار التطبيق الحقيقي (`AppContext` و`storage`) بينادي التحقق
 * من غير أي مفتاح بديل.
 */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../..');
const assetsDir = path.join(root, 'dist/assets');

// الباندل بيتولد بـ`npm run build`. لو مش موجود، الحارس مامعاه حاجة يقيسها.
if (!fs.existsSync(assetsDir)) {
  console.log('SKIP E138: الباندل مش مبني (dist/assets مش موجود) — الحارس ده بيتشغل بعد npm run build');
  process.exit(77);
}
const bundles = fs.readdirSync(assetsDir).filter((f) => f.endsWith('.js'));
assert.ok(bundles.length > 0, 'فيه ملفات JS في الباندل');
const sources = bundles.map((f) => ({ file: f, text: fs.readFileSync(path.join(assetsDir, f), 'utf8') }));
const all = sources.map((s) => s.text).join('\n');
const entry = sources.find((s) => /^index-.*\.js$/.test(s.file));
assert.ok(entry, 'باندل الدخول (index-*.js) موجود');

// ── ١) القفل اتحسم وقت البناء ─────────────────────────────────────────
assert.strictEqual(/process\.env/.test(all), false,
  'الباندل فيه إشارة لـprocess.env — معناها إن قفل المفتاح التجريبي ممكن يتفتح وقت التشغيل');
assert.strictEqual(/NODE_ENV/.test(all), false,
  'الباندل فيه NODE_ENV — معناها إن شرط «الاختبار» ماتحسمش وقت البناء');

// ── ٢) المصدر نفسه: القفل واحد ومكتوب صريح ────────────────────────────
const licenseSrc = fs.readFileSync(path.join(root, 'src/lib/mobileLicense.ts'), 'utf8');
assert.ok(/const TEST_KEY_OVERRIDE = \(\(\) => \{/.test(licenseSrc), 'القفل معرّف في مكان واحد (TEST_KEY_OVERRIDE)');
assert.ok(/process\.env\.NODE_ENV === 'test'/.test(licenseSrc), 'والقفل بيربط على وضع الاختبار صراحةً');
assert.ok(/const override = TEST_KEY_OVERRIDE \? options : undefined;/.test(licenseSrc),
  'ومفيش أي مسار بياخد المفتاح البديل غير من القفل ده');

// ── ٣) مسار التطبيق الحقيقي بينادي التحقق بلا مفتاح بديل ───────────────
const ctxSrc = fs.readFileSync(path.join(root, 'src/store/AppContext.tsx'), 'utf8');
const appCalls = [...ctxSrc.matchAll(/verifyMobileLicenseCode\(([^;]*?)\);/g)].map((m) => m[1]);
assert.ok(appCalls.length >= 1, 'فيه نداء تحقق في مسار التطبيق');
for (const call of appCalls) {
  assert.ok(!/publicKeyHex|products\s*:/.test(call), 'مسار التطبيق مابيمرّرش مفتاح ولا منتجات بديلة: ' + call.slice(0, 80));
}
const storageSrc = fs.readFileSync(path.join(root, 'src/db/storage.ts'), 'utf8');
assert.ok(/verify: typeof verifyMobileLicenseCode = verifyMobileLicenseCode/.test(storageSrc),
  'storage بيمرّر التحقق الحقيقي افتراضياً (التبديل للاختبار بس بتمرير دالة تانية)');

// ── ٤) مفتاح التحديث التجريبي مش في الباندل ────────────────────────────
// الحارس e136 بيوقّع بمفتاح تجريبي بيتولّد كل تشغيل؛ هنا بنتأكد إن مفيش مفتاح
// تحديث مدفون في الباندل (المفتاح بيتقرا من ملف إعداد وقت التشغيل، مش ثابت).
const appUpdateSrc = fs.readFileSync(path.join(root, 'src/lib/appUpdate.ts'), 'utf8');
assert.ok(/loadUpdatePublicKey/.test(appUpdateSrc), 'مفتاح التحديث بيتقرا من ملف إعداد');
assert.strictEqual(/const\s+UPDATE_PUBLIC_KEY\s*=\s*'[0-9a-f]{64}'/i.test(appUpdateSrc), false,
  'مفيش مفتاح تحديث ثابت مدفون في الكود');

console.log(`PASS E138: الباندل المشحون (${bundles.length} ملف JS) مالوش process.env ولا NODE_ENV، وقفل المفتاح التجريبي واحد ومربوط بوضع الاختبار، ومسار التطبيق مابيمرّرش مفتاح بديل`);
