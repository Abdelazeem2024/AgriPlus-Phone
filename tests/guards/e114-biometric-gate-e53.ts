/**
 * E114 (E53): البوابة مايفتحش غير بعد تحقق حقيقي.
 *
 * اللي كان بيحصل: لو الجهاز مفيهوش بصمة مسجّلة، `if (!available)` كانت بتفتح
 * البرنامج على طول — يعني أي موبايل مفيهوش بصمة بيدخل من غير أي تحقق.
 * والقرار: بصمة **أو** قفل الجهاز، ومايفتحش خالص عند الفشل أو الإلغاء أو
 * عدم توفر أي وسيلة تحقق.
 *
 * الحارس ده بيشغّل المكوّن الحقيقي على DOM وهمي، وبيحقن نتايج الإضافة
 * (biometricIo) في كل حالة: مش متاح، فشل، إلغاء، نجاح، ومسار الإنقاذ.
 */
import assert from 'node:assert';
import { setupDom, renderApp, makeData, STORAGE_KEY } from './lib/harness';

const W = () => (globalThis as any).window;
const D = () => (globalThis as any).document;

const LOCKED_ON = makeData({ settings: { name: 'شركة', phone: '', address: '', currency: 'ج.م', profitPassword: '1234', biometricLockEnabled: true } as any });

async function boot(io: { available: boolean; outcome?: 'ok' | 'failed' | 'cancelled'; electron?: any; data?: any }) {
  setupDom({ electron: io.electron, storage: { [STORAGE_KEY]: JSON.stringify(io.data || LOCKED_ON) } });
  // الجهاز: @capacitor/core بينشئ Capacitor على globalThis (وبيكتب فوق window.Capacitor)،
  // فالحقن لازم يكون على الاتنين قبل أول import لأي ملف من src.
  // الإشارة الحقيقية اللي @capacitor/core بيقراها: وجود androidBridge (الجسر
  // اللي بيتحقن في WebView على أندرويد). من غيرها بيرجع 'web'.
  (globalThis as any).androidBridge = { postMessage: () => {} };
  W().androidBridge = (globalThis as any).androidBridge;
  const React = await import('react');
  const gateMod: any = await import('../../src/components/BiometricGate');
  const lockMod: any = await import('../../src/lib/biometricLock');
  // الإصدار القديم من biometricLock ماكانش فيه نقطة حقن — الحارس بيسيب
  // الإضافة الحقيقية في الحالة دي، وهي بترجع «مش متاح» في المتصفح.
  if (lockMod.biometricIo) {
    lockMod.biometricIo.isAvailable = async () => ({ isAvailable: io.available, biometryType: 3 });
    lockMod.biometricIo.verify = async () => {
    if (io.outcome === 'ok') return;
      throw Object.assign(new Error('auth'), { code: io.outcome === 'cancelled' ? 16 : 10 });
    };
  }
  const app = await renderApp(() => React.createElement(gateMod.default, null, React.createElement('div', { 'data-testid': 'app' }, 'محتوى البرنامج')));
  await app.act(async () => { await new Promise(r => setTimeout(r, 40)); });
  return app;
}
const appShown = () => !!D().querySelector('[data-testid="app"]');
const message = () => (D().querySelector('[data-testid="biometric-message"]')?.textContent || '').trim();

// ── 1) مفيش بصمة ومفيش قفل شاشة: مايفتحش، ويقول السبب ──
let app = await boot({ available: false });
assert.strictEqual(appShown(), false, 'مفيش بصمة ولا قفل شاشة → البرنامج مايفتحش (كان بيفتح)');
assert.ok(message().includes('قفل شاشة'), 'والرسالة بتقول إن مفيش بصمة ولا قفل شاشة: ' + message());
await app.unmount();

// ── 2) التحقق فشل: مايفتحش ──
app = await boot({ available: true, outcome: 'failed' });
assert.strictEqual(appShown(), false, 'تحقق فاشل → البرنامج مايفتحش');
assert.ok(message().includes('فشل'), 'والرسالة بتقول إن التحقق فشل: ' + message());
await app.unmount();

// ── 3) المستخدم ألغى: مايفتحش ──
app = await boot({ available: true, outcome: 'cancelled' });
assert.strictEqual(appShown(), false, 'تحقق ملغي → البرنامج مايفتحش');
assert.ok(message().includes('اتلغى'), 'والرسالة بتقول إن التحقق اتلغى: ' + message());
await app.unmount();

// ── 4) التحقق نجح: بيفتح ──
app = await boot({ available: true, outcome: 'ok' });
assert.strictEqual(appShown(), true, 'تحقق ناجح → البرنامج بيفتح');
await app.unmount();

// ── 5) مسار الإنقاذ (E102): فشل تحميل البيانات + فيه وسيلة تحقق → الإنقاذ
//    بيبقى قابل للوصول بعد التحقق نفسه (مش طريق مسدود).
const failingDb = { dbLoad: async () => { throw new Error('db down'); }, dbSave: async () => ({ success: true }), getMachineId: async () => 'M'.repeat(32), getVersion: async () => '1.7.6' };
app = await boot({ available: true, outcome: 'ok', electron: failingDb });
assert.strictEqual(appShown(), true, 'فشل تحميل البيانات + تحقق ناجح → شاشة الإنقاذ متاحة (مش طريق مسدود)');
await app.unmount();

// ── 6) نفس فشل التحميل بس التحقق فشل: مفيش تجاوز ──
app = await boot({ available: true, outcome: 'failed', electron: failingDb });
assert.strictEqual(appShown(), false, 'فشل تحميل البيانات + تحقق فاشل → مايفتحش (مفيش تجاوز)');
await app.unmount();

// ── 7) فشل تحميل البيانات ومفيش أي وسيلة تحقق والقفل مفعّل: مقفول برسالة
//    عملية (سجّل قفل شاشة واضغط إعادة المحاولة) — مش طريق مسدود صامت.
app = await boot({ available: false, electron: failingDb });
assert.strictEqual(appShown(), false, 'مفيش وسيلة تحقق + القفل مفعّل → مايفتحش');
assert.ok(message().includes('قفل شاشة'), 'والرسالة بتقول له يعمل إيه: ' + message());
await app.unmount();

console.log('PASS E114: البوابة مايفتحش عند عدم التوفر/الفشل/الإلغاء، وبتفتح بعد التحقق، والإنقاذ ورا التحقق ومش طريق مسدود');
