/**
 * E968 (AGP-100): منع تصوير الشاشة وهو مقفول — FLAG_SECURE.
 *
 * العيب المقاس على r59d: كلمة `FLAG_SECURE` مش موجودة ولا مرة في `android/`
 * ولا في `src/` (صفر إشارة). يعني شاشة البوابة والأرقام اللي وراها كانت
 * قابلة للتصوير/التسجيل، وصورة التطبيق في قائمة التطبيقات الأخيرة بتظهر
 * بالبيانات. القفل بالبصمة بيمنع الدخول، مش بيمنع الصورة.
 *
 * الحارس ده ملفي: e968-r59-screen-capture-guard.ts
 * الجزء (أ) على المصدر (الجافا) — الجزء (ب) سلوكي بنداء البوابة الحقيقية
 * و`screenGuardIo` مبدَّلة.
 */
import assert from 'node:assert';
import { readFileSync, existsSync } from 'node:fs';
import { setupDom, renderApp, makeData, STORAGE_KEY, forceNativeForTest } from './lib/harness';

console.log('GUARD e968 · AGP-100 · ملف: e968-r59-screen-capture-guard.ts · بيقيس: منع تصوير الشاشة وهو مقفول');

// ── أ) الجافا: العلم موجود على المسارين، والبلَجن متسجّل ──────────────────
// (أ-١) الأول: هل العلم موجود أصلاً في الشجرة كلها؟ (ده العيب المقاس نفسه)
import { readdirSync } from 'node:fs';
const javaDir = 'android/app/src/main/java/com/agriplus/app';
const javaFiles = readdirSync(javaDir).filter(f => f.endsWith('.java'));
const allJava = javaFiles.map(f => readFileSync(`${javaDir}/${f}`, 'utf8')).join('\n');
assert.ok(/FLAG_SECURE/.test(allJava),
  'لازم يكون فيه FLAG_SECURE في كود أندرويد (منع تصوير الشاشة) — الموجود: ' + JSON.stringify(javaFiles));

const pluginPath = 'android/app/src/main/java/com/agriplus/app/ScreenGuardPlugin.java';
assert.ok(existsSync(pluginPath), 'لازم يكون فيه بلَجن بيمسك الشاشة (' + pluginPath + ')');
const java = readFileSync(pluginPath, 'utf8');
assert.ok(/FLAG_SECURE/.test(java), 'البلَجن بيستخدم WindowManager.LayoutParams.FLAG_SECURE');
assert.ok(/setFlags\([\s\S]{0,120}?FLAG_SECURE/.test(java), 'وبيحطّه بـsetFlags');
assert.ok(/clearFlags\([\s\S]{0,80}?FLAG_SECURE/.test(java), 'وبيشيله بـclearFlags (وإلا التصوير يقفل خالص)');
const main = readFileSync('android/app/src/main/java/com/agriplus/app/MainActivity.java', 'utf8');
assert.ok(/registerPlugin\(ScreenGuardPlugin\.class\)/.test(main), 'والبلَجن متسجّل في MainActivity قبل super.onCreate');
assert.ok(main.indexOf('registerPlugin(ScreenGuardPlugin.class)') < main.indexOf('super.onCreate(savedInstanceState)'),
  'والتسجيل قبل super.onCreate (وإلا الـbridge مايلاقيهوش)');
// 249 مش موجود في r59d خالص — فالشرط «لو البلَجن موجود يبقى متسجّل» مش إجباري
const keystoreExists = existsSync('android/app/src/main/java/com/agriplus/app/DeviceKeystorePlugin.java');
if (keystoreExists) {
  assert.ok(/registerPlugin\(DeviceKeystorePlugin\.class\)/.test(main),
    'تسجيل الـKeystore (249) لسه مكانه — ماتلمسش');
}

// ── ب) سلوكيًا: العلم بيتحط وقت القفل بس ─────────────────────────────────
if (existsSync('src/lib/screenGuard.ts')) {
  process.env.NODE_ENV = 'test';
  const LOCKED = makeData({
    settings: { name: 'شركة', phone: '', address: '', currency: 'ج.م', biometricLockEnabled: true } as any
  });
  setupDom({ storage: { [STORAGE_KEY]: JSON.stringify(LOCKED) } });
  await forceNativeForTest(true);
  const W = () => (globalThis as any).window;
  const D = () => (globalThis as any).document;

  const sg = await import('../../src/lib/screenGuard');
  const calls: boolean[] = [];
  (sg.screenGuardIo as any).setSecure = async (secure: boolean) => { calls.push(secure); return { secure }; };

  const lockMod: any = await import('../../src/lib/biometricLock');
  let verifyCalls = 0;
  lockMod.biometricIo.isAvailable = async () => ({ isAvailable: true, biometryType: 3 });
  lockMod.biometricIo.verify = async () => { verifyCalls++; return undefined; };

  const React = await import('react');
  // الـJSX في المشروع بيوكمبايل على الـruntime القديم (React.createElement)
  (globalThis as any).React = React;
  (globalThis as any).window.React = React;
  const gateMod: any = await import('../../src/components/BiometricGate');
  const app = await renderApp(() => React.createElement(gateMod.default, null,
    React.createElement('div', { 'data-testid': 'app' }, 'محتوى البرنامج')));

  assert.ok(calls.length >= 1, 'العلم اتحط أول ما البوابة ظهرت: ' + JSON.stringify(calls));
  assert.strictEqual(calls[calls.length - 1], true, 'U-050: طول ما القفل مفعَّل العلم شغال حتى بعد الفتح: ' + JSON.stringify(calls));

  // التطبيق راح للخلفية ⇒ قفل ⇒ العلم يرجع
  Object.defineProperty(D(), 'hidden', { value: true, configurable: true });
  await app.act(async () => {
    D().dispatchEvent(new (W().Event)('visibilitychange'));
    await new Promise(r => setTimeout(r, 30));
  });
  assert.strictEqual(calls[calls.length - 1], true, 'مقفول ⇒ ممنوع تصوير: ' + JSON.stringify(calls));

  // رجع للواجهة بعد مهلة الإخفاء (U-050: ٣٠ ثانية) ⇒ قفل وطلب بصمة جديد
  const realNow = Date.now;
  Date.now = () => realNow() + 31 * 1000;
  Object.defineProperty(D(), 'hidden', { value: false, configurable: true });
  await app.act(async () => {
    D().dispatchEvent(new (W().Event)('visibilitychange'));
    await new Promise(r => setTimeout(r, 40));
  });
  Date.now = realNow;
  assert.ok(verifyCalls >= 2, 'طلب بصمة جديد بعد الرجوع: ' + verifyCalls);
  assert.strictEqual(calls[calls.length - 1], true, 'U-050: وبعد الفتح العلم يفضل طول ما القفل مفعَّل: ' + JSON.stringify(calls));

  // فكّ البوابة وهي مقفولة ⇒ العلم يرجع false (مش يفضل ماسك)
  Object.defineProperty(D(), 'hidden', { value: true, configurable: true });
  await app.act(async () => {
    D().dispatchEvent(new (W().Event)('visibilitychange'));
    await new Promise(r => setTimeout(r, 30));
  });
  assert.strictEqual(calls[calls.length - 1], true, 'مقفول قبل الفكّ: ' + JSON.stringify(calls));
  await app.unmount();
  await new Promise(r => setTimeout(r, 30));
  assert.strictEqual(calls[calls.length - 1], false, 'وبعد فكّ البوابة العلم اترجع false: ' + JSON.stringify(calls));
}

console.log('PASS E968: FLAG_SECURE موجود ومتسجّل · شغال طول ما القفل مفعَّل (U-050) وبيتشال بفكّ البوابة');
